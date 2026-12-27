import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { validateLocator } from "@kinquiria/core";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  attachFullText,
  ingestBibtex,
  LibraryCatalog,
  loadCatalogState,
  loadLibraryState,
  readAsset,
  recordRetractionDecision,
  sourceViews,
  storeAsset,
} from "@kinquiria/library";
import {
  embedLibraryIndex,
  fullTextsFromLibrary,
  libraryIndexStatus,
  libraryLanguages,
  readFromLibrary,
  rebuildLibraryIndex,
  retrievalIndexPath,
  retrieveFromLibraryIndexed,
} from "./index.js";
import { type AvailableProvider, resolveEmbeddingsDirectory } from "./retrieval-service.js";

const TS = "2026-10-24T12:00:00.000Z";
const jats = (title: string, body: string) =>
  Buffer.from(
    `<?xml version="1.0"?><article><front><article-meta><title-group><article-title>${title}</article-title></title-group></article-meta></front><body><sec><title>Intro</title><p>${body}</p></sec></body></article>`,
  );

let library: string;
beforeEach(async () => {
  library = mkdtempSync(join(tmpdir(), "retrieval-service-"));
  const ingested = ingestBibtex(
    "@article{a,\n title = {Meshes},\n doi = {10.1000/a},\n author = {Lovelace, A.},\n year = 2015\n}\n@article{b,\n title = {Spectral methods},\n doi = {10.1000/b},\n author = {Trefethen, L.},\n year = 2016\n}\n@article{c,\n title = {No full text},\n doi = {10.1000/c},\n author = {Noether, E.},\n year = 2017\n}\n@article{d,\n title = {Only an abstract},\n doi = {10.1000/d},\n author = {Gauss, C.},\n year = 2018,\n abstract = {Tidal turbines extract kinetic energy from currents in narrow channels.}\n}\n",
  );
  const out = await admitImport({
    root: library,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(library),
    actor: { id: "a" },
    ts: TS,
  });
  assert.equal(out.accepted, true);
  for (const [sourceId, bytes] of [
    ["S-0001", jats("Meshes", "Adaptive refinement reduces error near singularities.")],
    ["S-0002", jats("Spectral", "Global basis functions converge exponentially.")],
  ] as const) {
    const stored = storeAsset(library, bytes);
    const done = await attachFullText({
      root: library,
      sourceId,
      versionKind: "publication",
      acquired: {
        byteHash: stored.byteHash,
        mediaType: ASSET_MEDIA_TYPE.jats,
        bytes: stored.bytes,
        retrievedAt: TS,
      },
      actor: { id: "a" },
      ts: TS,
    });
    assert.equal(done.accepted, true, JSON.stringify(done.problems));
  }
});
afterEach(() => rmSync(library, { recursive: true, force: true }));

const ask = (query: string, extra: Record<string, unknown> = {}) =>
  retrieveFromLibraryIndexed({ workspace: library, libraryRoot: ".", query, ...extra } as never, {
    provider: null,
    sqliteVec: false,
  });

/** A deterministic bag-of-words embedder: texts that share words have a high cosine. */
const DIM = 64;
const embed = (text: string): Float32Array => {
  const v = new Float32Array(DIM);
  for (const word of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    let h = 0;
    for (const ch of word) h = (h * 31 + ch.charCodeAt(0)) % DIM;
    v[h] = (v[h] ?? 0) + 1;
  }
  return v;
};
const fakeProvider = (available = true): AvailableProvider => ({
  id: "fake",
  model: "fake/bag-of-words",
  dimension: DIM,
  embedPassages: async (texts) => texts.map(embed),
  embedQueries: async (texts) => texts.map(embed),
  availability: async () =>
    available ? { available: true } : { available: false, reason: "no model here" },
});

