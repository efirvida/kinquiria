import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import { type EmbeddingProvider, embedMissing } from "./embedding.js";
import {
  languageCounts,
  NO_EVIDENCE_FLOORS,
  openRetrievalIndex,
  type PersistedRetrievalIndex,
  readFromIndex,
  rebuildRetrievalIndex,
  retrieveFromIndex,
  SCHEMA_VERSION,
  syncRetrievalIndex,
  varied,
  WEAK_BELOW,
} from "./retrieval-index.js";
import type { IndexInput } from "./retrieve.js";
import type { BlockRegion } from "./text.js";

let dir: string;
let counter = 0;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "retrieval-index-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

const freshPath = () => join(dir, `case-${counter++}`, "index.sqlite");

interface Spec {
  kind?: string;
  text: string;
  regions?: BlockRegion[];
}

function inputOf(
  sourceId: string,
  specs: (string | Spec)[],
  extra: { abstractOnly?: boolean } = {},
): IndexInput {
  let text = "";
  const blocks = specs.map((raw, n) => {
    const spec = typeof raw === "string" ? { text: raw } : raw;
    if (text !== "") text += "\n\n";
    const start = text.length;
    text += spec.text;
    return {
      kind: spec.kind ?? "paragraph",
      // One section per block: these tests count one chunk per paragraph, which merging would change.
      section: `Body ${n}`,
      text: spec.text,
      start,
      end: text.length,
      ...(spec.regions === undefined ? {} : { regions: spec.regions }),
    };
  });
  return {
    sourceId,
    ...(extra.abstractOnly === true ? { abstractOnly: true } : {}),
    extracted: {
      status: "extracted",
      extractor: "test@1",
      text,
      textHash: `sha256:${createHash("sha256").update(text).digest("hex")}`,
      blocks,
    },
  };
}

const chunkIds = (index: PersistedRetrievalIndex) =>
  (
    index.database.prepare("SELECT chunk_id FROM chunks ORDER BY chunk_id").all() as {
      chunk_id: string;
    }[]
  ).map((r) => r.chunk_id);

const rowIds = (index: PersistedRetrievalIndex, sourceId: string) =>
  (
    index.database
      .prepare("SELECT id FROM chunks WHERE source_id = ? ORDER BY id")
      .all(sourceId) as { id: number }[]
  ).map((r) => r.id);

const docs = (): IndexInput[] => [
  inputOf("S-1", [
    "The finite element method discretises a domain into a mesh of small elements.",
    "Adaptive refinement reduces the error near singularities of the solution.",
  ]),
  inputOf("S-2", [
    "Spectral methods use global basis functions instead of a local mesh.",
    "Turbulent flows develop a cascade of eddies from large to small scales.",
  ]),
  { sourceId: "S-3" },
];

/** A provider whose vectors are given by the caller, per text. */
function provider(
  model: string,
  dimension: number,
  vectorOf: (text: string) => number[],
): EmbeddingProvider {
  const embed = async (texts: string[]) => texts.map((text) => Float32Array.from(vectorOf(text)));
  return { id: "fake", model, dimension, embedPassages: embed, embedQueries: embed };
}

