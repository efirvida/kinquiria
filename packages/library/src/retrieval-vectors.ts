/**
 * Vectors of the persisted retrieval index — ADR-0018 decisions 8 and 10.
 *
 * The truth is the `vectors` table: one L2-normalised little-endian Float32 BLOB per (chunk, model). Search
 * is an exact cosine scan in JS over those BLOBs, which needs no binary. When the optional `sqlite-vec`
 * extension loads, a `vec0` table built from the same BLOBs does the scan instead; it is derived, rebuilt
 * whenever the vectors changed (`vectors_rev` against `vec_rev` in `meta`) and dropped with the file. Both
 * paths return the same top-k. Vectors of different models are never read together.
 */

import type { DatabaseSync } from "node:sqlite";

export type SqlDatabase = DatabaseSync;

export type VectorEngine = "sqlite-vec" | "blob-scan" | "none";

export interface VectorHit {
  readonly chunkId: string;
  /** Cosine similarity with the query. */
  readonly score: number;
}

export function getMeta(db: SqlDatabase, key: string): string | undefined {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value;
}

export function setMeta(db: SqlDatabase, key: string, value: string): void {
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(key, value);
}

/** Vectors, or chunks, changed: the derived `vec0` table is out of date. */
export function bumpVectorsRev(db: SqlDatabase): void {
  setMeta(db, "vectors_rev", String(Number(getMeta(db, "vectors_rev") ?? "0") + 1));
}

/** A unit-length copy; the zero vector stays zero. */
export function normalize(vector: ArrayLike<number>): Float32Array {
  let sum = 0;
  for (let i = 0; i < vector.length; i++) sum += (vector[i] as number) ** 2;
  const norm = Math.sqrt(sum);
  const out = new Float32Array(vector.length);
  if (norm > 0) for (let i = 0; i < vector.length; i++) out[i] = (vector[i] as number) / norm;
  return out;
}

/** Little-endian Float32 bytes of an already-normalised vector. */
export function encodeVector(vector: Float32Array): Uint8Array {
  const bytes = new Uint8Array(vector.length * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < vector.length; i++) view.setFloat32(i * 4, vector[i] as number, true);
  return bytes;
}

export function decodeVector(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(bytes.byteLength / 4);
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += (a[i] as number) * (b[i] as number);
  return dot;
}

const byScore = (a: VectorHit, b: VectorHit) =>
  b.score - a.score || (a.chunkId < b.chunkId ? -1 : a.chunkId > b.chunkId ? 1 : 0);

/** Exact scan over the BLOBs of one model; `scope` limits it to some sources. */
export function scanBlobs(
  db: SqlDatabase,
  model: string,
  query: Float32Array,
  k: number,
  scope?: readonly string[],
): VectorHit[] {
  const sql =
    scope === undefined
      ? "SELECT chunk_id, blob FROM vectors WHERE model = ?"
      : `SELECT v.chunk_id, v.blob FROM vectors v JOIN chunks c ON c.chunk_id = v.chunk_id
         WHERE v.model = ? AND c.source_id IN (SELECT value FROM json_each(?))`;
  const statement = db.prepare(sql);
  const rows = (
    scope === undefined ? statement.iterate(model) : statement.iterate(model, JSON.stringify(scope))
  ) as Iterable<{ chunk_id: string; blob: Uint8Array }>;
  const q = normalize(query);
  const hits: VectorHit[] = [];
  for (const row of rows) {
    const bytes = row.blob;
    if (bytes.byteLength !== q.length * 4) continue;
    hits.push({ chunkId: row.chunk_id, score: cosine(decodeVector(bytes), q) });
  }
  return hits.sort(byScore).slice(0, k);
}

const VEC0_MAX_K = 4096;