describe("retrieveFromLibraryIndexed", () => {
  it("answers like the lexical tool: hits with a valid locator into the stored text asset, no_evidence, listed sources without text", async () => {
    const result = await ask("adaptive refinement");
    assert.equal(result.status, "ok");
    const hit = result.hits[0];
    assert.equal(hit?.sourceId, "S-0001");
    assert.deepEqual(validateLocator(hit?.locator), []);
    assert.deepEqual(hit?.signals, ["lexical"]);
    const textAsset = loadCatalogState(library).state.assets.find(
      (a) => a.mediaType === ASSET_MEDIA_TYPE.text && a.byteHash === hit?.textAssetId,
    );
    assert.ok(textAsset);
    assert.ok(hit);
    const [start, end] = (hit.locator.selectors[0] as { value: string }).value
      .replace("char=", "")
      .split(",")
      .map(Number);
    assert.equal(
      readAsset(library, textAsset.byteHash).toString("utf8").slice(start, end),
      hit?.text,
    );

    const none = await ask("quantum chromodynamics");
    assert.equal(none.status, "no_evidence");
    assert.deepEqual(none.degraded, [
      { reason: "no extracted text", sourceIds: ["S-0003"] },
      { reason: "no vector index", sourceIds: [] },
    ]);
  });

  it("keeps its file in the workspace's derived-data area, named by library id and root hash, never in the library", async () => {
    await ask("mesh");
    const path = retrievalIndexPath(library, ".");
    assert.match(path, /\.kinquiria[\\/]retrieval[\\/]library-[0-9a-f]{12}\.sqlite$/);
    assert.ok(existsSync(path));
    assert.ok(!path.includes(`${library}/library/`));
  });

  it("makes a source with only an abstract searchable and says so", async () => {
    const result = await ask("tidal turbines currents");
    assert.equal(result.status, "ok");
    assert.equal(result.hits[0]?.sourceId, "S-0004");
    assert.equal(result.hits[0]?.degraded, "abstract-only");
    assert.deepEqual(
      result.degraded.find((note) => note.reason === "abstract only"),
      { reason: "abstract only", sourceIds: ["S-0004"] },
    );
    assert.deepEqual(
      result.degraded.find((note) => note.reason === "no extracted text")?.sourceIds,
      ["S-0003"],
    );
  });

  it("says of each passage of a retracted source that it was retracted, found or read", async () => {
    const standing = async () => (await ask("adaptive refinement")).hits[0]?.standing;
    assert.equal(await standing(), undefined);
    await recordRetractionDecision(library, {
      sourceId: "S-0001",
      decision: "accepted",
      reason: "The journal withdrew it.",
      reportedBy: [],
      actor: { id: "a" },
      ts: TS,
    });
    assert.match((await standing()) ?? "", /was retracted/);
    const views = sourceViews(LibraryCatalog.open(library), "l");
    assert.equal(views.find((view) => view.sourceId === "S-0001")?.retracted, true);
    assert.equal((await ask("basis functions")).hits[0]?.standing, undefined);
    const read = await readFromLibrary({
      workspace: library,
      libraryRoot: ".",
      sourceId: "S-0001",
    });
    assert.match(read.hits[0]?.standing ?? "", /was retracted/);
  });

  it("merges the formulations: the question as asked finds nothing, its translation does", async () => {
    assert.equal((await ask("refinamiento adaptativo de la malla")).status, "no_evidence");
    const both = await ask("refinamiento adaptativo de la malla", {
      queries: ["adaptive refinement of the mesh", "   "],
    });
    assert.equal(both.status, "ok");
    assert.equal(both.hits[0]?.sourceId, "S-0001");
  });

  it("restricts to chosen sources and honours match all", async () => {
    assert.equal((await ask("basis functions", { sourceIds: ["S-0001"] })).status, "no_evidence");
    assert.equal(
      (await ask("basis functions", { sourceIds: ["S-0002"] })).hits[0]?.sourceId,
      "S-0002",
    );
    const all = await ask("exponentially adaptive", { match: "all" });
    assert.equal(all.status, "no_evidence");
    assert.equal((await ask("global exponentially", { match: "all" })).hits[0]?.sourceId, "S-0002");
  });

  it("does not touch the index of unchanged sources and picks up a source added later", async () => {
    await ask("mesh");
    const path = retrievalIndexPath(library, ".");
    const rows = () => {
      const db = new DatabaseSync(path);
      try {
        return db.prepare("SELECT id, source_id FROM chunks ORDER BY id").all();
      } finally {
        db.close();
      }
    };
    const before = rows();
    await ask("mesh");
    assert.deepEqual(rows(), before);
    const stored = storeAsset(library, jats("Late", "Zebra crossings reduce pedestrian injuries."));
    const done = await attachFullText({
      root: library,
      sourceId: "S-0003",
      versionKind: "publication",
      acquired: {
        byteHash: stored.byteHash,
        mediaType: ASSET_MEDIA_TYPE.jats,
        bytes: stored.bytes,
        retrievedAt: TS,
      },
      actor: { id: "a" },
      ts: TS,
    });
    assert.equal(done.accepted, true, JSON.stringify(done.problems));
    await new Promise((resolve) => setTimeout(resolve, 300)); // the watcher's event
    assert.equal((await ask("zebra crossings")).hits[0]?.sourceId, "S-0003");
    assert.deepEqual(
      rows().filter((row) => (row as { source_id: string }).source_id !== "S-0003"),
      before,
    );
  });

  it("survives many calls at once without corrupting the file", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        ask(i % 2 === 0 ? "adaptive refinement" : "basis functions"),
      ),
    );
    assert.ok(results.every((r) => r.status === "ok"));
    const db = new DatabaseSync(retrievalIndexPath(library, "."));
    try {
      assert.deepEqual(
        db
          .prepare("PRAGMA integrity_check")
          .all()
          .map((row) => ({ ...row })),
        [{ integrity_check: "ok" }],
      );
    } finally {
      db.close();
    }
  });

  it("uses vectors when the provider is available and the chunks are embedded, and degrades without failing otherwise", async () => {
    const provider = fakeProvider();
    const before = await retrieveFromLibraryIndexed(
      { workspace: library, libraryRoot: ".", query: "mesh refinement" },
      { provider, sqliteVec: false },
    );
    assert.equal(before.vectorEngine, "none");
    assert.ok(before.degraded.some((n) => n.reason === "no vector index"));
    const report = await embedLibraryIndex({ workspace: library, libraryRoot: "." }, provider, {
      sqliteVec: false,
    });
    assert.ok(report.embedded > 0);
    assert.equal(report.remaining, 0);
    const after = await retrieveFromLibraryIndexed(
      { workspace: library, libraryRoot: ".", query: "mesh refinement" },
      { provider, sqliteVec: false },
    );
    assert.equal(after.vectorEngine, "blob-scan");
    assert.equal(after.vectorModel, "fake/bag-of-words");
    assert.ok(after.hits[0]?.signals.includes("vector"));

    const down = await retrieveFromLibraryIndexed(
      { workspace: library, libraryRoot: ".", query: "adaptive refinement" },
      { provider: fakeProvider(false), sqliteVec: false },
    );
    assert.equal(down.status, "ok");
    assert.equal(down.vectorEngine, "none");
    assert.ok(down.degraded.some((n) => n.reason === "embedding unavailable: no model here"));
  });

  it("is read-only on the library, refuses a library outside the workspace and an empty query", async () => {
    const before = JSON.stringify(loadCatalogState(library).state);
    await ask("mesh");
    assert.equal(JSON.stringify(loadCatalogState(library).state), before);
    await assert.rejects(
      retrieveFromLibraryIndexed(
        { workspace: library, libraryRoot: "..", query: "x" },
        { provider: null },
      ),
      /inside caller workspace/,
    );
    await assert.rejects(ask("   "), /query is required/);
  });
});

