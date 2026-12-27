/**
 * Lexical retrieval — ADR-0007 decisions 1 to 7, first signal only.
 *
 * SQLite FTS5 over the blocks of extracted text. The index is derived: it is
 * built from `IndexInput` and can be thrown away. Every hit names its source,
 * the text asset and extractor it was found in, a structural locator (a
 * character range, RFC 5147, over that text) and the matched span. No match is
 * `no_evidence`, never a guess; abstract-only text and sources with no text are
 * reported as degraded. A hit says text exists and where, not that it supports
 * anything.
 *
 * `node:sqlite` is loaded on first use, so importing the library costs nothing
 * for callers that never retrieve. On Node 22 it prints one experimental
 * warning.
 */

import { FRAGMENT_SPEC, type Locator } from "@kinquiria/core";
import type { BlockRegion, ExtractedText } from "./text.js";

export interface IndexInput {
  readonly sourceId: string;
  /** The title of the work, which a model of meaning takes with each of its passages. */
  readonly title?: string;
  /** Text extracted from the full text, or from the abstract when `abstractOnly`. Absent: no text. */
  readonly extracted?: Extract<ExtractedText, { status: "extracted" }>;
  /** The text is only an abstract, so hits are shallow and say so. */
  readonly abstractOnly?: boolean;
}

export interface RetrievalHit {
  readonly sourceId: string;
  /** Hash of the extracted text the range indexes. */
  readonly textAssetId: string;
  readonly extractor: string;
  readonly locator: Locator;
  /** Up to 400 characters around the first query-term match, verbatim. */
  readonly text: string;
  /** The whole block's range in the stored text, for reading more. */
  readonly block: { readonly start: number; readonly end: number };
  readonly section: string;
  readonly kind: string;
  readonly score: number;
  /** How many of the query's content terms this block contains, out of `queryTerms`. A weak hit reads as weak. */
  readonly matchedTerms: number;
  readonly queryTerms: number;
  readonly signals: readonly string[];
  readonly degraded?: "abstract-only";
  /** Where the block lies on the PDF (`BlockRegion` system), when the extractor gave coordinates. */
  readonly regions?: readonly BlockRegion[];
}

export interface DegradedNote {
  readonly reason: string;
  readonly sourceIds: readonly string[];
}

export interface RetrievalResult {
  readonly status: "ok" | "no_evidence";
  readonly hits: readonly RetrievalHit[];
  readonly degraded: readonly DegradedNote[];
}

type Database = {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...values: unknown[]): unknown;
    all(...values: unknown[]): Record<string, unknown>[];
  };
};

export interface RetrievalIndex {
  readonly database: Database;
  readonly missingText: readonly string[];
}

