import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { createLibrary, registerLibrary } from "@kinquiria/library";
import capabilities from "./capabilities.js";
import library, { thatFit } from "./library.js";

function host() {
  const tools = new Map();
  let active = new Set();
  const pi = {
    registerTool(tool) { tools.set(tool.name, tool); if (tool.defaultActive !== false) active.add(tool.name); },
    getAllTools: () => [...tools.values()].map(({ name, description, parameters }) => ({ name, description, parameters })),
    getActiveTools: () => [...active],
    setActiveTools(names) { active = new Set(names.filter((n) => tools.has(n))); },
  };
  return { pi, tools };
}

test("library tools are sequential and start inactive; only the additive library writes are not read-only, and only writes must name their library", () => {
  const { pi, tools } = host();
  library(pi);
  assert.deepEqual([...tools.keys()], ["library_list_libraries", "library_search_across", "library_create", "library_register", "library_rename", "library_import_folder", "library_reference_tree", "library_keyword_groups", "library_author_proposals", "library_keyword_candidates", "library_bibliometrics", "library_network", "library_network_export", "library_retrieve", "library_read", "library_candidates", "library_sources"]);
  const writes = ["library_create", "library_register", "library_rename", "library_import_folder"];
  const registryOnly = ["library_list_libraries", "library_search_across"];
  for (const tool of tools.values()) {
    // library_sources answers the most common question and library_retrieve, with library_read, is the first
    // tier of grounded answers (ADR-0026), so they are active from the start (ADR-0027).
    assert.equal(tool.defaultActive, ["library_sources", "library_retrieve", "library_read"].includes(tool.name), tool.name);
    assert.equal(tool.executionMode, "sequential");
    assert.equal(tool.annotations?.readOnlyHint, !writes.includes(tool.name), tool.name);
    // The session knows the project, the registry and, for reading, the library (ADR-0025).
    for (const key of ["workspace", "registry", "projectDir"]) assert.ok(!tool.parameters.required.includes(key), `${tool.name} requires ${key}`);
    if (!registryOnly.includes(tool.name))
      assert.equal(tool.parameters.required.includes("libraryRoot"), writes.includes(tool.name), `${tool.name} libraryRoot`);
  }
  assert.deepEqual(pi.getActiveTools().sort(), ["library_read", "library_retrieve", "library_sources"]);
});

test("library_retrieve takes other formulations and briefs the agent to translate and to read weak, no_evidence and degraded as the contract says", () => {
  const { pi, tools } = host();
  library(pi);
  const tool = tools.get("library_retrieve");
  const { queries, query } = tool.parameters.properties;
  assert.equal(queries.type, "array");
  assert.equal(queries.items.type, "string");
  assert.deepEqual(tool.parameters.required, ["query"], "queries is optional");
  assert.match(query.description, /as asked/);
  assert.match(queries.description, /translation into each language the library holds/);
  assert.equal(tool.parameters.properties.languages.type, "array");
  assert.match(tool.description, /as asked in `query`.*languages the library holds in `queries`/s);
  assert.match(tool.description, /Never drop the question as asked/);
  assert.match(tool.description, /weak: true is a lead to check.*not support/s);
  assert.match(tool.description, /no_evidence.*do not invent an answer.*follow `next`/s);
  assert.match(tool.description, /degraded lists/);
  assert.match(tool.description, /abstract-only/);
  assert.doesNotMatch(tool.description, /rebuilds a lexical index on each call/i);
});

test("a search gives the passages that the model can read whole, and says how many it left out", () => {
  const all = Array.from({ length: 40 }, (_, i) => ({ sourceId: `S-${i}`, text: "x".repeat(1800), weak: false }));
  const { hits, omitted } = thatFit({ hits: all });
  assert.ok(hits.length > 15 && JSON.stringify(hits).length <= 41_000);
  assert.equal(hits[0].sourceId, "S-0");
  assert.match(omitted, new RegExp(`^${40 - hits.length} passages`));
  assert.equal(thatFit({ hits: hits.slice(0, 3) }).omitted, undefined);
});