describe("fullTextsFromLibrary", () => {
  it("gives each full text whole, in order, with its headings and language, and no source that has only an abstract", async () => {
    const texts = await fullTextsFromLibrary(
      { workspace: library, libraryRoot: "." },
      { provider: null, sqliteVec: false },
    );
    assert.deepEqual(
      texts.map((one) => one.sourceId),
      ["S-0001", "S-0002"],
    );
    const [first] = texts;
    assert.equal(first?.language, "en");
    assert.deepEqual(
      first?.parts.map(({ section, kind, text }) => ({ section, kind, text })),
      [
        {
          section: "Intro",
          kind: "paragraph",
          // The first part under a heading begins with it, as the stored text does.
          text: "Intro\n\nAdaptive refinement reduces error near singularities.",
        },
      ],
    );
    const one = await fullTextsFromLibrary(
      { workspace: library, libraryRoot: ".", sourceIds: ["S-0002", "S-0004"] },
      { provider: null, sqliteVec: false },
    );
    assert.deepEqual(
      one.map((text) => text.sourceId),
      ["S-0002"],
    );
  });
});

describe("where the embedding model is looked for", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "app-home-"));
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  it("prefers KINQUIRIA_EMBEDDINGS_DIR, then <app home>/models/embeddings when it exists", () => {
    const explicit = resolveEmbeddingsDirectory({
      KINQUIRIA_EMBEDDINGS_DIR: "/elsewhere",
      KINQUIRIA_HOME: home,
    });
    assert.equal(explicit.dir, "/elsewhere");

    const missing = resolveEmbeddingsDirectory({ KINQUIRIA_HOME: home });
    assert.equal(missing.dir, undefined);
    assert.deepEqual(missing.looked, [
      "KINQUIRIA_EMBEDDINGS_DIR (unset)",
      `${join(home, "models", "embeddings")} (absent)`,
    ]);
    assert.equal(existsSync(join(home, "models")), false, "nothing is created");

    mkdirSync(join(home, "models", "embeddings"), { recursive: true });
    const found = resolveEmbeddingsDirectory({ KINQUIRIA_HOME: home });
    assert.equal(found.dir, join(home, "models", "embeddings"));
  });

  it("degrades to lexical, naming the directories it looked at, and creates nothing", async () => {
    const saved = {
      dir: process.env.KINQUIRIA_EMBEDDINGS_DIR,
      home: process.env.KINQUIRIA_HOME,
    };
    delete process.env.KINQUIRIA_EMBEDDINGS_DIR;
    process.env.KINQUIRIA_HOME = home;
    try {
      const result = await retrieveFromLibraryIndexed(
        { workspace: library, libraryRoot: ".", query: "adaptive refinement" },
        { sqliteVec: false },
      );
      assert.equal(result.status, "ok");
      assert.equal(result.vectorEngine, "none");
      const note = result.degraded.find((n) => n.reason.startsWith("no vector index"));
      assert.ok(
        note?.reason.includes(join(home, "models", "embeddings")) === true,
        String(note?.reason),
      );
      assert.ok(note?.reason.includes("KINQUIRIA_EMBEDDINGS_DIR"));
      assert.equal(existsSync(join(home, "models")), false);
    } finally {
      if (saved.dir === undefined) delete process.env.KINQUIRIA_EMBEDDINGS_DIR;
      else process.env.KINQUIRIA_EMBEDDINGS_DIR = saved.dir;
      if (saved.home === undefined) delete process.env.KINQUIRIA_HOME;
      else process.env.KINQUIRIA_HOME = saved.home;
    }
  });
});

