import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  attachFullText,
  createLibrary,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  readLibraryManifest,
  storeAsset,
} from "@kinquiria/library";
import {
  type AvailableProvider,
  catalogAcrossLibraries,
  createLibraryTool,
  embedLibraryIndex,
  LIBRARY_CAPABILITIES,
  listLibrariesTool,
  registerLibraryTool,
  renameLibraryTool,
  retrieveFromLibraryIndexed,
  searchAcrossLibraries,
} from "./index.js";

let dir: string;
const ts = "2026-10-25T00:00:00.000Z";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "federated-library-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
async function seed(id: string, named = true) {
  const root = join(dir, id);
  if (named) createLibrary({ root, id, name: id, ts });
  const imported = ingestBibtex(
    "@article{a, title={Adaptive meshes}, doi={10.1000/same}}\n@article{b, title={No text}, doi={10.1000/other}}",
  );
  const out = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: imported.adapterVersion,
    payloadHash: imported.payloadHash,
    entries: imported.entries,
    state: loadLibraryState(root),
    actor: { id: "test" },
    ts,
  });
  assert.equal(out.accepted, true);
  // Several sections, so "adaptive" is rare among the chunks and BM25 gives it weight.
  const filler = [
    "Spectral bases converge exponentially",
    "Tidal turbines extract energy",
    "Wavelets compress signals",
    "Krylov solvers iterate",
  ];
  const bytes = Buffer.from(
    `<article><body><sec><title>Intro</title><p>Adaptive meshes reduce error ${"near sharp corners of the domain ".repeat(20)}.</p></sec>${filler.map((t, k) => `<sec><title>Part ${k}</title><p>${t} ${"in long practical settings ".repeat(40)}.</p></sec>`).join("")}</body></article>`,
  );
  const stored = storeAsset(root, bytes);
  assert.equal(
    (
      await attachFullText({
        root,
        sourceId: "S-0001",
        versionKind: "publication",
        acquired: {
          byteHash: stored.byteHash,
          bytes: stored.bytes,
          mediaType: ASSET_MEDIA_TYPE.jats,
          retrievedAt: ts,
        },
        actor: { id: "test" },
        ts,
      })
    ).accepted,
    true,
  );
  return { id, root, status: "ok" as const };
}

test("cross-library search tags hits, preserves tie precedence and reports missing and degraded", async () => {
  const libraries = [
    await seed("shared"),
    { id: "missing", root: join(dir, "missing"), status: "missing" as const },
    await seed("private"),
  ];
  const result = await searchAcrossLibraries({
    workspace: dir,
    libraries,
    query: "adaptive",
    limit: 2,
  });
  assert.equal(result.status, "ok");
  assert.deepEqual(
    result.hits.map((x) => [x.libraryId, x.qualifiedRef]),
    [
      ["shared", "shared:S-0001"],
      ["private", "private:S-0001"],
    ],
  );
  assert.deepEqual(
    result.libraries.map((x) => [x.id, x.status]),
    [
      ["shared", "degraded"],
      ["missing", "missing"],
      ["private", "degraded"],
    ],
  );
  // The note names where the embedding model was looked for, so only its start is fixed.
  assert.deepEqual(
    // Whether the embedding model is installed depends on the machine, so the lexical-only note is not part of this test.
    result.libraries[0]?.degraded
      .filter((x) => !x.reason.startsWith("lexical only"))
      .map((x) => ({
        ...x,
        reason: x.reason.startsWith("no vector index") ? "no vector index" : x.reason,
      })),
    [
      { reason: "no extracted text", sourceIds: ["S-0002"] },
      { reason: "no vector index", sourceIds: [] },
    ],
  );
  const reversed = await searchAcrossLibraries({
    workspace: dir,
    libraries: [...libraries].reverse(),
    query: "adaptive",
    limit: 1,
  });
  assert.equal(reversed.hits[0]?.libraryId, "private");
  assert.equal(
    (
      await searchAcrossLibraries({
        workspace: dir,
        libraries,
        query: "adaptive quantum",
        match: "all",
      })
    ).status,
    "no_evidence",
  );
});

test("cross-library search uses each library's persisted index, accepts queries and reports the new fields", async () => {
  const libraries = [await seed("shared"), await seed("private")];
  const result = await searchAcrossLibraries({
    workspace: dir,
    libraries,
    query: "mallas adaptativas",
    queries: ["adaptive meshes"],
  });
  assert.equal(result.status, "ok");
  assert.deepEqual(result.hits.map((x) => x.qualifiedRef).sort(), [
    "private:S-0001",
    "shared:S-0001",
  ]);
  for (const hit of result.hits) {
    assert.ok(hit.signals.includes("lexical"));
    assert.equal(typeof hit.weak, "boolean");
  }
  for (const report of result.libraries) assert.equal(report.vectorEngine, "none");
  assert.ok(
    readdirSync(layoutPath(dir, "retrieval")).filter((f) => f.endsWith(".sqlite")).length >= 2,
  );
});

test("a library that has no vectors yet is not left behind one that has them", async () => {
  const libraries = [await seed("ready"), await seed("new")];
  // Every text is near every other: the scores by meaning are high whatever is asked.
  const provider: AvailableProvider = {
    id: "fake",
    model: "fake/near",
    dimension: 4,
    embedPassages: async (texts) => texts.map(() => Float32Array.of(1, 0, 0, 0)),
    embedQueries: async (texts) => texts.map(() => Float32Array.of(1, 0.1, 0, 0)),
    availability: async () => ({ available: true }),
  };
  const options = { provider, sqliteVec: false };
  await embedLibraryIndex(
    { workspace: dir, libraryRoot: libraries[0]?.root as string },
    provider,
    options,
  );
  const { hits, libraries: reports } = await searchAcrossLibraries(
    { workspace: dir, libraries, query: "adaptive", limit: 3 },
    options,
  );
  assert.deepEqual(
    reports.map(({ vectorEngine }) => vectorEngine),
    ["blob-scan", "none"],
  );
  assert.deepEqual(
    hits.slice(0, 2).map(({ libraryId }) => libraryId),
    ["ready", "new"],
  );
  assert.match(hits[1]?.text ?? "", /Adaptive meshes/);
});