test("a search that finds nothing says what to do before anything is inferred, in order", async () => {
  const { pi, tools } = host();
  library(pi);
  const workspace = mkdtempSync(join(tmpdir(), "library-gap-"));
  try {
    mkdirSync(join(workspace, "lib", "library"), { recursive: true });
    const { details } = await tools.get("library_retrieve").execute("call", { workspace, libraryRoot: "lib", query: "moisture" });
    assert.equal(details.status, "no_evidence");
    assert.match(details.next, /general knowledge.*just answer.*do not infer.*which part.*`cited`.*discover_run.*discover_propose.*adds the ones they want.*inference/s);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

for (const [capability, name, option, maximum] of [
  ["lit.keyword_candidates", "library_keyword_candidates", "maxCandidates", 100],
  ["lit.bibliometrics", "library_bibliometrics", "top", 50],
]) test(`${name} is searchable and describing it activates only it`, async () => {
  const { pi, tools } = host();
  library(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("call", { namespace: "lit" });
  assert.ok(found.details.capabilities.some((c) => c.capability === capability));
  const tool = tools.get(name);
  assert.equal(tool.parameters.properties[option].minimum, 1);
  assert.equal(tool.parameters.properties[option].maximum, maximum);
  assert.match(tool.description, name === "library_keyword_candidates" ? /abstracts.*not stored/i : /counts.*denominators/i);
  await tools.get("capability_describe").execute("call", { capability });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "library_read", "library_retrieve", "library_sources", name].sort());
});

for (const name of ["network", "network_export"]) test(`${name} is lazy and discoverable with counting and thresholds`, async () => {
  const { pi, tools } = host();
  library(pi);
  capabilities(pi);
  const tool = tools.get(`library_${name}`);
  assert.ok(tool);
  assert.deepEqual(tool.parameters.properties.counting.enum, ["full", "fractional"]);
  assert.equal(tool.parameters.properties.minOccurrences.minimum, 0);
  await tools.get("capability_describe").execute("call", { capability: `lit.${name}` });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "library_read", "library_retrieve", "library_sources", `library_${name}`].sort());
});

test("they are listed under lit and activate only when described", async () => {
  const { pi, tools } = host();
  library(pi);
  capabilities(pi);
  const found = await tools.get("capability_search").execute("call", { namespace: "lit" });
  const ids = found.details.capabilities.map((c) => c.capability);
  for (const expected of ["lit.authors", "lit.expand", "lit.keywords", "lit.keyword_candidates", "lit.bibliometrics"]) assert.ok(ids.includes(expected), expected);
  await tools.get("capability_describe").execute("call", { capability: "lit.expand" });
  assert.deepEqual(pi.getActiveTools().sort(), ["capability_call", "capability_describe", "capability_search", "library_read", "library_reference_tree", "library_retrieve", "library_sources"]);
});