describe("libraryIndexStatus and rebuildLibraryIndex", () => {
  const request = () => ({ workspace: library, libraryRoot: "." });
  it("reports not_built before any index exists, without creating the file", async () => {
    const status = await libraryIndexStatus(request(), { sqliteVec: false });
    assert.equal(status.state, "not_built");
    assert.equal(status.sources, 4);
    assert.equal(status.notIndexed, 4);
    assert.equal(status.outOfDate, 3);
    assert.equal(existsSync(retrievalIndexPath(library, ".")), false);
  });

  it("lists the languages of the indexed sources, and nothing before an index exists", async () => {
    assert.deepEqual(await libraryLanguages(request(), { sqliteVec: false }), []);
    assert.equal(existsSync(retrievalIndexPath(library, ".")), false);
    await ask("adaptive refinement");
    const held = await libraryLanguages(request(), { sqliteVec: false });
    assert.ok(held.length > 0);
    assert.equal(
      held.reduce((sum, one) => sum + one.sources, 0),
      (await libraryIndexStatus(request(), { sqliteVec: false })).fullText +
        (await libraryIndexStatus(request(), { sqliteVec: false })).abstractOnly,
    );
  });

  it("counts full text, abstract only and not indexed after a retrieval, and is hybrid once vectors exist", async () => {
    await ask("adaptive refinement");
    const lexical = await libraryIndexStatus(request(), { sqliteVec: false });
    assert.equal(lexical.state, "built");
    assert.equal(lexical.fullText, 2);
    assert.equal(lexical.abstractOnly, 1);
    // It has no text at all: a search cannot miss what is not there.
    assert.equal(lexical.notIndexed, 1);
    assert.equal(lexical.outOfDate, 0);
    assert.equal(lexical.backend, "lexical");
    assert.ok(lexical.sizeBytes > 0 && lexical.chunks > 0 && lexical.builtAt !== undefined);
    await embedLibraryIndex(request(), fakeProvider(), { sqliteVec: false });
    assert.equal((await libraryIndexStatus(request(), { sqliteVec: false })).backend, "hybrid");
  });

  it("rebuilds from the catalogue: vectors are dropped, the answers stay", async () => {
    await embedLibraryIndex(request(), fakeProvider(), { sqliteVec: false });
    const rebuilt = await rebuildLibraryIndex(request(), { sqliteVec: false });
    assert.equal(rebuilt.sources, 3);
    const status = await libraryIndexStatus(request(), { sqliteVec: false });
    assert.equal(status.backend, "lexical");
    assert.equal(status.fullText, 2);
    assert.equal((await ask("adaptive refinement")).hits[0]?.sourceId, "S-0001");
  });
});

