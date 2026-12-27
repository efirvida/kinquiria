/**
 * Embeddings are an optional processor — ADR-0018 decision 9, ADR-0007 decision 5.
 *
 * The library knows a port, not a model: whoever provisions the model (consent, download, runtime) implements
 * `EmbeddingProvider`. `embedMissing` fills the persisted index with vectors for the chunks that lack one for
 * the provider's model, in bounded batches that can be cancelled and resumed. Vectors of different models are
 * never mixed: a provider whose model (or dimension) differs from the stored vectors replaces them.
 */

import {
  NO_EVIDENCE_FLOORS,
  type PersistedRetrievalIndex,
  SEARCHED,
  vectorStatus,
} from "./retrieval-index.js";
import { bumpVectorsRev, encodeVector, getMeta, normalize, setMeta } from "./retrieval-vectors.js";

export interface EmbeddingProvider {
  /** Names the provider and its runtime, for logs and provenance. */
  readonly id: string;
  /** The model id vectors are stored and compared under, for example `onnx-community/embeddinggemma-300m-ONNX`. */
  readonly model: string;
  readonly dimension: number;
  /** `titles`: of each text, the work it is from and its section, for a model that takes them into account. */
  embedPassages(texts: string[], titles?: readonly string[]): Promise<Float32Array[]>;
  embedQueries(texts: string[]): Promise<Float32Array[]>;
}

export interface EmbedProgress {
  readonly embedded: number;
  readonly total: number;
}

export interface EmbedOptions {
  /** Chunks per provider call. Default 32. */
  readonly batchSize?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: EmbedProgress) => void;
}

export interface EmbedReport {
  /** Chunks embedded by this call. */
  readonly embedded: number;
  /** Chunks still without a vector for the model. */
  readonly remaining: number;
  readonly cancelled: boolean;
  /** Vectors of another model (or dimension) were dropped first. */
  readonly modelChanged: boolean;
}

/** Embed the chunks that lack a vector for `provider.model`. Resumable: run it again after a cancel or a sync. */
export async function embedMissing(
  index: PersistedRetrievalIndex,
  provider: EmbeddingProvider,
  options: EmbedOptions = {},
): Promise<EmbedReport> {
  const db = index.database;
  const batchSize = Math.max(1, options.batchSize ?? 32);

  const before = vectorStatus(index, provider.model, provider.dimension);
  const storedModel = getMeta(db, "embedding_model");
  const modelChanged =
    before.state === "stale" || (storedModel !== undefined && storedModel !== provider.model);
  if (modelChanged) {
    db.exec("BEGIN");
    try {
      db.exec("DELETE FROM vectors");
      bumpVectorsRev(db);
      db.exec("DELETE FROM meta WHERE key = 'no_evidence_floor'");
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  setMeta(db, "embedding_model", provider.model);
  setMeta(db, "embedding_dimension", String(provider.dimension));
  const floor = NO_EVIDENCE_FLOORS[provider.model];
  if (floor !== undefined) setMeta(db, "no_evidence_floor", String(floor));

  // Passages of like length go together: every text of a batch costs as much as its longest one.
  const pending = () =>
    db
      .prepare(
        `SELECT c.chunk_id AS chunk_id, t.text AS text, s.title AS title, c.section AS section,
                t.table_head AS table_head
         FROM chunks c JOIN chunk_text t ON t.rowid = c.id JOIN sources s ON s.source_id = c.source_id
         LEFT JOIN vectors v ON v.chunk_id = c.chunk_id AND v.model = ?
         WHERE v.chunk_id IS NULL AND ${SEARCHED} ORDER BY length(t.text), c.id LIMIT ?`,
      )
      .all(provider.model, batchSize) as {
      chunk_id: string;
      text: string;
      title: string;
      section: string;
      table_head: string;
    }[];
  const total = vectorStatus(index, provider.model).chunks;
  let done = total - remainingCount(index, provider.model);
  const start = done;
  const insert = db.prepare(
    "INSERT OR REPLACE INTO vectors (chunk_id, model, dim, blob) VALUES (?, ?, ?, ?)",
  );

  const aborted = () => options.signal?.aborted === true;
  let cancelled = false;
  for (;;) {
    if (aborted()) {
      cancelled = true;
      break;
    }
    const batch = pending();
    if (batch.length === 0) break;
    const vectors = await provider.embedPassages(
      batch.map((row) => row.text),
      batch.map(({ title, section, table_head }) =>
        [title, section, table_head].filter((part) => part !== "").join(" — "),
      ),
    );
    if (aborted()) {
      cancelled = true;
      break;
    }
    if (vectors.length !== batch.length) {
      throw new Error(`embedPassages returned ${vectors.length} vectors for ${batch.length} texts`);
    }
    db.exec("BEGIN");
    try {
      batch.forEach((row, i) => {
        const vector = vectors[i] as Float32Array;
        if (vector.length !== provider.dimension) {
          throw new Error(
            `embedPassages returned ${vector.length} dimensions, expected ${provider.dimension}`,
          );
        }
        insert.run(
          row.chunk_id,
          provider.model,
          provider.dimension,
          encodeVector(normalize(vector)),
        );
      });
      bumpVectorsRev(db);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    done += batch.length;
    options.onProgress?.({ embedded: done, total });
  }
  return {
    embedded: done - start,
    remaining: remainingCount(index, provider.model),
    cancelled,
    modelChanged,
  };
}

function remainingCount(index: PersistedRetrievalIndex, model: string): number {
  return (
    index.database
      .prepare(
        `SELECT count(*) AS n FROM chunks c LEFT JOIN vectors v ON v.chunk_id = c.chunk_id AND v.model = ?
         WHERE v.chunk_id IS NULL AND ${SEARCHED}`,
      )
      .get(model) as { n: number }
  ).n;
}
