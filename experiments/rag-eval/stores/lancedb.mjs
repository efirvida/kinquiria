// (d) LanceDB: vector table, exact search (no ANN index: bypass_vector_index), cosine. Own FTS index optional.
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import * as lancedb from "@lancedb/lancedb";

export const name = "lancedb";

function dirSize(p) {
  let t = 0;
  for (const e of readdirSync(p, { withFileTypes: true })) {
    const f = join(p, e.name);
    t += e.isDirectory() ? dirSize(f) : statSync(f).size;
  }
  return t;
}

const rowsOf = (vectors, dim, from, to, first, texts) =>
  Array.from({ length: to - from }, (_, j) => ({
    id: first + j,
    vector: Array.from(vectors.subarray((from + j) * dim, (from + j + 1) * dim)),
    ...(texts ? { text: texts[from + j] } : {}),
  }));

export async function build({ dim, vectors, path, texts }) {
  if (existsSync(path)) rmSync(path, { recursive: true });
  const db = await lancedb.connect(path);
  const n = vectors.length / dim;
  const STEP = 20000;
  let table;
  for (let from = 0; from < n; from += STEP) {
    const rows = rowsOf(vectors, dim, from, Math.min(n, from + STEP), from, texts);
    if (!table) table = await db.createTable("chunks", rows);
    else await table.add(rows);
  }
  if (texts) await table.createIndex("text", { config: lancedb.Index.fts() });
  let next = n;
  return {
    name,
    table,
    async search(q, k) {
      const rows = await table.query().nearestTo(Array.from(q)).distanceType("cosine").bypassVectorIndex().limit(k).toArray();
      return rows.map((r) => ({ idx: Number(r.id), score: 1 - r._distance }));
    },
    async fts(text, k) {
      const rows = await table.search(text, "fts").limit(k).toArray();
      return rows.map((r) => ({ idx: Number(r.id), score: r._score }));
    },
    async add(vecs) {
      await table.add(rowsOf(vecs, dim, 0, vecs.length / dim, next, null));
      next += vecs.length / dim;
    },
    size: () => dirSize(path),
    close: async () => db.close?.(),
  };
}