describe("persisted index: sync", () => {
  it("indexes sources, lists sources without text", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      const report = syncRetrievalIndex(index, docs());
      assert.deepEqual(report.added, ["S-1", "S-2"]);
      assert.deepEqual(report.missingText, ["S-3"]);
      assert.deepEqual(index.missingText, ["S-3"]);
      const result = await retrieveFromIndex(index, {
        queries: ["adaptive refinement of the mesh"],
      });
      assert.equal(result.status, "ok");
      assert.equal(result.vectorEngine, "none");
      assert.deepEqual(result.degraded, [{ reason: "no extracted text", sourceIds: ["S-3"] }]);
      const top = result.hits[0];
      assert.deepEqual(top?.signals, ["lexical"]);
      assert.equal(top?.queryTerms, 3);
      assert.ok(top && top.matchedTerms >= 2);
      assert.equal(top?.locator.assetId, top?.textAssetId);
    } finally {
      index.close();
    }
  });

  it("skips an unchanged source, replaces a changed one, deletes a removed one", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, docs());
      const s1 = rowIds(index, "S-1");
      const s2 = rowIds(index, "S-2");
      const again = syncRetrievalIndex(index, docs());
      assert.deepEqual([again.added, again.replaced, again.removed], [[], [], []]);
      assert.deepEqual(again.unchanged, ["S-1", "S-2"]);
      assert.deepEqual(rowIds(index, "S-1"), s1, "nothing was rewritten");

      const changed = [
        inputOf("S-1", ["A different text about finite volume schemes for conservation laws."]),
        docs()[1] as IndexInput,
        { sourceId: "S-3" },
      ];
      const second = syncRetrievalIndex(index, changed);
      assert.deepEqual(second.replaced, ["S-1"]);
      assert.deepEqual(second.unchanged, ["S-2"]);
      assert.deepEqual(rowIds(index, "S-2"), s2);
      assert.equal(
        (await retrieveFromIndex(index, { queries: ["singularities"] })).status,
        "no_evidence",
      );
      assert.equal((await retrieveFromIndex(index, { queries: ["volume schemes"] })).status, "ok");

      const third = syncRetrievalIndex(index, [docs()[1] as IndexInput]);
      assert.deepEqual(third.removed, ["S-1"]);
      assert.equal(chunkIds(index).length, 2);
      assert.equal(
        (index.database.prepare("SELECT count(*) AS n FROM chunk_text").get() as { n: number }).n,
        2,
        "the text of a removed source is gone from the FTS table",
      );
      assert.deepEqual(index.missingText, []);
    } finally {
      index.close();
    }
  });

  it("deletes a source whose text disappeared and lists it as missing; drops its vectors", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      const fake = provider("m", 2, () => [1, 0]);
      syncRetrievalIndex(index, docs());
      await embedMissing(index, fake);
      const report = syncRetrievalIndex(index, [{ sourceId: "S-1" }, docs()[1] as IndexInput]);
      assert.deepEqual(report.removed, ["S-1"]);
      assert.deepEqual(report.missingText, ["S-1"]);
      assert.equal(
        (index.database.prepare("SELECT count(*) AS n FROM vectors").get() as { n: number }).n,
        2,
      );
    } finally {
      index.close();
    }
  });

  it("treats a change of the extractor or of abstract-only as a change, and ignores input order", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      const a = inputOf("S-1", ["Adaptive refinement reduces the error near singularities."]);
      syncRetrievalIndex(index, [a, docs()[1] as IndexInput]);
      const flagged = inputOf(
        "S-1",
        ["Adaptive refinement reduces the error near singularities."],
        { abstractOnly: true },
      );
      const report = syncRetrievalIndex(index, [docs()[1] as IndexInput, flagged]);
      assert.deepEqual(report.replaced, ["S-1"]);
      assert.deepEqual(report.unchanged, ["S-2"]);
    } finally {
      index.close();
    }
  });

  it("persists across a reopen", async () => {
    const path = freshPath();
    const first = await openRetrievalIndex(path);
    syncRetrievalIndex(first, docs());
    first.close();
    const second = await openRetrievalIndex(path);
    try {
      assert.deepEqual(second.missingText, ["S-3"]);
      assert.deepEqual(syncRetrievalIndex(second, docs()).unchanged, ["S-1", "S-2"]);
    } finally {
      second.close();
    }
  });
});

