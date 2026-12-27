/**
 * The persisted retrieval index — ADR-0018 decisions 8 to 11, ADR-0007 decision 7, ADR-0029 decision 7.
 *
 * One SQLite file (`node:sqlite`), derived and rebuildable: it is built from `IndexInput`s (the text assets of
 * the library) and is never the truth, so a file that is corrupt, from another schema or from another
 * chunker is deleted and rebuilt, not repaired. Sync is incremental and keyed by what the chunks depend on:
 * (text asset hash, extractor, chunker version). Lexical retrieval (FTS5, the tokenizer, stop words and
 * any-term BM25 of `retrieve.ts`) works alone; vectors (retrieval-vectors.ts, embedding.ts) are one more signal.
 *
 * Layout: `meta` (schema_version, chunker_version, embedding_model, embedding_dimension, no_evidence_floor,
 * missing_text, vectors_rev, vec_rev), `sources` (the invalidation key of each source), `chunks` (metadata),
 * `chunk_text` (FTS5, rowid = chunks.id), `vectors` (chunk_id, model, dim, blob) and, when `sqlite-vec` loads,
 * `vec_chunks` (derived from `vectors`). Nothing is written outside `path` and the files SQLite itself
 * keeps next to it.
 */

import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { FRAGMENT_SPEC, type Locator } from "@kinquiria/core";
import type { EmbeddingProvider } from "./embedding.js";
import { detectLanguage } from "./language.js";
import { CHUNKER_VERSION, type Chunk, chunkExtracted } from "./retrieval-chunks.js";
import {
  bumpVectorsRev,
  cosinesOf,
  fuseVectorFirst,
  getMeta,
  reciprocalRankFusion,
  type SqlDatabase,
  searchVectors,
  setMeta,
  type VectorEngine,
  type VectorHit,
} from "./retrieval-vectors.js";
import { contentTerms, type DegradedNote, type IndexInput, toMatch } from "./retrieve.js";
import type { BlockRegion } from "./text.js";

export const SCHEMA_VERSION = 5;
/** Of the passages, called `c` in the query, those that a search looks at and that have a vector: not the lists of references. */
export const SEARCHED = "c.kind != 'reference'";
/**
 * The words are found by their stem and without their accents, in the passage and in the name of its section. The stems are
 * the English ones: another language loses little by them, since the question and the text are cut in the same way.
 */
const TOKENIZE = "porter unicode61 remove_diacritics 2";

/**
 * Top-1 cosine under which a query with no lexical support is `no_evidence`, per embedding model id (ADR-0018
 * decision 11). The policy is ASYMMETRIC on purpose: handing the agent a weak lead to check costs one look;
 * denying evidence that exists costs the answer. So the floor is the highest value that makes ZERO false
 * rejects on the answerable queries of tests/live/retrieval-eval.mjs, whatever the language of the query, and
 * the false accepts that follow are accepted: they come back as `weak` hits (see `WEAK_BELOW`).
 * `embeddinggemma-300m`: 0.3. Over 50 papers, the lowest top-1 cosine of 260 questions that a paper answers was 0.301, and
 * one in twenty was under 0.4, the line of the weak ones; of 15 questions of other fields, the median was 0.20 and the
 * highest 0.355.
 * `Xenova/multilingual-e5-small`: 0.78. The lowest top-1 cosine of an answerable query without lexical support
 * was 0.7875 (a Spanish question over English text, Q09); the earlier English-only floor, 0.851, rejected 15 of
 * 29 answerable Spanish-only queries. Fitted on 39 agent-written queries over one 40-source library: OPTIMISTIC,
 * and on that data no unanswerable query had a cosine under it (0.795 and up), so today it only stops text with
 * no relation at all. A model not listed has no floor.
 */
export const NO_EVIDENCE_FLOORS: Readonly<Record<string, number>> = {
  "onnx-community/embeddinggemma-300m-ONNX": 0.3,
  "Xenova/multilingual-e5-small": 0.78,
};

/**
 * Top-1 cosine under which a hit that shares few query terms reads as `weak`, per model: the best English-query
 * threshold that was measured (0.851, ADR-0018). Between the floor and this line the answer is `ok` with
 * weak hits: leads to check, not support. A model with a floor but no entry here uses `floor + 0.02`.
 */
export const WEAK_BELOW: Readonly<Record<string, number>> = {
  "onnx-community/embeddinggemma-300m-ONNX": 0.4,
  "Xenova/multilingual-e5-small": 0.851,
};

/** A chunk whose share of matched query terms is below this reads as weak (term-share-top5 threshold, 0.292, rounded up). */
export const WEAK_TERM_SHARE = 0.34;
const WEAK_MARGIN = 0.02;

export interface SqliteVecModule {
  load(database: SqlDatabase): void;
}

export interface OpenRetrievalIndexOptions {
  /** The embedding the caller intends to use; `retrieveFromIndex` and `embedMissing` read the model from the provider. */
  readonly embedding?: { readonly model: string; readonly dimension: number };
  /** `false`: never try `sqlite-vec`, scan the BLOBs in JS. Default true (try, fall back silently). */
  readonly sqliteVec?: boolean;
  /** How long to wait for another program that is writing the file, in milliseconds. Default 10,000. */
  readonly busyMs?: number;
  /** Test seam: how `sqlite-vec` is found. Default `await import('sqlite-vec')`. */
  readonly loadSqliteVec?: () => Promise<SqliteVecModule>;
}

