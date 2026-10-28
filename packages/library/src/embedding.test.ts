import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { type EmbeddingProvider, embedMissing } from "./embedding.js";
import {
  NO_EVIDENCE_FLOORS,
  noEvidenceFloor,
  openRetrievalIndex,
  type PersistedRetrievalIndex,
  retrieveFromIndex,
  syncRetrievalIndex,
  vectorStatus,
} from "./retrieval-index.js";
import type { IndexInput } from "./retrieve.js";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "embedding-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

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

/** Hash-based vectors, deterministic; every text maps to a fixed unit-ish vector. */
function hashProvider(model: string, dimension: number, calls: string[][] = []): EmbeddingProvider {
  const one = (text: string) => {
    const digest = createHash("sha256").update(text).digest();
    return Float32Array.from(
      { length: dimension },
      (_, i) => (digest[i % 32] as number) / 255 + 0.01,
    );
  };
  return {
    id: "hash",
    model,
    dimension,
    async embedPassages(texts) {
      calls.push(texts);
      return texts.map(one);
    },
    async embedQueries(texts) {
      return texts.map(one);
    },
  };
}

const docs = [
  inputOf("S-1", [
    "Adaptive refinement reduces the error near singularities of the solution.",
    "The finite element method discretises a domain into a mesh of elements.",
    "Spectral methods use global basis functions instead of local ones.",
  ]),
  inputOf("S-2", [
    "Turbulent flows develop a cascade of eddies from large to small scales.",
    "Direct numerical simulation resolves every scale of a turbulent flow.",
  ]),
];