describe("persisted index: rebuild and recovery", () => {
  it("a rebuild equals a fresh build: same chunk ids, same ranked answers", async () => {
    const fresh = await openRetrievalIndex(freshPath());
    const rebuilt = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(fresh, docs());
      syncRetrievalIndex(rebuilt, [docs()[1] as IndexInput]);
      await rebuildRetrievalIndex(rebuilt, docs());
      assert.deepEqual(chunkIds(rebuilt), chunkIds(fresh));
      for (const q of ["mesh", "turbulent eddies", "adaptive refinement of the mesh"]) {
        assert.deepEqual(
          await retrieveFromIndex(rebuilt, { queries: [q] }),
          await retrieveFromIndex(fresh, { queries: [q] }),
        );
      }
      assert.deepEqual(rebuilt.missingText, ["S-3"]);
    } finally {
      fresh.close();
      rebuilt.close();
    }
  });

  it("deletes and rebuilds a corrupt file", async () => {
    const path = freshPath();
    const seed = await openRetrievalIndex(path);
    seed.close();
    writeFileSync(path, Buffer.from("this is not a database, not even close ".repeat(40)));
    const index = await openRetrievalIndex(path);
    try {
      syncRetrievalIndex(index, docs());
      assert.equal((await retrieveFromIndex(index, { queries: ["turbulent"] })).status, "ok");
    } finally {
      index.close();
    }
  });

  it("deletes and rebuilds a file of a newer schema", async () => {
    const path = freshPath();
    const seed = await openRetrievalIndex(path);
    seed.close();
    const raw = new DatabaseSync(path);
    raw.exec("UPDATE meta SET value = '999' WHERE key = 'schema_version'");
    raw.exec("CREATE TABLE from_the_future (x)");
    raw.close();
    const index = await openRetrievalIndex(path);
    try {
      const tables = index.database
        .prepare("SELECT name FROM sqlite_master WHERE name = 'from_the_future'")
        .all();
      assert.deepEqual(tables, []);
      assert.equal(
        (
          index.database.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as {
            value: string;
          }
        ).value,
        String(SCHEMA_VERSION),
      );
      syncRetrievalIndex(index, docs());
    } finally {
      index.close();
    }
  });

  it("rebuilds a file made by another chunker version", async () => {
    const path = freshPath();
    const seed = await openRetrievalIndex(path);
    syncRetrievalIndex(seed, docs());
    seed.database.exec("UPDATE meta SET value = 'chunks@0' WHERE key = 'chunker_version'");
    seed.close();
    const index = await openRetrievalIndex(path);
    try {
      assert.deepEqual(chunkIds(index), []);
      assert.equal(
        (
          index.database.prepare("SELECT value FROM meta WHERE key = 'chunker_version'").get() as {
            value: string;
          }
        ).value,
        "chunks@4",
      );
    } finally {
      index.close();
    }
  });

  it("waits for a file that another program writes, and never deletes it", async () => {
    const path = freshPath();
    const seed = await openRetrievalIndex(path);
    syncRetrievalIndex(seed, docs());
    seed.close();
    const holder = new DatabaseSync(path);
    holder.exec("BEGIN EXCLUSIVE");
    try {
      await assert.rejects(
        openRetrievalIndex(path, { busyMs: 20 }).then((index) => {
          index.close();
        }),
        /another program is writing the index/,
      );
    } finally {
      holder.close();
    }
    const index = await openRetrievalIndex(path);
    try {
      assert.equal((await retrieveFromIndex(index, { queries: ["mesh"] })).status, "ok");
    } finally {
      index.close();
    }
  });

  it("writes nothing outside its own file", async () => {
    const path = freshPath();
    const folder = join(path, "..");
    const index = await openRetrievalIndex(path);
    syncRetrievalIndex(index, docs());
    await embedMissing(
      index,
      provider("m", 2, () => [1, 0]),
    );
    await rebuildRetrievalIndex(index, docs());
    index.close();
    assert.deepEqual(readdirSync(folder).sort(), ["index.sqlite"]);
    assert.equal(existsSync(`${path}-journal`), false);
  });
});

