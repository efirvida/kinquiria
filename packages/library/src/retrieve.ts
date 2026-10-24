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

import { FRAGMENT_SPEC, type Locator } from "@gentle-science/core";
import type { ExtractedText } from "./text.js";

export interface IndexInput {
  readonly sourceId: string;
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
  /** The matched block, verbatim. */
  readonly text: string;
  readonly section: string;
  readonly kind: string;
  readonly score: number;
  readonly signals: readonly string[];
  readonly degraded?: "abstract-only";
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
       start UNINDEXED, finish UNINDEXED, section UNINDEXED, kind UNINDEXED, abstract_only UNINDEXED,
       tokenize = 'unicode61 remove_diacritics 0'
     )`,
  );
  const insert = database.prepare(
    "INSERT INTO blocks (text, source_id, text_asset, extractor, start, finish, section, kind, abstract_only) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
      );
    }
  }
  return { database, missingText: missing };
}

/** Each alphanumeric run becomes one quoted term, so user punctuation is never FTS syntax. */
function toMatch(query: string): string {
  const terms = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  return terms.map((term) => `"${term}"`).join(" ");
}

export function retrieve(
  index: RetrievalIndex,
  query: string,
  options: { readonly limit?: number; readonly sourceIds?: readonly string[] } = {},
): RetrievalResult {
  const degraded: DegradedNote[] =
    index.missingText.length === 0
      ? []
      : [{ reason: "no extracted text", sourceIds: index.missingText }];
  const match = toMatch(query);
  if (match === "") return { status: "no_evidence", hits: [], degraded };
  const limit = Math.max(1, Math.min(options.limit ?? 10, 100));
  const rows = index.database
    .prepare(
      `SELECT text, source_id, text_asset, extractor, start, finish, section, kind, abstract_only, bm25(blocks) AS rank
       FROM blocks WHERE blocks MATCH ? ORDER BY rank, source_id, start`,
    )
    .all(match);
  const scope = options.sourceIds === undefined ? undefined : new Set(options.sourceIds);
  const hits: RetrievalHit[] = [];
  for (const row of rows) {
    if (scope !== undefined && !scope.has(row.source_id as string)) continue;
    const start = Number(row.start);
    const end = Number(row.finish);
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
      text: row.text as string,
      section: row.section as string,
      kind: row.kind as string,
      score: -Number(row.rank),
      signals: ["bm25"],
      ...(Number(row.abstract_only) === 1 ? { degraded: "abstract-only" as const } : {}),
    });
    if (hits.length === limit) break;
  }
  return { status: hits.length === 0 ? "no_evidence" : "ok", hits, degraded };
}