export interface VecState {
  /** The extension was asked for. */
  readonly attempted: boolean;
  /** The extension is loaded into this connection. */
  readonly loaded: boolean;
  readonly error?: string;
}

export interface PersistedRetrievalIndex {
  readonly path: string;
  /** Replaced by `rebuildRetrievalIndex`. */
  database: SqlDatabase;
  /** Sources the last sync found without extracted text. */
  missingText: string[];
  vec: VecState;
  readonly embedding?: { readonly model: string; readonly dimension: number };
  readonly options: OpenRetrievalIndexOptions;
  close(): void;
}

export interface SyncReport {
  readonly added: readonly string[];
  readonly replaced: readonly string[];
  readonly removed: readonly string[];
  readonly unchanged: readonly string[];
  readonly missingText: readonly string[];
}

const DEFAULT_VEC_LOADER = async (): Promise<SqliteVecModule> => {
  // A variable specifier: `sqlite-vec` is an optional dependency and may be absent.
  const name = "sqlite-vec";
  return (await import(name)) as SqliteVecModule;
};

class NeedsRebuild extends Error {}

function createSchema(db: SqlDatabase): void {
  db.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE sources (
      source_id TEXT PRIMARY KEY, text_asset TEXT NOT NULL, extractor TEXT NOT NULL,
      chunker_version TEXT NOT NULL, abstract_only INTEGER NOT NULL,
      language TEXT NOT NULL DEFAULT 'und', title TEXT NOT NULL DEFAULT '',
      made_from TEXT NOT NULL DEFAULT ''
    ) WITHOUT ROWID;
    CREATE TABLE chunks (
      id INTEGER PRIMARY KEY, chunk_id TEXT NOT NULL UNIQUE, source_id TEXT NOT NULL,
      text_asset TEXT NOT NULL, extractor TEXT NOT NULL, start INTEGER NOT NULL, finish INTEGER NOT NULL,
      section TEXT NOT NULL, kind TEXT NOT NULL, abstract_only INTEGER NOT NULL, regions TEXT
    );
    CREATE INDEX chunks_source ON chunks (source_id);
    CREATE VIRTUAL TABLE chunk_text USING fts5(text, section, table_head, tokenize = '${TOKENIZE}');
    CREATE TABLE vectors (
      chunk_id TEXT NOT NULL, model TEXT NOT NULL, dim INTEGER NOT NULL, blob BLOB NOT NULL,
      PRIMARY KEY (chunk_id, model)
    ) WITHOUT ROWID;
  `);
  setMeta(db, "schema_version", String(SCHEMA_VERSION));
  setMeta(db, "chunker_version", CHUNKER_VERSION);
  setMeta(db, "vectors_rev", "0");
}

function removeFiles(path: string): void {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(path + suffix, { force: true });
}

/** Open the file as it is, or create it; anything that is not a usable current index throws. */
function connect(
  path: string,
  vec: SqliteVecModule | undefined,
  busyMs: number,
): { db: SqlDatabase; vec: VecState } {
  mkdirSync(dirname(path), { recursive: true });
  const fresh = !existsSync(path);
  const db = new DatabaseSync(path, vec === undefined ? {} : { allowExtension: true });
  try {
    // Another connection (the app and an agent process share the file) is waited for, not failed on.
    db.exec(`PRAGMA busy_timeout = ${Math.round(busyMs)}`);
    db.exec("PRAGMA journal_mode = DELETE");
    if (fresh) {
      db.exec("BEGIN");
      createSchema(db);
      db.exec("COMMIT");
    } else {
      const version = getMeta(db, "schema_version");
      if (version !== String(SCHEMA_VERSION)) throw new NeedsRebuild(`schema ${version}`);
      if (getMeta(db, "chunker_version") !== CHUNKER_VERSION) throw new NeedsRebuild("chunker");
    }
    let state: VecState = { attempted: vec !== undefined, loaded: false };
    if (vec !== undefined) {
      try {
        vec.load(db);
        state = { attempted: true, loaded: true };
      } catch (error) {
        state = { attempted: true, loaded: false, error: errorText(error) };
      }
    }
    return { db, vec: state };
  } catch (error) {
    try {
      db.close();
    } catch {
      // The connection is being thrown away with the file.
    }
    throw error;
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** SQLite's codes for a file that is damaged, that is no database, and for one that is not laid out as the index is. */
const UNUSABLE = new Set([11, 26, 1]);
/** A file that another process is writing is whole: deleting it would lose vectors that took it minutes. */
const isUnusable = (error: unknown): boolean =>
  error instanceof NeedsRebuild ||
  UNUSABLE.has(((error as { readonly errcode?: number }).errcode ?? 0) & 0xff);

const isBusy = (error: unknown): boolean =>
  [5, 6].includes(((error as { readonly errcode?: number }).errcode ?? 0) & 0xff);
const BUSY =
  "another program is writing the index of this library: nothing was lost, try again in a moment";

/** Connect; a file that cannot be used (corrupt, newer schema, other chunker) is deleted and recreated. */
function connectOrRebuild(
  path: string,
  vec: SqliteVecModule | undefined,
  force: boolean,
  busyMs = 10_000,
): { db: SqlDatabase; vec: VecState } {
  if (force) removeFiles(path);
  try {
    return connect(path, vec, busyMs);
  } catch (error) {
    if (isBusy(error)) throw new Error(BUSY);
    if (!isUnusable(error)) throw error;
    removeFiles(path);
    return connect(path, vec, busyMs);
  }
}

async function findVec(
  options: OpenRetrievalIndexOptions,
): Promise<{ module?: SqliteVecModule; error?: string }> {
  if (options.sqliteVec === false) return {};
  try {
    return { module: await (options.loadSqliteVec ?? DEFAULT_VEC_LOADER)() };
  } catch (error) {
    return { error: errorText(error) };
  }
}

/** Open (or create) the index file. `sqlite-vec` is tried and, if it cannot load, silently replaced by the JS scan. */
export async function openRetrievalIndex(
  path: string,
  options: OpenRetrievalIndexOptions = {},
): Promise<PersistedRetrievalIndex> {
  const found = await findVec(options);
  const { db, vec } = connectOrRebuild(path, found.module, false, options.busyMs);
  const state: VecState =
    found.error === undefined && options.sqliteVec !== false
      ? vec
      : {
          attempted: options.sqliteVec !== false,
          loaded: false,
          ...(found.error === undefined ? {} : { error: found.error }),
        };
  const index: PersistedRetrievalIndex = {
    path,
    database: db,
    missingText: readMissing(db),
    vec: state,
    ...(options.embedding === undefined ? {} : { embedding: options.embedding }),
    options,
    close() {
      this.database.close();
    },
  };
  return index;
}

function readMissing(db: SqlDatabase): string[] {
  const raw = getMeta(db, "missing_text");
  return raw === undefined ? [] : (JSON.parse(raw) as string[]);
}

function signature(input: IndexInput): string {
  const extracted = input.extracted;
  return JSON.stringify([
    extracted?.textHash,
    extracted?.extractor,
    CHUNKER_VERSION,
    input.abstractOnly === true,
  ]);
}

function deleteSource(db: SqlDatabase, sourceId: string): void {
  db.prepare(
    "DELETE FROM chunk_text WHERE rowid IN (SELECT id FROM chunks WHERE source_id = ?)",
  ).run(sourceId);
  db.prepare(
    "DELETE FROM vectors WHERE chunk_id IN (SELECT chunk_id FROM chunks WHERE source_id = ?)",
  ).run(sourceId);
  db.prepare("DELETE FROM chunks WHERE source_id = ?").run(sourceId);
  db.prepare("DELETE FROM sources WHERE source_id = ?").run(sourceId);
}

/** A section by its words: the number of a heading is not what a question with a number asks for. */
const withoutNumbers = (section: string): string =>
  section.replace(/(^|> )\d[\d.]*(?=\s)/g, "$1").replace(/\b\d+$/, "");

function insertSource(db: SqlDatabase, input: IndexInput, chunks: readonly Chunk[]): void {
  const extracted = input.extracted;
  if (extracted === undefined) return;
  db.prepare(
    "INSERT INTO sources (source_id, text_asset, extractor, chunker_version, abstract_only, language, title, made_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    input.sourceId,
    extracted.textHash,
    extracted.extractor,
    CHUNKER_VERSION,
    input.abstractOnly === true ? 1 : 0,
    detectLanguage(chunks.map((chunk) => chunk.text).join(" ")),
    input.title ?? "",
    input.madeFrom ?? "",
  );
  const insertChunk = db.prepare(
    `INSERT INTO chunks (chunk_id, source_id, text_asset, extractor, start, finish, section, kind, abstract_only, regions)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertText = db.prepare(
    "INSERT INTO chunk_text (rowid, text, section, table_head) VALUES (?, ?, ?, ?)",
  );
  for (const chunk of chunks) {
    const result = insertChunk.run(
      chunk.chunkId,
      chunk.sourceId,
      chunk.textAsset,
      chunk.extractor,
      chunk.start,
      chunk.end,
      chunk.section,
      chunk.kind,
      chunk.abstractOnly ? 1 : 0,
      chunk.regions === undefined ? null : JSON.stringify(chunk.regions),
    );
    insertText.run(
      result.lastInsertRowid,
      chunk.text,
      withoutNumbers(chunk.section),
      chunk.tableHead ?? "",
    );
  }
}