describe("retrieval over the index", () => {
  let index: PersistedRetrievalIndex;
  before(async () => {
    index = await openRetrievalIndex(freshPath());
    syncRetrievalIndex(index, docs());
  });
  after(() => index.close());

  it("merges formulations: a Spanish one that matches nothing plus an English one that does", async () => {
    const spanish = "¿cómo se tratan las singularidades de la solución?";
    const english = "adaptive refinement error singularities";
    assert.equal((await retrieveFromIndex(index, { queries: [spanish] })).status, "no_evidence");
    const merged = await retrieveFromIndex(index, { queries: [spanish, english] });
    const alone = await retrieveFromIndex(index, { queries: [english] });
    assert.equal(merged.status, "ok");
    assert.deepEqual(
      merged.hits.map((h) => h.chunkId),
      alone.hits.map((h) => h.chunkId),
    );
    assert.equal(merged.hits[0]?.sourceId, "S-1");
    assert.equal(merged.hits[0]?.matchedTerms, 4, "the better formulation is the one reported");
    assert.equal(merged.hits[0]?.queryTerms, 4);
  });

  it("ranks a chunk found by both formulations above one found by one", async () => {
    const result = await retrieveFromIndex(index, { queries: ["mesh", "spectral basis mesh"] });
    assert.equal(result.hits[0]?.sourceId, "S-2");
  });

  it("keeps the best passages of one source, and the last third of the answer for others", () => {
    const of = (text: string) => varied([...text], 6, (one) => one).join("");
    assert.equal(of("AAAAAABC"), "AAAABC");
    assert.equal(of("AABAAAAC"), "AABAAC", "in the order they had");
    assert.equal(of("AAAAAAAA"), "AAAAAA", "with no other source, all of them are of that one");
    assert.equal(of("AB"), "AB");
  });

  it("limits the answer, caps the chunks per source and honours a source scope", async () => {
    const wide = await retrieveFromIndex(index, {
      queries: ["the of a mesh methods error scales"],
      limit: 100,
    });
    assert.ok(wide.hits.length >= 3);
    assert.equal(
      (await retrieveFromIndex(index, { queries: ["mesh methods error scales"], limit: 1 })).hits
        .length,
      1,
    );
    const capped = await retrieveFromIndex(index, {
      queries: ["mesh methods error scales"],
      perSource: 1,
    });
    assert.equal(new Set(capped.hits.map((h) => h.sourceId)).size, capped.hits.length);
    const scoped = await retrieveFromIndex(index, { queries: ["mesh"], sourceIds: ["S-2"] });
    assert.deepEqual([...new Set(scoped.hits.map((h) => h.sourceId))], ["S-2"]);
    assert.deepEqual(scoped.degraded, [], "a source outside the scope is not reported");
  });

  it("flags abstract-only hits and notes them", async () => {
    const other = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(other, [
        inputOf("A-1", ["A short abstract about mesh adaptivity and its error."], {
          abstractOnly: true,
        }),
        docs()[0] as IndexInput,
      ]);
      const result = await retrieveFromIndex(other, { queries: ["mesh adaptivity"] });
      const hit = result.hits.find((h) => h.sourceId === "A-1");
      assert.equal(hit?.degraded, "abstract-only");
      assert.equal(result.hits.find((h) => h.sourceId === "S-1")?.degraded, undefined);
      assert.deepEqual(result.degraded.find((d) => d.reason === "abstract only")?.sourceIds, [
        "A-1",
      ]);
    } finally {
      other.close();
    }
  });

  it("finds a row in the middle of a long table by what its caption and its columns say", async () => {
    const other = await openRetrievalIndex(freshPath());
    try {
      const rows = Array.from({ length: 90 }, (_, i) => `Species number ${i}\t${i * 3}\t0.7${i}`);
      const head = "Table 2 Basal metabolism of marsupials.\nSpecies\tBody mass (g)\tExponent";
      syncRetrievalIndex(other, [
        inputOf("T-1", [{ kind: "table", text: [head, ...rows].join("\n") }]),
      ]);
      const { hits } = await retrieveFromIndex(other, {
        queries: ["marsupials species number 80"],
      });
      assert.match(hits[0]?.text ?? "", /^Species number 80\t/m);
      assert.equal(hits[0]?.tableHead, head);
      const read = readFromIndex(other, { sourceId: "T-1" });
      assert.deepEqual(
        read.hits.map((hit) => hit.tableHead === undefined),
        read.hits.map((_, at) => at === 0),
      );
    } finally {
      other.close();
    }
  });

  it("preserves regions and the locator of the chunk", async () => {
    const regions: BlockRegion[] = [{ page: 3, x: 10, y: 20, width: 300, height: 40 }];
    const other = await openRetrievalIndex(freshPath());
    try {
      const input = inputOf("R-1", [
        "Introductory paragraph without anything special in it at all.",
        {
          text: "The turbulent cascade transfers energy from large eddies to small ones.",
          regions,
        },
      ]);
      syncRetrievalIndex(other, [input]);
      const hit = (await retrieveFromIndex(other, { queries: ["turbulent cascade"] })).hits[0];
      assert.deepEqual(hit?.regions, regions);
      const selector = hit?.locator.selectors[0];
      assert.ok(selector && "value" in selector);
      const [from, to] = String(selector.value).replace("char=", "").split(",").map(Number);
      const text = input.extracted?.text ?? "";
      assert.equal(text.slice(from, to), hit?.text);
      assert.equal(text.slice(hit?.block.start, hit?.block.end).startsWith("The turbulent"), true);
    } finally {
      other.close();
    }
  });

  it("is lexical only, and says so, when vectors are requested but absent", async () => {
    const result = await retrieveFromIndex(index, {
      queries: ["turbulent eddies"],
      provider: provider("m", 2, () => [1, 0]),
    });
    assert.equal(result.status, "ok");
    assert.equal(result.vectorEngine, "none");
    const reasons = result.degraded.map((d) => d.reason);
    assert.ok(reasons.includes("no vector index"));
    assert.ok(reasons.includes("lexical only: vectors requested but unavailable"));
    assert.ok(result.hits.every((h) => h.signals.join() === "lexical"));
  });

  it("falls back to lexical, noted, when embedding the query fails", async () => {
    const broken: EmbeddingProvider = {
      ...provider("m", 2, () => [1, 0]),
      embedQueries: async () => {
        throw new Error("model is not loaded");
      },
    };
    const other = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(other, docs());
      await embedMissing(
        other,
        provider("m", 2, () => [1, 0]),
      );
      const result = await retrieveFromIndex(other, { queries: ["turbulent"], provider: broken });
      assert.equal(result.status, "ok");
      assert.ok(result.degraded.some((d) => d.reason.includes("model is not loaded")));
      assert.ok(result.degraded.some((d) => d.reason.startsWith("lexical only")));
    } finally {
      other.close();
    }
  });
});