describe("embedMissing", () => {
  let index: PersistedRetrievalIndex;
  before(async () => {
    index = await openRetrievalIndex(join(dir, "a", "index.sqlite"));
    syncRetrievalIndex(index, docs);
  });
  after(() => index.close());

  it("embeds in bounded batches, reports progress, and stores normalised vectors", async () => {
    const calls: string[][] = [];
    const progress: number[] = [];
    const provider = hashProvider("hash-a", 8, calls);
    const report = await embedMissing(index, provider, {
      batchSize: 2,
      onProgress: (p) => progress.push(p.embedded),
    });
    assert.equal(report.embedded, 5);
    assert.equal(report.remaining, 0);
    assert.equal(report.cancelled, false);
    assert.deepEqual(
      calls.map((c) => c.length),
      [2, 2, 1],
    );
    assert.deepEqual(progress, [2, 4, 5]);
    const row = index.database
      .prepare("SELECT dim, length(blob) AS bytes FROM vectors LIMIT 1")
      .get() as {
      dim: number;
      bytes: number;
    };
    assert.deepEqual([row.dim, row.bytes], [8, 32]);
    assert.equal(vectorStatus(index, "hash-a").state, "ready");
  });

  it("embeds nothing when every chunk has a vector, and only the new chunks after a sync", async () => {
    const calls: string[][] = [];
    const provider = hashProvider("hash-a", 8, calls);
    assert.equal((await embedMissing(index, provider)).embedded, 0);
    assert.equal(calls.length, 0);
    syncRetrievalIndex(index, [
      ...docs,
      inputOf("S-3", ["Graph networks pass messages along the edges of a graph."]),
    ]);
    assert.equal(vectorStatus(index, "hash-a").state, "partial");
    const report = await embedMissing(index, provider);
    assert.equal(report.embedded, 1);
    assert.deepEqual(calls, [["Graph networks pass messages along the edges of a graph."]]);
  });

  it("is resumable after a cancel", async () => {
    const other = await openRetrievalIndex(join(dir, "b", "index.sqlite"));
    try {
      syncRetrievalIndex(other, docs);
      const controller = new AbortController();
      const provider = hashProvider("hash-a", 8);
      const report = await embedMissing(other, provider, {
        batchSize: 2,
        signal: controller.signal,
        onProgress: () => controller.abort(),
      });
      assert.equal(report.cancelled, true);
      assert.equal(report.embedded, 2);
      assert.equal(report.remaining, 3);
      assert.equal(vectorStatus(other, "hash-a").state, "partial");
      const resumed = await embedMissing(other, provider);
      assert.deepEqual([resumed.embedded, resumed.remaining, resumed.cancelled], [3, 0, false]);
    } finally {
      other.close();
    }
  });

  it("rejects a provider that returns the wrong count or dimension and keeps the earlier batches", async () => {
    const other = await openRetrievalIndex(join(dir, "c", "index.sqlite"));
    try {
      syncRetrievalIndex(other, docs);
      const bad: EmbeddingProvider = {
        ...hashProvider("hash-a", 8),
        embedPassages: async () => [],
      };
      await assert.rejects(embedMissing(other, bad), /returned 0 vectors/);
      const wrong: EmbeddingProvider = {
        ...hashProvider("hash-a", 8),
        embedPassages: async (texts) => texts.map(() => new Float32Array(3)),
      };
      await assert.rejects(embedMissing(other, wrong), /3 dimensions, expected 8/);
      assert.equal(vectorStatus(other, "hash-a").embedded, 0);
    } finally {
      other.close();
    }
  });

  it("marks the vectors stale on a model change and never mixes the models", async () => {
    const a = hashProvider("hash-a", 8);
    const b = hashProvider("hash-b", 8);
    assert.equal(vectorStatus(index, "hash-a").state, "ready");
    assert.equal(vectorStatus(index, "hash-b").state, "stale");
    const beforeChange = await retrieveFromIndex(index, {
      queries: ["turbulent eddies"],
      provider: b,
    });
    assert.equal(
      beforeChange.vectorEngine,
      "none",
      "the vectors of model a are not used for model b",
    );
    assert.ok(beforeChange.degraded.some((d) => d.reason === "embedding model changed"));
    assert.ok(beforeChange.degraded.some((d) => d.reason.startsWith("lexical only")));
    assert.ok(beforeChange.hits.every((h) => !h.signals.includes("vector")));

    const report = await embedMissing(index, b);
    assert.equal(report.modelChanged, true);
    assert.equal(vectorStatus(index, "hash-b").state, "ready");
    assert.equal(vectorStatus(index, "hash-a").state, "stale");
    const models = index.database.prepare("SELECT DISTINCT model FROM vectors").all() as {
      model: string;
    }[];
    assert.deepEqual(
      models.map((m) => m.model),
      ["hash-b"],
    );

    const old = await retrieveFromIndex(index, { queries: ["turbulent eddies"], provider: a });
    assert.ok(old.degraded.some((d) => d.reason === "embedding model changed"));
    const now = await retrieveFromIndex(index, { queries: ["turbulent eddies"], provider: b });
    assert.equal(
      now.degraded.some((d) => d.reason === "embedding model changed"),
      false,
    );
    assert.ok(now.hits.some((h) => h.signals.includes("vector")));
  });

  it("stores the calibrated floor of a known model and none for an unknown one", async () => {
    const known = await openRetrievalIndex(join(dir, "d", "index.sqlite"));
    try {
      syncRetrievalIndex(known, docs);
      await embedMissing(known, hashProvider("Xenova/multilingual-e5-small", 8));
      assert.equal(
        noEvidenceFloor(known, "Xenova/multilingual-e5-small"),
        NO_EVIDENCE_FLOORS["Xenova/multilingual-e5-small"],
      );
      await embedMissing(known, hashProvider("some/other-model", 8));
      assert.equal(noEvidenceFloor(known, "some/other-model"), undefined);
      assert.equal(
        noEvidenceFloor(known, "Xenova/multilingual-e5-small"),
        NO_EVIDENCE_FLOORS["Xenova/multilingual-e5-small"],
        "the table still knows the model",
      );
    } finally {
      known.close();
    }
  });
});
