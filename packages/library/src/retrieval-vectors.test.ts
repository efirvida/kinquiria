import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { EmbeddingProvider } from "./embedding.js";
import { embedMissing } from "./embedding.js";
import {
  openRetrievalIndex,
  type PersistedRetrievalIndex,
  retrieveFromIndex,
  syncRetrievalIndex,
} from "./retrieval-index.js";
import {
  decodeVector,
  encodeVector,
  fuseVectorFirst,
  normalize,
  reciprocalRankFusion,
  searchVectors,
} from "./retrieval-vectors.js";
import type { IndexInput } from "./retrieve.js";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "retrieval-vectors-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** Deterministic pseudo-random numbers (mulberry32). */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function inputOf(sourceId: string, paragraphs: string[]): IndexInput {
  let text = "";
  const blocks = paragraphs.map((p, n) => {
    if (text !== "") text += "\n\n";
    const start = text.length;
    text += p;
    // One section per block: these tests count one chunk per paragraph, which merging would change.
    return { kind: "paragraph", section: `Body ${n}`, text: p, start, end: text.length };
  });
  return {
    sourceId,
    extracted: {
      status: "extracted",
      extractor: "test@1",
      text,
      textHash: `sha256:${createHash("sha256").update(text).digest("hex")}`,
      blocks,
    },
  };
}

describe("vector encoding and fusion", () => {
  it("round-trips a normalised vector through little-endian float32 bytes", () => {
    const v = normalize([3, 4, 0]);
    assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-6);
    const bytes = encodeVector(v);
    assert.equal(bytes.byteLength, 12);
    assert.deepEqual([...decodeVector(bytes)], [...v]);
    assert.equal(new DataView(bytes.buffer).getFloat32(0, true), v[0]);
    assert.deepEqual([...normalize([0, 0])], [0, 0]);
  });

  it("ranks the vector top-k as cosine plus a weighted lexical rank, vector-first", () => {
    const vector = [
      { chunkId: "a", score: 0.9 },
      { chunkId: "b", score: 0.85 },
      { chunkId: "c", score: 0.5 },
    ];
    const input = JSON.stringify(vector);
    // Lexical order d, b, x, y: b is at rank 2 of 4 -> (4 - 2 + 1) / 4 = 0.75; d is not in the vector list.
    const fused = fuseVectorFirst(vector, ["d", "b", "x", "y"], { weight: 0.1 });
    assert.equal(JSON.stringify(vector), input, "pure: inputs are not changed");
    assert.deepEqual(
      fused.map((h) => h.chunkId),
      ["b", "a", "c"],
      "b is rescued above a; lexical-only chunks are not added",
    );
    assert.ok(Math.abs((fused[0]?.score ?? 0) - (0.85 + 0.075)) < 1e-12);
    assert.equal(fused[0]?.lexical, true);
    assert.equal(fused[1]?.lexical, false);
    assert.equal(fused[0]?.vectorScore, 0.85);
    // The weight decides whether the rescue can overtake a closer vector.
    assert.equal(fuseVectorFirst(vector, ["b"], { weight: 0.1 })[0]?.chunkId, "b");
    assert.equal(fuseVectorFirst(vector, ["b"], { weight: 0.01 })[0]?.chunkId, "a");
    // k cuts the base list; ties break by id.
    assert.equal(fuseVectorFirst(vector, [], { k: 2 }).length, 2);
    assert.deepEqual(
      fuseVectorFirst(
        [
          { chunkId: "z", score: 0.5 },
          { chunkId: "y", score: 0.5 },
        ],
        [],
      ).map((h) => h.chunkId),
      ["y", "z"],
    );
    assert.deepEqual(fuseVectorFirst([], ["a"]), []);
  });

  it("fuses lists by reciprocal rank with k = 60", () => {
    const fused = reciprocalRankFusion([
      ["a", "b"],
      ["b", "c"],
    ]);
    assert.deepEqual(
      fused.map((f) => f.id),
      ["b", "a", "c"],
    );
    assert.ok(Math.abs((fused[0]?.score ?? 0) - (1 / 62 + 1 / 61)) < 1e-12);
    assert.deepEqual(reciprocalRankFusion([["a", "a"]]).length, 1);
  });
});