describe("no evidence and weak hits", () => {
  const E5 = "Xenova/multilingual-e5-small";
  const floor = NO_EVIDENCE_FLOORS[E5] as number;
  const weakBelow = WEAK_BELOW[E5] as number;

  it("the floor sits under the weak line, so there is a band of weak leads between them", () => {
    assert.ok(floor < weakBelow);
  });

  /** Passages all point to e0; a query points to e0 with the cosine its text states: "cos=0.9". */
  const withCosines = (model: string) =>
    provider(model, 2, (text) => {
      const m = /cos=([0-9.]+)/.exec(text);
      if (m === null) return [1, 0];
      const c = Number(m[1]);
      return [c, Math.sqrt(1 - c * c)];
    });

  async function indexWithVectors(model: string) {
    const index = await openRetrievalIndex(freshPath());
    syncRetrievalIndex(index, docs());
    await embedMissing(index, withCosines(model));
    return index;
  }

  it("lexical only: no query term in any chunk is no_evidence, with no hits", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, docs());
      const result = await retrieveFromIndex(index, { queries: ["blockchain consensus"] });
      assert.equal(result.status, "no_evidence");
      assert.deepEqual(result.hits, []);
      assert.equal(
        (await retrieveFromIndex(index, { queries: ["the of and"] })).status,
        "no_evidence",
      );
      assert.equal((await retrieveFromIndex(index, { queries: [] })).status, "no_evidence");
    } finally {
      index.close();
    }
  });

  it("with vectors: no lexical support and a cosine under the floor is no_evidence; above it, weak evidence", async () => {
    const index = await indexWithVectors(E5);
    try {
      const p = withCosines(E5);
      const under = await retrieveFromIndex(index, {
        queries: [`blockchain cos=${floor - 0.05}`],
        provider: p,
      });
      assert.equal(under.status, "no_evidence");
      assert.equal(under.noEvidenceFloor, floor);
      assert.ok((under.topVectorScore ?? 0) < floor);
      const over = await retrieveFromIndex(index, {
        queries: [`blockchain cos=${floor + 0.05}`],
        provider: p,
      });
      assert.equal(over.status, "ok");
      assert.ok(over.hits.every((h) => h.signals.join() === "vector" && h.matchedTerms === 0));
      const near = await retrieveFromIndex(index, {
        queries: [`blockchain cos=${floor + 0.01}`],
        provider: p,
      });
      assert.ok(
        near.hits.every((h) => h.weak),
        "just over the floor and no shared terms: weak",
      );
      const between = await retrieveFromIndex(index, {
        queries: [`blockchain cos=${(floor + weakBelow) / 2}`],
        provider: p,
      });
      assert.equal(
        between.status,
        "ok",
        "between the floor and the weak line: a lead, never no_evidence",
      );
      assert.ok(between.hits.length > 0 && between.hits.every((h) => h.weak));
      const far = await retrieveFromIndex(index, {
        queries: [`blockchain cos=${weakBelow + 0.02}`],
        provider: p,
      });
      assert.ok(
        far.hits.every((h) => !h.weak),
        "above the weak line: not weak, even without shared terms",
      );
    } finally {
      index.close();
    }
  });

  it("lexical support keeps the answer even when the cosine is under the floor", async () => {
    const index = await indexWithVectors(E5);
    try {
      const result = await retrieveFromIndex(index, {
        queries: [`turbulent eddies cos=${floor - 0.2}`],
        provider: withCosines(E5),
      });
      assert.equal(result.status, "ok");
      const lexical = result.hits.filter((h) => h.signals.includes("lexical"));
      assert.ok(lexical.length > 0);
      assert.ok(lexical.every((h) => h.signals.includes("vector")));
    } finally {
      index.close();
    }
  });

  it("an unknown model has no floor: vector evidence alone is never no_evidence, and its hits are weak", async () => {
    const index = await indexWithVectors("some/unknown-model");
    try {
      const p = withCosines("some/unknown-model");
      const result = await retrieveFromIndex(index, {
        queries: ["blockchain cos=0.1"],
        provider: p,
      });
      assert.equal(result.status, "ok");
      assert.equal(result.noEvidenceFloor, undefined);
      assert.ok(result.hits.length > 0 && result.hits.every((h) => h.weak));
      const strong = await retrieveFromIndex(index, {
        queries: ["turbulent eddies cascade scales cos=0.99"],
        provider: p,
      });
      assert.ok(
        strong.hits.some((h) => !h.weak),
        "a hit that shares most of the query terms is not weak",
      );
    } finally {
      index.close();
    }
  });

  it("a lexical hit is weak under 34% of the query terms and not weak above", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, docs());
      const result = await retrieveFromIndex(index, {
        queries: ["turbulent cascade zebra giraffe quantum lattice"],
        limit: 1,
      });
      assert.equal(result.hits[0]?.queryTerms, 6);
      assert.equal(result.hits[0]?.matchedTerms, 2);
      assert.equal(result.hits[0]?.weak, true);
      const good = await retrieveFromIndex(index, {
        queries: ["turbulent cascade eddies"],
        limit: 1,
      });
      assert.equal(good.hits[0]?.weak, false);
    } finally {
      index.close();
    }
  });
});

