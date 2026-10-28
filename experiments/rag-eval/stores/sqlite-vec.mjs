// (c) sqlite-vec: vec0 virtual table (exact KNN, cosine), loaded into node:sqlite; FTS5 lives in the same file.
import { existsSync, rmSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as sqliteVec from "sqlite-vec";

export const name = "sqlite-vec";

/** Opens the file with the extension. `extensionPath` overrides the packaged one (used to prove the failure path). */
export function open(path, extensionPath) {
  const db = new DatabaseSync(path, { allowExtension: true });
  try {
    if (extensionPath) db.loadExtension(extensionPath);
    else sqliteVec.load(db);
    return { db, vecError: null };
  } catch (e) {
    return { db, vecError: String(e.message ?? e) };
  }
}

export async function build({ dim, vectors, path, chunks, lexicalText }) {
  for (const s of ["", "-wal", "-shm"]) if (existsSync(path + s)) rmSync(path + s);
  const { db, vecError } = open(path);
  if (vecError) throw new Error(vecError);
  db.exec("PRAGMA journal_mode=DELETE");
  db.exec(`CREATE VIRTUAL TABLE vec USING vec0(embedding float[${dim}] distance_metric=cosine)`);
  if (chunks) db.exec("CREATE VIRTUAL TABLE fts USING fts5(text, tokenize = 'unicode61 remove_diacritics 0')");
  const ins = db.prepare("INSERT INTO vec (rowid, embedding) VALUES (?, ?)");
  const n = vectors.length / dim;
  db.exec("BEGIN");
  for (let r = 0; r < n; r++) ins.run(BigInt(r + 1), Buffer.from(vectors.buffer, vectors.byteOffset + r * dim * 4, dim * 4));
  if (chunks) {
    const f = db.prepare("INSERT INTO fts (rowid, text) VALUES (?, ?)");
    chunks.forEach((c, r) => f.run(BigInt(r + 1), lexicalText(c)));
  }
  db.exec("COMMIT");
  let next = n + 1;
  const knn = db.prepare("SELECT rowid, distance FROM vec WHERE embedding MATCH ? AND k = ? ORDER BY distance");
  return {
    name,
    db,
    async search(q, k) {
      const rows = knn.all(Buffer.from(q.buffer, q.byteOffset, dim * 4), k);
      return rows.map((r) => ({ idx: Number(r.rowid) - 1, score: 1 - r.distance }));
    },
    async add(vecs) {
      db.exec("BEGIN");
      for (let r = 0; r < vecs.length / dim; r++) ins.run(BigInt(next++), Buffer.from(vecs.buffer, vecs.byteOffset + r * dim * 4, dim * 4));
      db.exec("COMMIT");
    },
    size: () => statSync(path).size,
    close: async () => db.close(),
  };
}