describe("language of the library", () => {
  beforeEach(async () => {
    const stored = storeAsset(
      library,
      jats(
        "Mallas",
        "El refinamiento adaptativo de la malla reduce el error cerca de las singularidades de la solución numérica, y la convergencia depende del tamaño de los elementos.",
      ),
    );
    const done = await attachFullText({
      root: library,
      sourceId: "S-0003",
      versionKind: "publication",
      acquired: {
        byteHash: stored.byteHash,
        mediaType: ASSET_MEDIA_TYPE.jats,
        bytes: stored.bytes,
        retrievedAt: TS,
      },
      actor: { id: "a" },
      ts: TS,
    });
    assert.equal(done.accepted, true, JSON.stringify(done.problems));
  });

  it("reports the languages the library holds, also when nothing is found", async () => {
    const found = await ask("refinamiento");
    assert.equal(found.status, "ok");
    assert.ok(found.libraryLanguages.some((x) => x.language === "es" && x.sources >= 1));
    const none = await ask("zzzunknownzzz");
    assert.equal(none.status, "no_evidence");
    assert.deepEqual(none.libraryLanguages, found.libraryLanguages);
  });

  it("narrows retrieval to the sources of the given languages", async () => {
    const all = await ask("refinement refinamiento adaptive adaptativo");
    assert.ok(new Set(all.hits.map((h) => h.sourceId)).size >= 2);
    const spanish = await ask("refinement refinamiento adaptive adaptativo", {
      languages: ["es"],
    });
    assert.deepEqual([...new Set(spanish.hits.map((h) => h.sourceId))], ["S-0003"]);
    const english = await ask("refinement refinamiento adaptive adaptativo", {
      languages: ["en"],
    });
    assert.ok(english.hits.length > 0 && english.hits.every((h) => h.sourceId !== "S-0003"));
  });
});