test("the agent gets once what two libraries hold, with its reference in the other", async () => {
  const libraries = [await seed("shared"), await seed("private")];
  const { hits } = await searchAcrossLibraries({
    workspace: dir,
    libraries,
    query: "adaptive",
    once: true,
  });
  assert.deepEqual(
    hits.map(({ qualifiedRef, also }) => [qualifiedRef, also]),
    [["shared:S-0001", ["private:S-0001"]]],
  );
});

test("catalog equivalence is view-only: duplicate DOIs remain independent records with provenance", async () => {
  const libraries = [await seed("shared"), await seed("private")];
  const before = libraries.map((x) => JSON.stringify(loadCatalogState(x.root).state));
  const view = catalogAcrossLibraries({ workspace: dir, libraries });
  assert.equal(view.sources.length, 4);
  assert.deepEqual(view.equivalent[0], {
    doi: "10.1000/same",
    members: [
      { libraryId: "shared", sourceId: "S-0001" },
      { libraryId: "private", sourceId: "S-0001" },
    ],
  });
  assert.equal(view.sources[0]?.qualifiedRef, "shared:S-0001");
  assert.ok(view.sources[0]?.provenance?.importIds.includes("I-0001"));
  assert.deepEqual(
    libraries.map((x) => JSON.stringify(loadCatalogState(x.root).state)),
    before,
  );
});

test("existing unnamed single-library retrieval works without a manifest", async () => {
  const legacy = await seed("legacy", false);
  assert.equal(readLibraryManifest(legacy.root), undefined);
  const result = await retrieveFromLibraryIndexed({
    workspace: dir,
    libraryRoot: legacy.root,
    query: "adaptive",
  });
  assert.equal(result.hits[0]?.sourceId, "S-0001");
  assert.equal(result.status, "ok");
});

test("named library tools are registered inactive with correct read/write hints and manifests", async () => {
  const extension = await import(new URL("../extensions/library.js", import.meta.url).href);
  const tools = new Map<
    string,
    {
      name: string;
      defaultActive: boolean;
      annotations: { readOnlyHint: boolean };
      parameters: { required: string[] };
      execute: (...args: unknown[]) => Promise<{ details: unknown }>;
    }
  >();
  extension.default({
    registerTool: (tool: never) => {
      tools.set((tool as { name: string }).name, tool);
    },
  });
  for (const [name, readOnly] of [
    ["list_libraries", true],
    ["search_across", true],
    ["create", false],
    ["register", false],
    ["rename", false],
  ] as const) {
    const tool = tools.get(`library_${name}`);
    assert.ok(tool, name);
    assert.equal(tool.defaultActive, false);
    assert.equal(tool.annotations.readOnlyHint, readOnly);
    // The session's project directory is the default workspace (ADR-0025).
    assert.ok(!tool.parameters.required.includes("workspace"));
    assert.ok(LIBRARY_CAPABILITIES.some((x) => x.tool === `library_${name}`));
  }
  const tool = tools.get("library_create");
  assert.ok(tool);
  const created = await tool.execute("test", {
    workspace: dir,
    libraryRoot: "created",
    id: "created",
    name: "Created",
  });
  assert.equal((created.details as { actor: string }).actor, "agent:harness");
});

test("management tools are workspace confined, attributed, and rename requires a person", async () => {
  const request = { workspace: dir, libraryRoot: "private", id: "private", name: "Private" };
  assert.equal(createLibraryTool(request, { now: () => new Date(ts) }).actor, "agent:harness");
  assert.equal(
    registerLibraryTool({ workspace: dir, libraryRoot: "private", registry: "registry.json" })
      .actor,
    "agent:harness",
  );
  const before = readFileSync(join(dir, "private", "library.json"), "utf8");
  const rename = { workspace: dir, libraryRoot: "private", name: "New name" };
  await assert.rejects(
    renameLibraryTool(rename, { ui: { hasUI: false, confirm: async () => true } }),
    /person/,
  );
  assert.equal(
    (await renameLibraryTool(rename, { ui: { hasUI: true, confirm: async () => false } })).status,
    "declined",
  );
  assert.equal(readFileSync(join(dir, "private", "library.json"), "utf8"), before);
  assert.equal(
    (await renameLibraryTool(rename, { ui: { hasUI: true, confirm: async () => true } })).actor,
    "agent:harness",
  );
  assert.equal(
    listLibrariesTool({ workspace: dir, registry: "registry.json" })[0]?.name,
    "New name",
  );
  assert.throws(
    () => createLibraryTool({ ...request, libraryRoot: "../escape" }, {}),
    /inside caller workspace/,
  );
  assert.throws(
    () =>
      registerLibraryTool({
        workspace: dir,
        libraryRoot: "private",
        registry: "../escape.json",
      }),
    /inside caller workspace/,
  );
  mkdirSync(join(dir, "links"));
  symlinkSync(join(dir, "private"), join(dir, "links", "alias"));
  assert.throws(() => createLibraryTool({ ...request, libraryRoot: "links/alias" }, {}), /symlink/);
});