describe("vector engines", () => {
  const DIM = 16;
  const N = 400;
  let index: PersistedRetrievalIndex;

  before(async () => {
    index = await openRetrievalIndex(join(dir, "engines", "index.sqlite"));
    const inputs = Array.from({ length: 20 }, (_, s) =>
      inputOf(
        `S-${String(s).padStart(2, "0")}`,
        Array.from(
          { length: N / 20 },
          (_, p) => `Source ${s} paragraph ${p} has enough characters to be a chunk.`,
        ),
      ),
    );
    syncRetrievalIndex(index, inputs);
    const next = random(7);
    const ids = index.database.prepare("SELECT chunk_id FROM chunks ORDER BY id").all() as {
      chunk_id: string;
    }[];
    assert.equal(ids.length, N);
    const insert = index.database.prepare(
      "INSERT INTO vectors (chunk_id, model, dim, blob) VALUES (?, 'm', ?, ?)",
    );
    for (const row of ids) {
      insert.run(
        row.chunk_id,
        DIM,
        encodeVector(normalize(Array.from({ length: DIM }, () => next() - 0.5))),
      );
    }
    index.database.prepare("UPDATE meta SET value = '1' WHERE key = 'vectors_rev'").run();
  });
  after(() => index.close());

  it("return the same top-k from the sqlite-vec table and from the BLOB scan", (t) => {
    if (!index.vec.loaded) {
      t.skip(`sqlite-vec is not loadable here: ${index.vec.error ?? "not installed"}`);
      return;
    }
    const next = random(11);
    let overlap = 0;
    let total = 0;
    for (let q = 0; q < 30; q++) {
      const query = Float32Array.from({ length: DIM }, () => next() - 0.5);
      const base = { model: "m", dimension: DIM, query, k: 10, vecLoaded: true } as const;
      const fast = searchVectors(index.database, { ...base, engine: "auto" });
      const slow = searchVectors(index.database, { ...base, engine: "blob-scan" });
      assert.equal(fast.engine, "sqlite-vec");
      assert.equal(slow.engine, "blob-scan");
      const ids = new Set(slow.hits.map((h) => h.chunkId));
      overlap += fast.hits.filter((h) => ids.has(h.chunkId)).length;
      total += slow.hits.length;
      assert.ok(Math.abs((fast.hits[0]?.score ?? 0) - (slow.hits[0]?.score ?? 1)) < 1e-4);
    }
    assert.ok(overlap / total >= 0.99, `top-k overlap ${overlap / total}`);
  });

  it("agree under a source scope too", (t) => {
    if (!index.vec.loaded) {
      t.skip(`sqlite-vec is not loadable here: ${index.vec.error ?? "not installed"}`);
      return;
    }
    const next = random(13);
    const scope = ["S-03", "S-04", "S-05"];
    const query = Float32Array.from({ length: DIM }, () => next() - 0.5);
    const base = { model: "m", dimension: DIM, query, k: 10, scope, vecLoaded: true } as const;
    const fast = searchVectors(index.database, base);
    const slow = searchVectors(index.database, { ...base, engine: "blob-scan" });
    assert.deepEqual(
      fast.hits.map((h) => h.chunkId),
      slow.hits.map((h) => h.chunkId),
    );
  });

  it("uses the JS scan when the extension cannot be loaded, silently in the engine and loudly in the answer", async () => {
    const path = join(dir, "no-vec", "index.sqlite");
    const plain = await openRetrievalIndex(path, {
      loadSqliteVec: async () => {
        throw new Error("Cannot find package 'sqlite-vec'");
      },
    });
    try {
      assert.equal(plain.vec.loaded, false);
      assert.equal(plain.vec.attempted, true);
      const inputs = [
        inputOf("S-1", ["Adaptive mesh refinement lowers the error near singularities."]),
      ];
      syncRetrievalIndex(plain, inputs);
      const provider = fakeProvider("fake-vec", 4, (text) =>
        text.includes("mesh") ? [1, 0, 0, 0] : [0, 1, 0, 0],
      );
      await embedMissing(plain, provider);
      const result = await retrieveFromIndex(plain, { queries: ["mesh"], provider });
      assert.equal(result.vectorEngine, "blob-scan");
      assert.equal(result.status, "ok");
      assert.ok(result.degraded.some((d) => d.reason.startsWith("vector engine fallback")));
      assert.ok(result.hits[0]?.signals.includes("vector"));
    } finally {
      plain.close();
    }
  });

  it("reports sqlite-vec as the engine when it is loaded and the same hits as the forced JS scan", async (t) => {
    if (!index.vec.loaded) {
      t.skip(`sqlite-vec is not loadable here: ${index.vec.error ?? "not installed"}`);
      return;
    }
    const provider = fakeProvider("m", DIM, () =>
      Array.from({ length: DIM }, (_, i) => (i === 3 ? 1 : 0.1)),
    );
    const fast = await retrieveFromIndex(index, {
      queries: ["paragraph"],
      provider,
      limit: 20,
      perSource: 20,
    });
    const slow = await retrieveFromIndex(index, {
      queries: ["paragraph"],
      provider,
      limit: 20,
      perSource: 20,
      vectorEngine: "blob-scan",
    });
    assert.equal(fast.vectorEngine, "sqlite-vec");
    assert.equal(slow.vectorEngine, "blob-scan");
    assert.equal(
      fast.degraded.some((d) => d.reason.startsWith("vector engine fallback")),
      false,
    );
    const ids = new Set(slow.hits.map((h) => h.chunkId));
    assert.ok(fast.hits.filter((h) => ids.has(h.chunkId)).length / slow.hits.length >= 0.99);
  });

  it("rebuilds the vec0 table after the vectors change", (t) => {
    if (!index.vec.loaded) {
      t.skip(`sqlite-vec is not loadable here: ${index.vec.error ?? "not installed"}`);
      return;
    }
    const query = new Float32Array(DIM).fill(0.25);
    const base = { model: "m", dimension: DIM, query, k: 5, vecLoaded: true } as const;
    const first = searchVectors(index.database, base);
    const target = first.hits[4]?.chunkId as string;
    index.database
      .prepare("UPDATE vectors SET blob = ? WHERE chunk_id = ?")
      .run(encodeVector(normalize(query)), target);
    index.database.prepare("UPDATE meta SET value = '2' WHERE key = 'vectors_rev'").run();
    const second = searchVectors(index.database, base);
    assert.equal(second.hits[0]?.chunkId, target);
    assert.equal(second.engine, "sqlite-vec");
  });
});

function fakeProvider(
  model: string,
  dimension: number,
  vectorOf: (text: string) => number[],
): EmbeddingProvider {
  const embed = async (texts: string[]) => texts.map((text) => Float32Array.from(vectorOf(text)));
  return { id: "fake", model, dimension, embedPassages: embed, embedQueries: embed };
}