describe("golden: six synthetic papers, a clustered fake embedder", () => {
  const CLUSTERS: Record<string, string[]> = {
    mesh: [
      "mesh",
      "meshes",
      "refinement",
      "adaptive",
      "elements",
      "malla",
      "refinamiento",
      "adaptativo",
      "adaptativa",
      "elementos",
    ],
    turbulence: [
      "turbulent",
      "turbulence",
      "eddies",
      "cascade",
      "flow",
      "flows",
      "turbulencia",
      "remolinos",
      "flujo",
    ],
    graph: [
      "graph",
      "graphs",
      "nodes",
      "message",
      "passing",
      "grafo",
      "grafos",
      "nodos",
      "mensajes",
    ],
    protein: [
      "protein",
      "proteins",
      "folding",
      "residues",
      "amino",
      "proteina",
      "plegamiento",
      "residuos",
    ],
    battery: [
      "battery",
      "electrolyte",
      "lithium",
      "anode",
      "cathode",
      "bateria",
      "electrolito",
      "litio",
    ],
    climate: [
      "climate",
      "downscaling",
      "precipitation",
      "temperature",
      "clima",
      "precipitacion",
      "temperatura",
    ],
  };
  const names = Object.keys(CLUSTERS);
  const DIM = 24;

  const noise = (token: string) => {
    const digest = createHash("sha256").update(token).digest();
    return Array.from({ length: DIM }, (_, i) => ((digest[i % 32] as number) / 255 - 0.5) * 0.05);
  };

  /** Each token adds its cluster's axis (or a small hash-noise vector), so texts of one topic are close, whatever the language. */
  const clustered = (): EmbeddingProvider => {
    const embed = async (texts: string[]) =>
      texts.map((text) => {
        const v = new Float32Array(DIM);
        for (const token of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
          const cluster = names.findIndex((n) => CLUSTERS[n]?.includes(token));
          if (cluster >= 0) v[cluster] = (v[cluster] as number) + 1;
          else for (const [i, x] of noise(token).entries()) v[i] = (v[i] as number) + x;
        }
        return v;
      });
    return {
      id: "clustered-fake",
      model: "fake/clustered",
      dimension: DIM,
      embedPassages: embed,
      embedQueries: embed,
    };
  };

  const papers: IndexInput[] = [
    inputOf("P-mesh", [
      "Adaptive mesh refinement concentrates elements where the estimated error of the solution is largest.",
      "We compare uniform meshes with adaptive meshes on an L-shaped domain with a re-entrant corner.",
      "The refinement criterion marks elements by their residual, and meshes are coarsened elsewhere.",
    ]),
    inputOf("P-turbulence", [
      "Turbulent flows transfer energy through a cascade of eddies from the largest to the smallest scales.",
      "Our simulations of channel flow resolve the dissipation range of the turbulent cascade.",
      "Subgrid models for turbulence are calibrated against direct numerical simulation data.",
    ]),
    inputOf("P-graph", [
      "Message passing lets every node of a graph aggregate the features of its neighbours.",
      "We train graph networks on molecular graphs with up to one thousand nodes.",
      "Deeper message passing over graphs suffers from oversmoothing of the node representations.",
    ]),
    inputOf("P-protein", [
      "Protein folding predicts the three dimensional structure from the sequence of amino acids.",
      "Contacts between residues are learned from evolutionary couplings of related proteins.",
      "We evaluate the folding accuracy of predicted proteins on a held-out set of structures.",
    ]),
    inputOf("P-battery", [
      "A solid electrolyte allows a lithium battery to operate with a metallic anode.",
      "The cathode degrades during cycling, and the electrolyte interface grows resistive.",
      "We measure the conductivity of lithium electrolytes between room temperature and sixty degrees.",
    ]),
    inputOf("P-climate", [
      "Statistical downscaling maps coarse climate model output to local precipitation and temperature.",
      "We bias-correct the precipitation of a regional climate model against station observations.",
      "Extreme temperature events are better represented after downscaling with a quantile mapping.",
    ]),
  ];

  const spanish = "¿Cómo se concentra el refinamiento adaptativo de la malla?";

  it("answers a Spanish query only the vectors can answer, and the lexical fallback misses it", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, papers);
      const embedder = clustered();
      await embedMissing(index, embedder, { batchSize: 4 });

      const lexicalOnly = await retrieveFromIndex(index, { queries: [spanish] });
      assert.equal(
        lexicalOnly.status,
        "no_evidence",
        "no Spanish word occurs in the English papers",
      );

      const withVectors = await retrieveFromIndex(index, {
        queries: [spanish],
        provider: embedder,
      });
      assert.equal(withVectors.status, "ok");
      assert.equal(withVectors.hits[0]?.sourceId, "P-mesh");
      assert.deepEqual(withVectors.hits[0]?.signals, ["vector"]);
      assert.deepEqual(
        [...new Set(withVectors.hits.slice(0, 3).map((h) => h.sourceId))],
        ["P-mesh"],
        "the three best chunks are the mesh paper's",
      );
      assert.ok(withVectors.hits.every((h) => h.matchedTerms === 0));
      assert.ok(
        withVectors.hits.every((h) => h.weak),
        "no floor for this model: vector-only hits are weak",
      );

      const spanishTurbulence = await retrieveFromIndex(index, {
        queries: ["remolinos en el flujo turbulento"],
        provider: embedder,
      });
      assert.equal(spanishTurbulence.hits[0]?.sourceId, "P-turbulence");
    } finally {
      index.close();
    }
  });

  it("is vector-first with lexical rescue on an English query", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, papers);
      const embedder = clustered();
      await embedMissing(index, embedder);
      const result = await retrieveFromIndex(index, {
        queries: ["How does message passing aggregate node features?"],
        provider: embedder,
        limit: 3,
      });
      assert.equal(result.hits[0]?.sourceId, "P-graph");
      assert.deepEqual(result.hits[0]?.signals, ["lexical", "vector"]);
      assert.ok((result.hits[0]?.vectorScore ?? 0) > 0.5);
      assert.ok(result.hits[0] && !result.hits[0].weak);
    } finally {
      index.close();
    }
  });

  it("a Spanish and an English formulation together answer lexically, without any vectors", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, papers);
      const result = await retrieveFromIndex(index, {
        queries: [spanish, "adaptive mesh refinement error"],
      });
      assert.equal(result.hits[0]?.sourceId, "P-mesh");
    } finally {
      index.close();
    }
  });
});