/** Make the `vec0` table match the BLOBs of `model`; a no-op when nothing changed since it was built. */
export function syncVec0(db: SqlDatabase, model: string, dim: number): void {
  const key = `${model}|${dim}|${getMeta(db, "vectors_rev") ?? "0"}`;
  if (getMeta(db, "vec_rev") === key) return;
  db.exec("DROP TABLE IF EXISTS vec_chunks");
  db.exec(
    `CREATE VIRTUAL TABLE vec_chunks USING vec0(embedding float[${dim}] distance_metric=cosine)`,
  );
  const insert = db.prepare("INSERT INTO vec_chunks (rowid, embedding) VALUES (?, ?)");
  db.exec("BEGIN");
  try {
    const rows = db
      .prepare(
        `SELECT c.id AS id, v.blob AS blob FROM vectors v JOIN chunks c ON c.chunk_id = v.chunk_id
         WHERE v.model = ? AND v.dim = ?`,
      )
      .iterate(model, dim) as Iterable<{ id: number; blob: Uint8Array }>;
    for (const row of rows) insert.run(BigInt(row.id), row.blob);
    setMeta(db, "vec_rev", key);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function scanVec0(
  db: SqlDatabase,
  model: string,
  dim: number,
  query: Float32Array,
  k: number,
  scope?: readonly string[],
): VectorHit[] | undefined {
  syncVec0(db, model, dim);
  const total = (
    db.prepare("SELECT count(*) AS n FROM vectors WHERE model = ?").get(model) as { n: number }
  ).n;
  // vec0 caps k, and has no source filter: with a scope, over-fetch everything it can and filter here.
  const fetch = Math.min(scope === undefined ? k : total, VEC0_MAX_K);
  if (fetch < 1) return [];
  const rows = db
    .prepare(
      `SELECT c.chunk_id AS chunk_id, n.distance AS distance, c.source_id AS source_id
       FROM (SELECT rowid, distance FROM vec_chunks WHERE embedding MATCH ? AND k = ?) n
       JOIN chunks c ON c.id = n.rowid`,
    )
    .all(normalize(query), fetch) as { chunk_id: string; distance: number; source_id: string }[];
  const allowed = scope === undefined ? undefined : new Set(scope);
  const hits = rows
    .filter((row) => allowed === undefined || allowed.has(row.source_id))
    .map((row) => ({ chunkId: row.chunk_id, score: 1 - row.distance }))
    .sort(byScore);
  // The cap cut a scoped search short: only the exact scan can say what it missed.
  if (scope !== undefined && total > fetch && hits.length < k) return undefined;
  return hits.slice(0, k);
}

export interface VectorSearchRequest {
  readonly model: string;
  readonly dimension: number;
  readonly query: Float32Array;
  readonly k: number;
  readonly scope?: readonly string[];
  /** `auto` uses `sqlite-vec` when it is loaded; `blob-scan` forces the JS scan. */
  readonly engine?: "auto" | "blob-scan";
  /** The extension is loaded into this connection. */
  readonly vecLoaded: boolean;
}

export interface VectorSearchOutcome {
  readonly engine: Exclude<VectorEngine, "none">;
  readonly hits: VectorHit[];
  /** Why `sqlite-vec` was loaded but not used, when it failed in flight. */
  readonly fallbackReason?: string;
}

export function searchVectors(db: SqlDatabase, request: VectorSearchRequest): VectorSearchOutcome {
  if (request.query.length !== request.dimension) {
    throw new Error(
      `query vector has ${request.query.length} dimensions, the index stores ${request.dimension} for ${request.model}`,
    );
  }
  let fallbackReason: string | undefined;
  if (request.vecLoaded && request.engine !== "blob-scan") {
    try {
      const hits = scanVec0(
        db,
        request.model,
        request.dimension,
        request.query,
        request.k,
        request.scope,
      );
      if (hits !== undefined) return { engine: "sqlite-vec", hits };
    } catch (error) {
      fallbackReason = error instanceof Error ? error.message : String(error);
    }
  }
  return {
    engine: "blob-scan",
    hits: scanBlobs(db, request.model, request.query, request.k, request.scope),
    ...(fallbackReason === undefined ? {} : { fallbackReason }),
  };
}

export interface FusedHit {
  readonly chunkId: string;
  readonly score: number;
  readonly vectorScore: number;
  /** The chunk is also in the lexical ranking. */
  readonly lexical: boolean;
}

/**
 * Vector-first with lexical rescue (the measured winner on English queries; equal-weight RRF lowered MRR):
 * only the vector top-`k` is ranked, as `cosine + weight * normalisedLexicalRank`, where the lexical rank of
 * a chunk at 1-based position r in a list of n is (n - r + 1) / n, and 0 when it is not in the list.
 * Pure: ties break by chunk id.
 */
export function fuseVectorFirst(
  vector: readonly VectorHit[],
  lexicalIds: readonly string[],
  options: { readonly weight?: number; readonly k?: number } = {},
): FusedHit[] {
  const weight = options.weight ?? 0.1;
  const n = lexicalIds.length;
  const position = new Map<string, number>();
  lexicalIds.forEach((id, i) => {
    if (!position.has(id)) position.set(id, i + 1);
  });
  return vector
    .slice(0, options.k ?? 30)
    .map((hit) => {
      const r = position.get(hit.chunkId);
      return {
        chunkId: hit.chunkId,
        score: hit.score + (r === undefined ? 0 : (weight * (n - r + 1)) / n),
        vectorScore: hit.score,
        lexical: r !== undefined,
      };
    })
    .sort(
      (a, b) => b.score - a.score || (a.chunkId < b.chunkId ? -1 : a.chunkId > b.chunkId ? 1 : 0),
    );
}

/** Reciprocal rank fusion, score = sum of 1 / (k + rank) over the lists; ties break by id. */
export function reciprocalRankFusion(
  lists: readonly (readonly string[])[],
  k = 60,
): { id: string; score: number }[] {
  const score = new Map<string, number>();
  for (const list of lists) {
    const seen = new Set<string>();
    let rank = 0;
    for (const id of list) {
      if (seen.has(id)) continue;
      seen.add(id);
      rank++;
      score.set(id, (score.get(id) ?? 0) + 1 / (k + rank));
    }
  }
  return [...score]
    .map(([id, s]) => ({ id, score: s }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