/**
 * Bring the index to `inputs`, touching only what changed: a source whose (text asset, extractor, chunker
 * version, abstract-only) key is unchanged is skipped; a changed one is replaced; one no longer given, or whose
 * text is gone, is deleted. One transaction, so a failure leaves the previous state.
 */
export function syncRetrievalIndex(
  index: PersistedRetrievalIndex,
  inputs: readonly IndexInput[],
): SyncReport {
  const db = index.database;
  const known = new Map(
    (
      db
        .prepare(
          "SELECT source_id, text_asset, extractor, chunker_version, abstract_only FROM sources",
        )
        .all() as {
        source_id: string;
        text_asset: string;
        extractor: string;
        chunker_version: string;
        abstract_only: number;
      }[]
    ).map((row) => [
      row.source_id,
      JSON.stringify([row.text_asset, row.extractor, row.chunker_version, row.abstract_only === 1]),
    ]),
  );
  const added: string[] = [];
  const replaced: string[] = [];
  const removed: string[] = [];
  const unchanged: string[] = [];
  const missing: string[] = [];
  const given = new Set<string>();
  db.exec("BEGIN");
  try {
    for (const input of [...inputs].sort((a, b) =>
      a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0,
    )) {
      if (given.has(input.sourceId)) continue;
      given.add(input.sourceId);
      const before = known.get(input.sourceId);
      if (input.extracted === undefined) {
        missing.push(input.sourceId);
        if (before !== undefined) {
          deleteSource(db, input.sourceId);
          removed.push(input.sourceId);
        }
        continue;
      }
      if (before === signature(input)) {
        unchanged.push(input.sourceId);
        continue;
      }
      if (before !== undefined) deleteSource(db, input.sourceId);
      insertSource(db, input, chunkExtracted(input));
      (before === undefined ? added : replaced).push(input.sourceId);
    }
    for (const sourceId of known.keys()) {
      if (given.has(sourceId)) continue;
      deleteSource(db, sourceId);
      removed.push(sourceId);
    }
    setMeta(db, "missing_text", JSON.stringify(missing));
    if (added.length + replaced.length + removed.length > 0) bumpVectorsRev(db);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  index.missingText = missing;
  return { added, replaced, removed, unchanged, missingText: missing };
}

/** Delete the file and build it again from `inputs`: the index is never the truth. Vectors are gone with it. */
export async function rebuildRetrievalIndex(
  index: PersistedRetrievalIndex,
  inputs: readonly IndexInput[],
): Promise<SyncReport> {
  index.database.close();
  const found = await findVec(index.options);
  const { db, vec } = connectOrRebuild(index.path, found.module, true, index.options.busyMs);
  index.database = db;
  index.vec =
    found.error === undefined && index.options.sqliteVec !== false
      ? vec
      : {
          attempted: index.options.sqliteVec !== false,
          loaded: false,
          ...(found.error === undefined ? {} : { error: found.error }),
        };
  return syncRetrievalIndex(index, inputs);
}

// ---- vector bookkeeping shared with embedding.ts and retrieval

export interface VectorStatus {
  readonly model: string;
  /** `none`: no vectors at all; `stale`: vectors of another model (or dimension) only; `partial`: some chunks lack one; `ready`. */
  readonly state: "none" | "stale" | "partial" | "ready";
  readonly dimension?: number;
  readonly chunks: number;
  readonly embedded: number;
  /** Sources with at least one chunk lacking a vector (state `partial`). */
  readonly sourceIds: readonly string[];
  /** The model the stored vectors belong to, when it is not `model`. */
  readonly otherModel?: string;
}

export function vectorStatus(
  index: PersistedRetrievalIndex,
  model: string,
  dimension?: number,
): VectorStatus {
  const db = index.database;
  const count = (sql: string, ...values: string[]) =>
    (db.prepare(sql).get(...values) as { n: number }).n;
  const chunks = count(`SELECT count(*) AS n FROM chunks c WHERE ${SEARCHED}`);
  const own = db
    .prepare(
      "SELECT count(*) AS n, min(v.dim) AS dim, max(v.dim) AS top FROM vectors v JOIN chunks c ON c.chunk_id = v.chunk_id WHERE v.model = ?",
    )
    .get(model) as { n: number; dim: number | null; top: number | null };
  const other = db.prepare("SELECT model FROM vectors WHERE model != ? LIMIT 1").get(model) as
    | { model: string }
    | undefined;
  const sameDimension =
    own.dim !== null && own.dim === own.top && (dimension === undefined || own.dim === dimension);
  if (own.n === 0 || !sameDimension) {
    const stale = other !== undefined || own.n > 0;
    return {
      model,
      state: stale ? "stale" : "none",
      chunks,
      embedded: 0,
      sourceIds: [],
      ...(other === undefined ? {} : { otherModel: other.model }),
    };
  }
  const missing = (
    db
      .prepare(
        `SELECT DISTINCT c.source_id AS source_id FROM chunks c
         LEFT JOIN vectors v ON v.chunk_id = c.chunk_id AND v.model = ?
         WHERE v.chunk_id IS NULL AND ${SEARCHED} ORDER BY c.source_id`,
      )
      .all(model) as { source_id: string }[]
  ).map((row) => row.source_id);
  return {
    model,
    state: own.n < chunks ? "partial" : "ready",
    dimension: own.dim as number,
    chunks,
    embedded: own.n,
    sourceIds: missing,
  };
}

/**
 * The floor in force for `model`: the table's, so a recalibration reaches indexes already built; else the one
 * stored with the index (older files), else none.
 */
export function noEvidenceFloor(index: PersistedRetrievalIndex, model: string): number | undefined {
  const known = NO_EVIDENCE_FLOORS[model];
  if (known !== undefined) return known;
  if (getMeta(index.database, "embedding_model") === model) {
    const stored = getMeta(index.database, "no_evidence_floor");
    if (stored !== undefined) return Number(stored);
  }
  return undefined;
}

// ---- retrieval

/** The languages the index holds, most sources first: what the calling agent needs to know to ask in them. */
export function languageCounts(
  index: PersistedRetrievalIndex,
): { language: string; sources: number }[] {
  return (
    index.database
      .prepare(
        "SELECT language, count(*) AS sources FROM sources GROUP BY language ORDER BY sources DESC, language",
      )
      .all() as { language: string; sources: number }[]
  ).map((row) => ({ language: row.language, sources: row.sources }));
}

export interface IndexRetrievalRequest {
  /** One or several formulations of the same question (as asked, a translation): merged by reciprocal rank fusion. */
  readonly queries: readonly string[];
  readonly limit?: number;
  readonly sourceIds?: readonly string[];
  /** Only sources whose detected language is one of these (codes as `languageCounts` reports them). */
  readonly languages?: readonly string[];
  /** Embeds the queries; vectors are used only if the index holds vectors for `provider.model`. */
  readonly provider?: EmbeddingProvider;
  /** Most chunks of one source in the answer. Without it the answer is `varied`. */
  readonly perSource?: number;
  /** Weight of the lexical rescue in `cosine + weight * normalisedLexicalRank`. Default 0.1. */
  readonly vectorWeight?: number;
  /** `blob-scan` forces the JS scan even when `sqlite-vec` is loaded. */
  readonly vectorEngine?: "auto" | "blob-scan";
  /**
   * `any` (default): BM25 over any query term. `all`: the lexical query is the AND of a formulation's content
   * terms; a chunk the vectors rank but no formulation's AND finds (it lacks some terms) is dropped.
   */
  readonly match?: "any" | "all";
}

export interface IndexedHit {
  readonly sourceId: string;
  /** What is known against the source, in words; said by who reads the catalogue as well as the index. */
  readonly standing?: string;
  readonly chunkId: string;
  readonly textAssetId: string;
  readonly extractor: string;
  readonly locator: Locator;
  /** Up to 400 characters around the first query-term match, verbatim. */
  readonly text: string;
  /** The chunk's range in the stored text, for reading more. */
  readonly block: { readonly start: number; readonly end: number };
  readonly section: string;
  readonly kind: string;
  /** Of a part of a table that is not its first: its caption and the names of its columns, which `text` does not have. */
  readonly tableHead?: string;
  /** The ranking score: reciprocal rank fusion when lexical only, `cosine + rescue` when vectors lead. */
  readonly score: number;
  readonly vectorScore?: number;
  /** BM25 of the best formulation. */
  readonly lexicalScore?: number;
  readonly matchedTerms: number;
  readonly queryTerms: number;
  readonly signals: readonly ("lexical" | "vector")[];
  /** Shares few of the query's terms and, if vectors ranked it, scores under the model's `WEAK_BELOW` line. */
  readonly weak: boolean;
  readonly degraded?: "abstract-only";
  readonly regions?: readonly BlockRegion[];
}

export interface IndexRetrievalResult {
  readonly status: "ok" | "no_evidence";
  readonly hits: readonly IndexedHit[];
  readonly degraded: readonly DegradedNote[];
  readonly vectorEngine: VectorEngine;
  readonly topVectorScore?: number;
  readonly noEvidenceFloor?: number;
}

interface ChunkRow {
  chunk_id: string;
  source_id: string;
  text_asset: string;
  extractor: string;
  start: number;
  finish: number;
  section: string;
  kind: string;
  table_head: string;
  abstract_only: number;
  regions: string | null;
  text: string;
}

const LEXICAL_DEPTH = 200;
/** Passages by meaning, and by words, that are compared for one answer. */
const VECTOR_K = 60;

function lexicalRanking(
  db: SqlDatabase,
  terms: readonly string[],
  scope: readonly string[] | undefined,
  match: "any" | "all",
): { chunkId: string; bm25: number }[] {
  if (terms.length === 0) return [];
  const rows = db
    .prepare(
      `SELECT c.chunk_id AS chunk_id, bm25(chunk_text) AS rank
       FROM chunk_text JOIN chunks c ON c.id = chunk_text.rowid
       WHERE chunk_text MATCH ? AND ${SEARCHED} ${scope === undefined ? "" : "AND c.source_id IN (SELECT value FROM json_each(?))"}
       ORDER BY rank, c.chunk_id LIMIT ${LEXICAL_DEPTH}`,
    )
    .all(
      ...(scope === undefined
        ? [toMatch(terms, match)]
        : [toMatch(terms, match), JSON.stringify(scope)]),
    ) as {
    chunk_id: string;
    rank: number;
  }[];
  return rows.map((row) => ({ chunkId: row.chunk_id, bm25: -row.rank }));
}

/** Which passages have each word, as the index compares words: by their stem and without their accents. */
function passagesWith(
  db: SqlDatabase,
  terms: readonly string[],
  ids: readonly string[],
): Map<string, Set<string>> {
  const find = db.prepare(
    `SELECT c.chunk_id AS chunk_id FROM chunk_text JOIN chunks c ON c.id = chunk_text.rowid
     WHERE chunk_text MATCH ? AND c.chunk_id IN (SELECT value FROM json_each(?))`,
  );
  const among = JSON.stringify(ids);
  return new Map(
    [...new Set(terms)].map((term) => {
      const rows = find.all(`{text table_head} : ${toMatch([term], "any")}`, among) as {
        chunk_id: string;
      }[];
      return [term, new Set(rows.map((row) => row.chunk_id))];
    }),
  );
}

function loadChunks(db: SqlDatabase, ids: readonly string[]): Map<string, ChunkRow> {
  const rows = db
    .prepare(
      `SELECT c.chunk_id, c.source_id, c.text_asset, c.extractor, c.start, c.finish, c.section, c.kind,
              c.abstract_only, c.regions, t.text AS text, t.table_head AS table_head
       FROM chunks c JOIN chunk_text t ON t.rowid = c.id
       WHERE c.chunk_id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids)) as unknown as ChunkRow[];
  return new Map(rows.map((row) => [row.chunk_id, row]));
}

export interface ReadRequest {
  readonly sourceId: string;
  /** The first page to read; without it, the text from its start. */
  readonly page?: number;
  /** How many pages. Default 1. */
  readonly pages?: number;
  /** Only the parts under a heading that has these words. */
  readonly section?: string;
  /** Goes on after this character of the stored text, as `next` of an earlier answer says. */
  readonly after?: number;
}

export interface ReadResult {
  readonly status: "ok" | "no_text" | "nothing_there";
  readonly sourceId: string;
  /** The pages of the text, when the extractor knew them. */
  readonly pageCount?: number;
  /** The headings and the page each begins on: how to find the part that is wanted. */
  readonly sections: readonly { readonly title: string; readonly page?: number }[];
  /** The paragraphs, captions and tables in reading order, each whole. */
  readonly hits: readonly IndexedHit[];
  /** There is more of what was asked for: read again with `after`. */
  readonly next?: number;
}
/** What one reading gives at most: some three pages of a paper. */
const READ_CHARACTERS = 14_000;

/** The text of one source in reading order, by pages or by section. What a search shows is cut; this is not. */
export function readFromIndex(index: PersistedRetrievalIndex, request: ReadRequest): ReadResult {
  const rows = index.database
    .prepare(
      `SELECT c.chunk_id, c.source_id, c.text_asset, c.extractor, c.start, c.finish, c.section, c.kind,
              c.abstract_only, c.regions, t.text AS text, t.table_head AS table_head
       FROM chunks c JOIN chunk_text t ON t.rowid = c.id WHERE c.source_id = ? ORDER BY c.start`,
    )
    .all(request.sourceId) as unknown as ChunkRow[];
  const parts = rows.map((row) => {
    const regions = row.regions === null ? [] : (JSON.parse(row.regions) as BlockRegion[]);
    return { row, regions, pages: regions.map(({ page }) => page) };
  });
  const sections: { title: string; page?: number }[] = [];
  for (const { row, pages } of parts)
    if (row.section !== "" && sections.at(-1)?.title !== row.section)
      sections.push({ title: row.section, ...(pages[0] === undefined ? {} : { page: pages[0] }) });
  const last = Math.max(0, ...parts.flatMap(({ pages }) => pages));
  const about = {
    sourceId: request.sourceId,
    ...(last === 0 ? {} : { pageCount: last }),
    sections,
  };
  if (parts.length === 0) return { status: "no_text", ...about, hits: [] };
  const from = request.page;
  const to = from === undefined ? undefined : from + (request.pages ?? 1) - 1;
  const heading = request.section?.trim().toLowerCase();
  const wanted = parts.filter(
    ({ row, pages }) =>
      (from === undefined || pages.some((page) => page >= from && page <= (to ?? from))) &&
      (heading === undefined || row.section.toLowerCase().includes(heading)) &&
      (request.after === undefined || row.start > request.after),
  );
  const hits: IndexedHit[] = [];
  let read = 0;
  for (const { row, regions } of wanted) {
    if (hits.length > 0 && read + row.text.length > READ_CHARACTERS) break;
    read += row.text.length;
    hits.push({
      sourceId: row.source_id,
      chunkId: row.chunk_id,
      textAssetId: row.text_asset,
      extractor: row.extractor,
      locator: {
        assetId: row.text_asset,
        selectors: [
          {
            type: "FragmentSelector",
            conformsTo: FRAGMENT_SPEC.text,
            value: `char=${row.start},${row.finish}`,
          },
        ],
      },
      text: row.text,
      block: { start: row.start, end: row.finish },
      section: row.section,
      kind: row.kind,
      ...(row.table_head === "" ? {} : { tableHead: row.table_head }),
      score: 1,
      matchedTerms: 0,
      queryTerms: 0,
      signals: [],
      weak: false,
      ...(row.abstract_only === 1 ? { degraded: "abstract-only" as const } : {}),
      ...(regions.length === 0 ? {} : { regions }),
    });
  }
  const end = hits.at(-1)?.block.start;
  return {
    status: hits.length === 0 ? "nothing_there" : "ok",
    ...about,
    hits,
    ...(hits.length < wanted.length && end !== undefined ? { next: end } : {}),
  };
}

/** The passages of an answer when nobody says how many: enough for the one that answers and for other sources. */
export const DEFAULT_PASSAGES = 15;
/** After the best ones, the passages that a source may still add. */
const MORE_OF_ONE = 2;
/**
 * The best passages in their order, whatever their source, and the last third for sources that have fewer than two: a paper
 * that answers has many passages near the question, and the one that says it is often not among its first three; with
 * nothing kept for the others, a second paper that says otherwise would not be seen.
 */
export function varied<T>(ranked: readonly T[], limit: number, sourceOf: (one: T) => string): T[] {
  const free = Math.ceil((limit * 2) / 3);
  const count = new Map<string, number>();
  const taken = new Set<number>();
  ranked.forEach((one, at) => {
    const source = sourceOf(one);
    const before = count.get(source) ?? 0;
    if (taken.size >= limit || (taken.size >= free && before >= MORE_OF_ONE)) return;
    count.set(source, before + 1);
    taken.add(at);
  });
  // No other source has more to say.
  for (let at = 0; at < ranked.length && taken.size < limit; at++) taken.add(at);
  return ranked.filter((_, at) => taken.has(at));
}

/** Retrieval over the persisted index: lexical alone, or vector-first with lexical rescue when vectors are usable. */
export async function retrieveFromIndex(
  index: PersistedRetrievalIndex,
  request: IndexRetrievalRequest,
): Promise<IndexRetrievalResult> {
  const db = index.database;
  const limit = Math.max(1, Math.min(request.limit ?? DEFAULT_PASSAGES, 100));
  const perSource = request.perSource;
  const byLanguage =
    request.languages === undefined
      ? undefined
      : (
          db
            .prepare(
              "SELECT source_id FROM sources WHERE language IN (SELECT value FROM json_each(?))",
            )
            .all(JSON.stringify(request.languages)) as { source_id: string }[]
        ).map((row) => row.source_id);
  const scope =
    request.sourceIds === undefined
      ? byLanguage
      : [...new Set(request.sourceIds)].filter((id) => byLanguage?.includes(id) ?? true);
  const queries = [
    ...new Set(request.queries.map((query) => query.trim()).filter((query) => query !== "")),
  ];
  const formulations = queries.map((query) => ({ query, terms: contentTerms(query) }));
  const match = request.match ?? "any";
  const degraded: DegradedNote[] = [];

  const inScope = (ids: readonly string[]) =>
    scope === undefined ? ids : ids.filter((id) => scope.includes(id));
  const missing = inScope(index.missingText);
  if (missing.length > 0) degraded.push({ reason: "no extracted text", sourceIds: missing });

  // Lexical: each formulation any-term (or, for `all`, all-terms) BM25, merged by reciprocal rank fusion.
  const lists = formulations.map((f) => lexicalRanking(db, f.terms, scope, match));
  const bm25 = new Map<string, number>();
  for (const list of lists)
    for (const row of list)
      bm25.set(row.chunkId, Math.max(bm25.get(row.chunkId) ?? -Infinity, row.bm25));
  const lexical = reciprocalRankFusion(lists.map((list) => list.map((row) => row.chunkId)));
  const lexicalIds = lexical.map((row) => row.id);

  // Vectors: only with a provider and vectors of its model.
  let vectorEngine: VectorEngine = "none";
  let vectorList: VectorHit[] | undefined;
  const provider = request.provider;
  let floor: number | undefined;
  if (provider !== undefined) {
    floor = noEvidenceFloor(index, provider.model);
    const status = vectorStatus(index, provider.model, provider.dimension);
    if (status.state === "none") degraded.push({ reason: "no vector index", sourceIds: [] });
    else if (status.state === "stale")
      degraded.push({ reason: "embedding model changed", sourceIds: [] });
    else {
      if (status.state === "partial") {
        degraded.push({
          reason: "vectors missing for some chunks",
          sourceIds: inScope(status.sourceIds),
        });
      }
      try {
        if (queries.length === 0) throw new Error("no query");
        const embedded = await provider.embedQueries(queries);
        const best = new Map<string, number>();
        for (const query of embedded) {
          const outcome = searchVectors(db, {
            model: provider.model,
            dimension: status.dimension as number,
            query,
            k: VECTOR_K,
            ...(scope === undefined ? {} : { scope }),
            ...(request.vectorEngine === undefined ? {} : { engine: request.vectorEngine }),
            vecLoaded: index.vec.loaded,
          });
          vectorEngine =
            vectorEngine === "sqlite-vec" && outcome.engine === "blob-scan"
              ? "blob-scan"
              : outcome.engine;
          if (outcome.fallbackReason !== undefined) {
            degraded.push({
              reason: `vector engine fallback: ${outcome.fallbackReason}`,
              sourceIds: [],
            });
          }
          const byWords = cosinesOf(db, provider.model, query, lexicalIds.slice(0, VECTOR_K));
          for (const hit of [...outcome.hits, ...byWords])
            best.set(hit.chunkId, Math.max(best.get(hit.chunkId) ?? -Infinity, hit.score));
        }
        vectorList = [...best]
          .map(([chunkId, score]) => ({ chunkId, score }))
          .sort((a, b) => b.score - a.score || (a.chunkId < b.chunkId ? -1 : 1));
        if (
          request.vectorEngine !== "blob-scan" &&
          vectorEngine === "blob-scan" &&
          index.vec.attempted &&
          !index.vec.loaded
        ) {
          degraded.push({
            reason: `vector engine fallback: sqlite-vec unavailable${index.vec.error === undefined ? "" : ` (${index.vec.error})`}`,
            sourceIds: [],
          });
        }
      } catch (error) {
        vectorEngine = "none";
        vectorList = undefined;
        degraded.push({ reason: `query embedding failed: ${errorText(error)}`, sourceIds: [] });
      }
    }
    if (vectorList === undefined) {
      degraded.push({ reason: "lexical only: vectors requested but unavailable", sourceIds: [] });
    }
  }

  const weakLine =
    provider === undefined
      ? undefined
      : (WEAK_BELOW[provider.model] ?? (floor === undefined ? undefined : floor + WEAK_MARGIN));
  const topVectorScore = vectorList?.[0]?.score;
  const fused: { chunkId: string; score: number; vectorScore?: number; lexical: boolean }[] =
    vectorList === undefined
      ? lexical.map((row) => ({ chunkId: row.id, score: row.score, lexical: true }))
      : fuseVectorFirst(
          vectorList,
          lexicalIds.slice(0, VECTOR_K),
          request.vectorWeight === undefined ? {} : { weight: request.vectorWeight },
        );
  const found = new Set(lexicalIds);
  const inOrder = match === "all" ? fused.filter((row) => found.has(row.chunkId)) : fused;

  const rows = loadChunks(
    db,
    inOrder.map((row) => row.chunkId),
  );
  const sourceOf = (one: { readonly chunkId: (typeof inOrder)[number]["chunkId"] }) =>
    rows.get(one.chunkId)?.source_id ?? "";
  const known = inOrder.filter((one) => rows.has(one.chunkId));
  const ranked = perSource === undefined ? varied(known, limit, sourceOf) : known;
  const having = passagesWith(
    db,
    formulations.flatMap((f) => f.terms),
    [...rows.keys()],
  );
  const hits: IndexedHit[] = [];
  const perCount = new Map<string, number>();
  for (const entry of ranked) {
    const row = rows.get(entry.chunkId);
    if (row === undefined) continue;
    if ((perCount.get(row.source_id) ?? 0) >= (perSource ?? limit)) continue;
    perCount.set(row.source_id, (perCount.get(row.source_id) ?? 0) + 1);
    let matched = 0;
    let total = 0;
    for (const f of formulations) {
      if (f.terms.length === 0) continue;
      const m = f.terms.filter((term) => having.get(term)?.has(row.chunk_id)).length;
      if (
        total === 0 ||
        m / f.terms.length > matched / total ||
        (m / f.terms.length === matched / total && m > matched)
      ) {
        matched = m;
        total = f.terms.length;
      }
    }
    const vectorScore = entry.vectorScore;
    const shareLow = total === 0 || matched / total < WEAK_TERM_SHARE;
    const vectorLow = vectorScore === undefined || weakLine === undefined || vectorScore < weakLine;
    hits.push({
      sourceId: row.source_id,
      chunkId: row.chunk_id,
      textAssetId: row.text_asset,
      extractor: row.extractor,
      locator: {
        assetId: row.text_asset,
        selectors: [
          {
            type: "FragmentSelector",
            conformsTo: FRAGMENT_SPEC.text,
            value: `char=${row.start},${row.start + row.text.length}`,
          },
        ],
      },
      text: row.text,
      block: { start: row.start, end: row.finish },
      section: row.section,
      kind: row.kind,
      ...(row.table_head === "" ? {} : { tableHead: row.table_head }),
      score: entry.score,
      ...(vectorScore === undefined ? {} : { vectorScore }),
      ...(bm25.has(entry.chunkId) ? { lexicalScore: bm25.get(entry.chunkId) as number } : {}),
      matchedTerms: matched,
      queryTerms: total,
      signals: [
        ...(entry.lexical ? (["lexical"] as const) : []),
        ...(vectorScore === undefined ? [] : (["vector"] as const)),
      ],
      weak: shareLow && vectorLow,
      ...(row.abstract_only === 1 ? { degraded: "abstract-only" as const } : {}),
      ...(row.regions === null ? {} : { regions: JSON.parse(row.regions) as BlockRegion[] }),
    });
    if (hits.length === limit) break;
  }

  const abstractOnly = [
    ...new Set(hits.filter((hit) => hit.degraded !== undefined).map((hit) => hit.sourceId)),
  ].sort();
  if (abstractOnly.length > 0) degraded.push({ reason: "abstract only", sourceIds: abstractOnly });

  // No-evidence: no lexical support, and no vector evidence above a known floor.
  const lexicalSupport = lexicalIds.length > 0;
  const vectorEvidence =
    vectorList !== undefined &&
    topVectorScore !== undefined &&
    (floor === undefined || topVectorScore >= floor);
  const status = hits.length > 0 && (lexicalSupport || vectorEvidence) ? "ok" : "no_evidence";
  return {
    status,
    hits: status === "ok" ? hits : [],
    degraded,
    vectorEngine,
    ...(topVectorScore === undefined ? {} : { topVectorScore }),
    ...(floor === undefined ? {} : { noEvidenceFloor: floor }),
  };
}
