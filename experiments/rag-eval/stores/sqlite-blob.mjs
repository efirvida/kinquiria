// (b) SQLite BLOB column, scan in JS through node:sqlite. Every query reads all rows from the file (page cache warm).
import { existsSync, rmSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { TopK } from "./memory.mjs";

export const name = "sqlite-blob";

export async function build({ dim, vectors, path }) {
  for (const s of ["", "-wal", "-shm"]) if (existsSync(path + s)) rmSync(path + s);
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode=DELETE; CREATE TABLE vec (id INTEGER PRIMARY KEY, v BLOB NOT NULL)");
  const ins = db.prepare("INSERT INTO vec (id, v) VALUES (?, ?)");
  const n = vectors.length / dim;
  db.exec("BEGIN");
  for (let r = 0; r < n; r++) ins.run(r, Buffer.from(vectors.buffer, vectors.byteOffset + r * dim * 4, dim * 4));
  db.exec("COMMIT");
  let next = n;
  const sel = db.prepare("SELECT id, v FROM vec");
  return {
    name,
    async search(q, k) {
      const t = new TopK(k);
      for (const row of sel.iterate()) {
        const b = row.v;
        const v = new Float32Array(b.buffer, b.byteOffset, dim);
        let x = 0;
        for (let d = 0; d < dim; d++) x += v[d] * q[d];
        t.push(x, Number(row.id));
      }
      return t.result();
    },
    async add(vecs) {
      db.exec("BEGIN");
      for (let r = 0; r < vecs.length / dim; r++) ins.run(next++, Buffer.from(vecs.buffer, vecs.byteOffset + r * dim * 4, dim * 4));
      db.exec("COMMIT");
    },
    size: () => statSync(path).size,
    close: async () => db.close(),
  };
}