describe("persisted index: match all in the lexical query", () => {
  const corpus = () => [
    inputOf("S-1", [
      "Adaptive refinement reduces the error near singularities.",
      "Spectral bases converge exponentially for smooth functions.",
    ]),
    inputOf("S-2", ["Refinement of the mesh follows the estimated error."]),
  ];

  it("returns a chunk with only some of the terms for any and not for all", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, corpus());
      const any = await retrieveFromIndex(index, { queries: ["adaptive spectral"] });
      assert.equal(any.hits.length, 2, "each chunk has one of the two terms");
      const all = await retrieveFromIndex(index, { queries: ["adaptive spectral"], match: "all" });
      assert.equal(all.status, "no_evidence");
      assert.deepEqual(all.hits, []);
      const both = await retrieveFromIndex(index, { queries: ["refinement error"], match: "all" });
      assert.deepEqual(both.hits.map((h) => h.sourceId).sort(), ["S-1", "S-2"]);
      assert.ok(both.hits.every((h) => h.matchedTerms === h.queryTerms));
    } finally {
      index.close();
    }
  });

  it("is applied per formulation and merged across formulations", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, corpus());
      const result = await retrieveFromIndex(index, {
        queries: ["adaptive spectral", "estimated mesh"],
        match: "all",
      });
      assert.deepEqual(
        result.hits.map((h) => h.sourceId),
        ["S-2"],
        "only the second formulation has a chunk with all its terms",
      );
    } finally {
      index.close();
    }
  });

  it("leaves the default result unchanged", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, corpus());
      const request = { queries: ["adaptive refinement error"] };
      const plain = await retrieveFromIndex(index, request);
      const any = await retrieveFromIndex(index, { ...request, match: "any" });
      assert.deepEqual(any, plain);
      assert.ok(plain.hits.length >= 2);
    } finally {
      index.close();
    }
  });

  it("drops a vector-only hit that lacks terms", async () => {
    const index = await openRetrievalIndex(freshPath());
    try {
      syncRetrievalIndex(index, corpus());
      const fake = provider("fake/all", 2, () => [1, 0]);
      await embedMissing(index, fake);
      const request = { queries: ["adaptive spectral"], provider: fake };
      const vector = await retrieveFromIndex(index, request);
      assert.ok(vector.hits.some((h) => h.signals.includes("vector")));
      const all = await retrieveFromIndex(index, { ...request, match: "all" });
      assert.deepEqual(all.hits, []);
    } finally {
      index.close();
    }
  });
});