test("with the registry outside the project, the agent lists and reads the library without naming any path", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lib-session-"));
  const project = join(dir, "project");
  const registry = join(dir, "user-data", "libraries.json");
  const saved = { registry: process.env.KINQUIRIA_LIBRARY_REGISTRY, roots: process.env.KINQUIRIA_LIBRARY_ROOTS };
  try {
    const thesis = join(dir, "user-data", "libraries", "thesis");
    createLibrary({ root: thesis, id: "thesis", name: "Thesis", ts: "2026-10-26T00:00:00Z" });
    registerLibrary({ registry, root: thesis });
    process.env.KINQUIRIA_LIBRARY_REGISTRY = registry;
    process.env.KINQUIRIA_LIBRARY_ROOTS = join(dir, "user-data", "libraries");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(project);
    const { pi, tools } = host();
    library(pi);
    const ctx = { cwd: project };
    const listed = await tools.get("library_list_libraries").execute("c", {}, undefined, undefined, ctx);
    assert.deepEqual(listed.details.map((l) => [l.id, l.status]), [["thesis", "ok"]]);
    const read = await tools.get("library_retrieve").execute("c", { query: "fatigue" }, undefined, undefined, ctx);
    assert.ok(read.details, "retrieve ran against the only library");
    assert.equal(existsSync(layoutPath(project, "projectFile")), false, "reading must not freeze an unspecified selection");
    const other = join(dir, "user-data", "libraries", "lab");
    createLibrary({ root: other, id: "lab", name: "Lab", ts: "2026-10-26T00:00:00Z" });
    registerLibrary({ registry, root: other });
    await assert.rejects(
      tools.get("library_retrieve").execute("c", { query: "fatigue" }, undefined, undefined, ctx),
      /several libraries; pass libraryRoot, or use library_search_across\. Libraries: thesis \(Thesis\) at .*; lab \(Lab\)/,
    );
    assert.equal(existsSync(layoutPath(project, "projectFile")), false, "a rejected read must not persist a selection");
    delete process.env.KINQUIRIA_LIBRARY_REGISTRY;
    await assert.rejects(
      tools.get("library_list_libraries").execute("c", {}, undefined, undefined, ctx),
      /no library registry: this session was not started by the workbench/,
    );
  } finally {
    for (const [key, value] of [["KINQUIRIA_LIBRARY_REGISTRY", saved.registry], ["KINQUIRIA_LIBRARY_ROOTS", saved.roots]])
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("library_sources answers plain questions over every library on the path, without any path from the agent", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lib-sources-"));
  const project = join(dir, "project");
  const registry = join(dir, "user-data", "libraries.json");
  const saved = { registry: process.env.KINQUIRIA_LIBRARY_REGISTRY, roots: process.env.KINQUIRIA_LIBRARY_ROOTS };
  try {
    const { mkdirSync } = await import("node:fs");
    const { admitImport, ingestBibtex } = await import("@kinquiria/library");
    mkdirSync(project);
    const make = async (id, bib) => {
      const root = join(dir, "user-data", "libraries", id);
      createLibrary({ root, id, name: id, ts: "2026-10-26T00:00:00Z" });
      const ingested = ingestBibtex(bib);
      await admitImport({ root, importId: "I-0001", format: "bibtex", adapterVersion: ingested.adapterVersion, payloadHash: ingested.payloadHash, entries: ingested.entries, state: { sources: [] }, actor: { id: "agent-1" }, ts: "2026-10-26T00:00:00.000Z" });
      registerLibrary({ registry, root });
    };
    await make("thesis", "@article{a, title={Wake steering}, author={G\\'omez, Ana}, year={2024}, doi={10.1000/a}}\n@article{b, title={Floating}, author={Wei, Li}, year={2023}, doi={10.1000/b}}\n");
    await make("lab", "@article{c, title={Blade fatigue}, author={Wei, Li}, year={2024}, doi={10.1000/c}}\n");
    process.env.KINQUIRIA_LIBRARY_REGISTRY = registry;
    process.env.KINQUIRIA_LIBRARY_ROOTS = join(dir, "user-data", "libraries");
    const { pi, tools } = host();
    library(pi);
    const ctx = { cwd: project };
    const run = (params) => tools.get("library_sources").execute("c", params, undefined, undefined, ctx).then((r) => r.details);
    const all = await run({});
    assert.equal(all.total, 3);
    assert.deepEqual(all.libraries.sort(), ["lab", "thesis"]);
    assert.deepEqual((await run({ groupBy: "year" })).groups, [{ value: 2024, count: 2 }, { value: 2023, count: 1 }]);
    assert.equal((await run({ where: { hasPdf: true }, limit: 1 })).total, 0);
    const byWei = await run({ where: { authors: { $contains: "wei" } }, sort: [{ field: "year", order: "desc" }], fields: ["qualifiedRef", "title"] });
    assert.deepEqual(byWei.rows.map((r) => r.title), ["Blade fatigue", "Floating"]);
    await assert.rejects(run({ where: { colour: "red" } }), /unknown field colour.*Fields: qualifiedRef/);
  } finally {
    for (const [key, value] of [["KINQUIRIA_LIBRARY_REGISTRY", saved.registry], ["KINQUIRIA_LIBRARY_ROOTS", saved.roots]])
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    rmSync(dir, { recursive: true, force: true });
  }
});