/** Build an in-memory index. Input order does not matter. */
export async function buildRetrievalIndex(inputs: readonly IndexInput[]): Promise<RetrievalIndex> {
  const { DatabaseSync } = await import("node:sqlite");
  const database = new DatabaseSync(":memory:") as unknown as Database;
  database.exec(
    `CREATE VIRTUAL TABLE blocks USING fts5(
       text,
       source_id UNINDEXED, text_asset UNINDEXED, extractor UNINDEXED,
       start UNINDEXED, finish UNINDEXED, section UNINDEXED, kind UNINDEXED, abstract_only UNINDEXED, regions UNINDEXED,
       tokenize = '${FTS_TOKENIZE}'
     )`,
  );
  const insert = database.prepare(
    "INSERT INTO blocks (text, source_id, text_asset, extractor, start, finish, section, kind, abstract_only, regions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const missing: string[] = [];
  for (const input of [...inputs].sort((a, b) => (a.sourceId < b.sourceId ? -1 : 1))) {
    const extracted = input.extracted;
    if (extracted === undefined) {
      missing.push(input.sourceId);
      continue;
    }
    for (const block of extracted.blocks) {
      insert.run(
        block.text,
        input.sourceId,
        extracted.textHash,
        extracted.extractor,
        block.start,
        block.end,
        block.section,
        block.kind,
        input.abstractOnly === true ? 1 : 0,
        block.regions === undefined ? null : JSON.stringify(block.regions),
      );
    }
  }
  return { database, missingText: missing };
}

/** The FTS5 tokenizer of every lexical index here: the persisted index (retrieval-index.ts) must tokenize exactly like this one. */
export const FTS_TOKENIZE = "unicode61 remove_diacritics 0";

/** English and Spanish function words: they carry no topic, and ANDing or ORing them only adds noise. */
export const STOP_WORDS = new Set(
  (
    "a an the of to in on for and or is are was were be been by with from as at that this it its how do does did i can what which when where why who so not no only out into over than then them they their there these those have has had more most such we you your one two using used use between about without while " +
    "el la los las un una unos unas de del al y o u en con por para que se su sus es son fue ser como lo le les me mi nos si ya muy mas pero sin sobre entre desde hasta cada otro otra este esta estos estas ese esa eso cual cuales quien donde cuando hay hace puede pueden"
  ).split(" "),
);

/** The distinct content terms of a query, lower-cased, in order of first appearance. */
export function contentTerms(query: string): string[] {
  const terms = (query.match(/[\p{L}\p{N}]+/gu) ?? []).map((term) => term.toLowerCase());
  return [...new Set(terms)].filter(
    (term) => !STOP_WORDS.has(term) && (term.length > 1 || /\p{N}/u.test(term)),
  );
}

/** Each term becomes one quoted token, so user punctuation is never FTS syntax. */
export function toMatch(terms: readonly string[], match: "any" | "all"): string {
  return terms.map((term) => `"${term}"`).join(match === "all" ? " " : " OR ");
}

/** Word-aligned window within one block; offsets remain relative to its stored text. */
export function snippet(text: string, query: string): { text: string; start: number; end: number } {
  if (text.length <= 400) return { text, start: 0, end: text.length };
  const terms = new Set((query.match(/[\p{L}\p{N}]+/gu) ?? []).map((t) => t.toLowerCase()));
  const first = [...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].find((m) =>
    terms.has(m[0].toLowerCase()),
  );
  let start = Math.max(0, (first?.index ?? 0) - 200);
  // Advance a partial word, then skip whitespace at the beginning of the window.
  while (start > 0 && start < text.length && !/\s/u.test(text[start - 1] ?? "")) start++;
  while (start < text.length && /\s/u.test(text[start] ?? "")) start++;
  let end = Math.min(text.length, start + 400);
  while (end > start && end < text.length && !/\s/u.test(text[end] ?? "")) end--;
  while (end > start && /\s/u.test(text[end - 1] ?? "")) end--;
  return { text: text.slice(start, end), start, end };
}

export function matchedTerms(text: string, terms: readonly string[]): number {
  const words = new Set((text.match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => word.toLowerCase()));
  return terms.filter((term) => words.has(term)).length;
}

export function retrieve(
  index: RetrievalIndex,
  query: string,
  options: {
    readonly limit?: number;
    readonly sourceIds?: readonly string[];
    /** `any` (default): rank blocks that contain at least one content term. `all`: every term in one block. */
    readonly match?: "any" | "all";
  } = {},
): RetrievalResult {
  const degraded: DegradedNote[] =
    index.missingText.length === 0
      ? []
      : [{ reason: "no extracted text", sourceIds: index.missingText }];
  const terms = contentTerms(query);
  const match = toMatch(terms, options.match ?? "any");
  if (match === "") return { status: "no_evidence", hits: [], degraded };
  const limit = Math.max(1, Math.min(options.limit ?? 10, 100));
  const rows = index.database
    .prepare(
      `SELECT text, source_id, text_asset, extractor, start, finish, section, kind, abstract_only, regions, bm25(blocks) AS rank
       FROM blocks WHERE blocks MATCH ? ORDER BY rank, source_id, start`,
    )
    .all(match);
  const scope = options.sourceIds === undefined ? undefined : new Set(options.sourceIds);
  const hits: RetrievalHit[] = [];
  for (const row of rows) {
    if (scope !== undefined && !scope.has(row.source_id as string)) continue;
    const block = { start: Number(row.start), end: Number(row.finish) };
    const span = snippet(row.text as string, query);
    const start = block.start + span.start;
    const end = block.start + span.end;
    hits.push({
      sourceId: row.source_id as string,
      textAssetId: row.text_asset as string,
      extractor: row.extractor as string,
      locator: {
        assetId: row.text_asset as string,
        selectors: [
          {
            type: "FragmentSelector",
            conformsTo: FRAGMENT_SPEC.text,
            value: `char=${start},${end}`,
          },
        ],
      },
      text: span.text,
      block,
      section: row.section as string,
      kind: row.kind as string,
      score: -Number(row.rank),
      matchedTerms: matchedTerms(row.text as string, terms),
      queryTerms: terms.length,
      signals: ["bm25"],
      ...(Number(row.abstract_only) === 1 ? { degraded: "abstract-only" as const } : {}),
      ...(typeof row.regions === "string"
        ? { regions: JSON.parse(row.regions) as BlockRegion[] }
        : {}),
    });
    if (hits.length === limit) break;
  }
  return { status: hits.length === 0 ? "no_evidence" : "ok", hits, degraded };
}