describe("language per source", () => {
  const spanish =
    "Los generadores de mallas adaptativas reducen el error cerca de las singularidades en problemas elípticos.";
  const english =
    "Adaptive mesh generators reduce the error near singularities in elliptic problems with smooth data.";
  it("stores the detected language, counts it and narrows a retrieval to the languages asked", async () => {
    const index = await openRetrievalIndex(freshPath(), { sqliteVec: false });
    syncRetrievalIndex(index, [
      inputOf("S-1", [english]),
      inputOf("S-2", [spanish]),
      inputOf("S-3", [spanish]),
    ]);
    assert.deepEqual(languageCounts(index), [
      { language: "es", sources: 2 },
      { language: "en", sources: 1 },
    ]);
    const both = await retrieveFromIndex(index, {
      queries: ["mallas adaptativas error", "adaptive mesh error"],
    });
    assert.deepEqual([...new Set(both.hits.map((h) => h.sourceId))].sort(), ["S-1", "S-2", "S-3"]);
    const onlyEnglish = await retrieveFromIndex(index, {
      queries: ["adaptive mesh error"],
      languages: ["en"],
    });
    assert.deepEqual([...new Set(onlyEnglish.hits.map((h) => h.sourceId))], ["S-1"]);
    const narrowed = await retrieveFromIndex(index, {
      queries: ["mallas error"],
      languages: ["es"],
      sourceIds: ["S-2", "S-1"],
    });
    assert.deepEqual([...new Set(narrowed.hits.map((h) => h.sourceId))], ["S-2"]);
    index.close();
  });
});

describe("reading a source", () => {
  const on = (page: number): BlockRegion[] => [{ page, x: 0, y: 0, width: 1, height: 1 }] as never;
  const long = "word ".repeat(2_000).trim();
  let index: PersistedRetrievalIndex;
  before(async () => {
    index = await openRetrievalIndex(freshPath(), { sqliteVec: false });
    syncRetrievalIndex(index, [
      inputOf("S-1", [
        { text: "The first page says why the question of the scaling was asked.", regions: on(1) },
        { text: `The exponent was 0.753. ${long}`, regions: on(2) },
        { text: `More of the second page. ${long}`, regions: on(2) },
        { text: "The third page ends it with what is left to be measured.", regions: on(3) },
      ]),
      inputOf("S-2", ["Another paper."]),
    ]);
  });
  after(() => index.close());

  it("gives a page whole and in order, and where each heading is", () => {
    const read = readFromIndex(index, { sourceId: "S-1", page: 3 });
    assert.equal(read.status, "ok");
    assert.deepEqual(
      read.hits.map(({ text }) => text),
      ["The third page ends it with what is left to be measured."],
    );
    assert.equal(read.pageCount, 3);
    assert.deepEqual(read.sections[0], { title: "Body 0", page: 1 });
    assert.equal(read.next, undefined);
  });

  it("goes on from where it stopped until all was read, and leaves nothing out", () => {
    const seen: number[] = [];
    let after: number | undefined;
    for (let turn = 0; turn < 20; turn++) {
      const read = readFromIndex(index, {
        sourceId: "S-1",
        ...(after === undefined ? {} : { after }),
      });
      seen.push(...read.hits.map(({ block }) => block.start));
      after = read.next;
      if (after === undefined) break;
    }
    const all = index.database
      .prepare("SELECT start FROM chunks WHERE source_id = 'S-1' ORDER BY start")
      .all() as { start: number }[];
    assert.deepEqual(
      seen,
      all.map(({ start }) => start),
    );
  });

  it("reads a section by the words of its heading, and says when there is nothing", () => {
    assert.match(
      readFromIndex(index, { sourceId: "S-1", section: "body 0" }).hits[0]?.text ?? "",
      /first page/,
    );
    assert.equal(readFromIndex(index, { sourceId: "S-1", page: 9 }).status, "nothing_there");
    assert.equal(readFromIndex(index, { sourceId: "S-9" }).status, "no_text");
  });
});
