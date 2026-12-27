import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import * as h from "../dist/index.js";
import { BudgetExceededError } from "@kinquiria/discovery";
import { admitImport, createLibrary, ingestProviderJson, LibraryCatalog, loadLibraryState } from "@kinquiria/library";

const ts = "2026-10-24T12:00:00.000Z";
const now = () => new Date(ts);
function scratch(t) {
  const workspace = mkdtempSync(join(tmpdir(), "discover-flow-"));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  return workspace;
}
const work = (n, refs = [], extra = {}) => ({ id: `https://openalex.org/W${n}`, doi: `https://doi.org/10.1000/w${n}`, title: `Paper ${n}`, display_name: `Paper ${n}`, publication_year: 2020, authorships: [], referenced_works: refs.map(x => `https://openalex.org/W${x}`), primary_location: { source: { display_name: "Journal" } }, abstract_inverted_index: { Some: [0], evidence: [1] }, ...extra });
const page = results => JSON.stringify({ meta: { count: results.length }, results });
const ok = results => ({ status: 200, headers: {}, body: page(results) });
const context = (workspace, http) => ({ env: {}, credentialsPath: join(workspace, "absent-credentials.json"), http, now });
function record(workspace, results) {
  const ingested = ingestProviderJson(page(results), { provider: "openalex" });
  return h.recordRun(workspace, { ts, origin: "agent", queries: [{ query: "mesh", providers: ["openalex"], coverage: [], works: ingested.entries.map(entry => ({ ...entry.fields, venue: entry.fields.container, entry, format: ingested.format, adapterVersion: ingested.adapterVersion, payloadHash: ingested.payloadHash, provider: "openalex" })) }] });
}
async function library(workspace, results = [work(1)]) {
  createLibrary({ root: join(workspace, "lib"), id: "papers", name: "Papers", ts });
  const run = record(workspace, results);
  const result = await h.importWorks({ workspace, libraryRoot: "lib", keys: run.keys, now });
  assert.deepEqual(result.problems, []);
  return run;
}

test("detailed search keeps entries, abstracts, provenance and duplicate hits; legacy search strips only found", async t => {
  const workspace = scratch(t);
  const http = { get: async () => ok([work(2), work(2)]) };
  const req = { query: "mesh", providers: ["openalex"], requestBudget: 1 };
  const detailed = await h.searchProvidersDetailed(req, context(workspace, http));
  assert.equal(detailed.found.length, 2);
  assert.equal(detailed.found[0].work.abstract, "Some evidence");
  assert.equal(detailed.found[0].work.venue, "Journal");
  assert.equal(detailed.found[0].entry.fields.abstract, "Some evidence");
  assert.equal(detailed.found[0].format, "provider-json");
  assert.match(detailed.found[0].payloadHash, /^sha256:/);
  const { found, ...summary } = detailed;
  assert.deepEqual(await h.searchProviders(req, context(workspace, http)), summary);
  assert.equal(JSON.stringify(summary).includes("Some evidence"), false);
  assert.equal("entry" in summary.results[0], false);
});

test("detailed search preserves provider and total caps", async t => {
  const workspace = scratch(t);
  const result = await h.searchProvidersDetailed({ query: "mesh", providers: ["openalex"], requestBudget: 1, limit: 100 }, context(workspace, { get: async () => ok(Array.from({ length: 120 }, (_, i) => work(i + 1))) }));
  assert.equal(result.found.length, 100);
  assert.equal(result.results.length, 100);
  assert.equal(result.omitted, 20);
});

test("imports one stored entry at a time, records attribution and skips an already imported library", async t => {
  const workspace = scratch(t);
  const run = await library(workspace, [work(1), work(2)]);
  let catalog = LibraryCatalog.open(join(workspace, "lib"));
  assert.equal(catalog.state.sources.length, 2);
  assert.deepEqual(catalog.state.imports.map(x => [x.id, x.entries, x.provider, x.inputName]), [["I-0001", 1, "openalex", `discover:${run.id}`], ["I-0002", 1, "openalex", `discover:${run.id}`]]);
  assert.equal(h.readWork(workspace, run.keys[0]).imported.libraryId, "papers");
  assert.deepEqual(await h.importWorks({ workspace, libraryRoot: "lib", keys: run.keys, now }), { imported: [], problems: [], outcomes: run.keys.map((key, i) => ({ key, action: "already_in_library", sourceId: `S-000${i + 1}` })) });
  catalog = LibraryCatalog.open(join(workspace, "lib"));
  assert.equal(catalog.state.imports.length, 2);
});

test("pending imports remain unmarked, missing keys are reported, library and symlink escapes reject", async t => {
  const workspace = scratch(t);
  await library(workspace);
  const run = record(workspace, [work(9, [], { doi: null, id: null })]);
  const result = await h.importWorks({ workspace, libraryRoot: "lib", keys: [...run.keys, "missing"], actor: "app:workbench", now });
  assert.equal(result.imported[0].action, "pending");
  assert.ok(result.imported[0].pendingId);
  assert.equal(h.readWork(workspace, run.keys[0]).imported, undefined);
  assert.match(result.problems.join(" "), /missing/);
  const before = LibraryCatalog.open(join(workspace, "lib")).snapshot();
  await assert.rejects(h.importWorks({ workspace, libraryRoot: "..", keys: run.keys, now }), /inside caller workspace/);
  symlinkSync(join(workspace, "lib"), join(workspace, "link"));
  await assert.rejects(h.importWorks({ workspace, libraryRoot: "link", keys: run.keys, now }), /symlink/);
  assert.equal(LibraryCatalog.open(join(workspace, "lib")).snapshot(), before);
});

test("expansion uses real OpenAlex filter URLs, ranks distinct links, excludes library seeds, stores abstracts", async t => {
  const workspace = scratch(t);
  await library(workspace, [work(1), work(2)]);
  const urls = [];
  const http = { get: async url => {
    if (new URL(url).hostname === "doi.org") return { status: 200, headers: {}, body: '{"responseCode":1}' };
    urls.push(url);
    const u = new URL(url);
    assert.equal(u.origin + u.pathname, "https://api.openalex.org/works");
    assert.equal(u.searchParams.get("per_page"), "50");
    assert.equal(u.searchParams.get("mailto"), "research@example.org");
    assert.ok(u.searchParams.get("select").includes("abstract_inverted_index"));
    const filter = u.searchParams.get("filter");
    if (filter.startsWith("doi:")) return ok([work(1, [3, 4]), work(2, [3])]);
    if (filter.startsWith("cites:")) return ok([work(3, [1, 2]), work(5, [1]), work(1)]);
    if (filter.startsWith("openalex:")) return ok([work(3, [1, 2]), work(4)]);
    throw Error(`unexpected URL ${url}`);
  } };
  const result = await h.expandFromSeeds({ workspace, libraryRoot: "lib", direction: "both", depth: 1, budget: 10, http, env: { KINQUIRIA_MAILTO: "research@example.org" }, now });
  assert.equal(result.stoppedBy, "done");
  assert.equal(result.used, urls.length);
  assert.equal(result.seeds, 2);
  assert.equal(result.candidates.length, 3);
  assert.deepEqual(result.candidates[0], {
    key: "doi:10.1000/w3",
    citedBy: 2,
    cites: 2,
    depth: 1,
    citedByDois: ["10.1000/w1", "10.1000/w2"],
  });
  const stored = h.readWork(workspace, result.candidates[0].key);
  assert.equal(stored.abstract, "Some evidence");
  assert.equal(stored.venue, "Journal");
  assert.deepEqual(stored.reachedBy, [{ expansionId: result.id }]);
  assert.deepEqual(h.readExpansion(workspace, result.id), result);
  assert.equal(LibraryCatalog.open(join(workspace, "lib")).state.sources.length, 2);
});

test("expansion verifies every candidate outside its provider budget and never saves a missing DOI", async t => {
  const workspace = scratch(t);
  await library(workspace);
  let checks = 0;
  const http = { get: async url => {
    const parsed = new URL(url);
    if (parsed.hostname === "doi.org") {
      checks++;
      return url.endsWith("w2") ? { status: 404, headers: {}, body: '{"responseCode":100}' } : { status: 503, headers: {}, body: "" };
    }
    const filter = parsed.searchParams.get("filter");
    return filter.startsWith("doi:") ? ok([work(1, [2, 3, 4])]) : ok([work(2), work(3), work(4, [], { doi: null })]);
  } };
  const result = await h.expandFromSeeds({ workspace, libraryRoot: "lib", direction: "references", depth: 1, budget: 2, http, now });
  assert.equal(result.used, 2);
  assert.equal(result.stoppedBy, "done");
  assert.equal(checks, 2);
  assert.equal(result.candidates.length, 2);
  assert.deepEqual(result.rejected.map(w => [w.doi, w.reason]), [["10.1000/w2", "doi_not_found"]]);
  assert.equal(h.readWork(workspace, "doi:10.1000/w2"), undefined);
  assert.equal(h.readWork(workspace, "doi:10.1000/w3").doiStatus, "unverified");
  assert.deepEqual(h.readExpansion(workspace, result.id), result);
});

test("expansion distinguishes its exhausted budget from injected offline failures and retains completed work", async t => {
  const workspace = scratch(t);
  await library(workspace);
  for (const failure of [undefined, Error("offline fixture"), new BudgetExceededError(0)]) {
    let calls = 0;
    const http = { get: async () => { calls++; if (calls > 1 && failure) throw failure; return ok([work(1, [2])]); } };
    const result = await h.expandFromSeeds({ workspace, libraryRoot: "lib", direction: "references", depth: 1, budget: failure ? 10 : 1, http, now });
    assert.equal(result.stoppedBy, failure ? "offline" : "budget");
    assert.equal(result.used, failure ? 2 : 1);
    if (failure) assert.match(result.detail, /offline fixture|request budget/);
    assert.equal(h.readExpansion(workspace, result.id).stoppedBy, result.stoppedBy);
  }
});

test("expansion walks the top frontier at depth two and validates bounds before HTTP or writes", async t => {
  const workspace = scratch(t);
  await library(workspace);
  const filters = [];
  const http = { get: async url => {
    if (new URL(url).hostname === "doi.org") return { status: 200, headers: {}, body: '{"responseCode":1}' };
    const f = new URL(url).searchParams.get("filter"); filters.push(f);
    if (f.startsWith("doi:")) return ok([work(1, [2])]);
    if (f === "openalex:W2") return ok([work(2, [3])]);
    if (f === "openalex:W3") return ok([work(3)]);
    throw Error(f);
  } };
  const req = { workspace, libraryRoot: "lib", direction: "references", depth: 2, budget: 10, http, now };
  const result = await h.expandFromSeeds(req);
  assert.deepEqual(result.candidates.map(x => [x.key, x.depth]), [["doi:10.1000/w2", 1], ["doi:10.1000/w3", 2]]);
  const before = h.listExpansions(workspace).length;
  const count = filters.length;
  for (const extra of [{ depth: 0 }, { depth: 4 }, { budget: 0 }, { budget: 501 }, { budget: 1.5 }]) await assert.rejects(h.expandFromSeeds({ ...req, ...extra }), /depth|budget/);
  assert.equal(filters.length, count);
  assert.equal(h.listExpansions(workspace).length, before);
});

test("imports remember each destination library and respect the project's read-only policy", async t => {
  const workspace = scratch(t);
  const run = await library(workspace);
  createLibrary({ root: join(workspace, "other"), id: "other", name: "Other", ts });
  const request = { workspace, libraryRoot: "other", keys: run.keys, now };
  const result = await h.importWorks(request);
  assert.equal(result.imported[0].action, "admitted");
  const before = LibraryCatalog.open(join(workspace, "lib")).snapshot();
  assert.deepEqual(await h.importWorks({ ...request, libraryRoot: "lib" }), { imported: [], problems: [], outcomes: [{ key: request.keys[0], action: "already_in_library", sourceId: "S-0001" }] });
  assert.equal(LibraryCatalog.open(join(workspace, "lib")).snapshot(), before);
  const more = record(workspace, [work(7)]);
  mkdirSync(layoutPath(workspace, "applicationFolder"), { recursive: true });
  writeFileSync(layoutPath(workspace, "librarySelection"), JSON.stringify({ resolution: ["other"], policies: { other: { read_only: true } } }));
  const otherBefore = LibraryCatalog.open(join(workspace, "other")).snapshot();
  await assert.rejects(h.importWorks({ ...request, keys: more.keys }), /read.only/);
  assert.equal(LibraryCatalog.open(join(workspace, "other")).snapshot(), otherBefore);
  assert.equal(h.readWork(workspace, more.keys[0]).imported, undefined);
});

test("expansion retains completed pages on interruption and pages citation requests", async t => {
  const workspace = scratch(t);
  await library(workspace);
  const seen = [];
  const http = { get: async url => {
    if (new URL(url).hostname === "doi.org") return { status: 200, headers: {}, body: '{"responseCode":1}' };
    const parsed = new URL(url); seen.push(parsed);
    const filter = parsed.searchParams.get("filter");
    if (filter.startsWith("doi:")) return ok([work(1)]);
    const items = parsed.searchParams.get("page") === "2" ? [work(100, [1])] : Array.from({ length: 50 }, (_, i) => work(i + 2, [1]));
    return { status: 200, headers: {}, body: JSON.stringify({ meta: { count: 51 }, results: items }) };
  } };
  const request = { workspace, libraryRoot: "lib", direction: "citations", depth: 1, http, now };
  const complete = await h.expandFromSeeds({ ...request, budget: 3 });
  assert.equal(complete.used, 3);
  assert.equal(complete.stoppedBy, "done");
  assert.equal(complete.candidates.length, 51);
  assert.equal(seen[2].searchParams.get("filter"), "cites:W1");
  assert.equal(seen[2].searchParams.get("page"), "2");
  const partial = await h.expandFromSeeds({ ...request, budget: 2 });
  assert.equal(partial.stoppedBy, "budget");
  assert.equal(partial.candidates.length, 50);
  assert.ok(h.readWork(workspace, partial.candidates[0].key).reachedBy.some(x => x.expansionId === partial.id));
});

test("expansion bounds batches to 50 ids and the next frontier to 50 candidates", async t => {
  const workspace = scratch(t);
  await library(workspace);
  const seen = [];
  const http = { get: async url => {
    if (new URL(url).hostname === "doi.org") return { status: 200, headers: {}, body: '{"responseCode":1}' };
    const f = new URL(url).searchParams.get("filter"); seen.push(f);
    if (f.startsWith("doi:")) return ok([work(1, Array.from({ length: 60 }, (_, i) => i + 2))]);
    const ids = f.slice("openalex:".length).split("|");
    assert.ok(ids.length <= 50);
    return ok(ids.map(id => { const n = Number(id.slice(1)); return work(n, n < 100 ? [n + 100] : []); }));
  } };
  const result = await h.expandFromSeeds({ workspace, libraryRoot: "lib", direction: "references", depth: 2, budget: 20, http, now });
  assert.equal(result.stoppedBy, "done");
  assert.equal(result.candidates.filter(x => x.depth === 1).length, 60);
  assert.equal(result.candidates.filter(x => x.depth === 2).length, 50);
  assert.equal(seen.length, 4);
});

test("expansion caps DOI-bearing sources at 200, batches seed resolution, and sends nothing for an empty library", async t => {
  const workspace = scratch(t);
  const root = join(workspace, "lib");
  createLibrary({ root, id: "papers", name: "Papers", ts });
  const urls = [];
  const http = { get: async url => { urls.push(new URL(url)); return ok([]); } };
  const req = { workspace, libraryRoot: "lib", direction: "both", depth: 3, budget: 500, http, now };
  const empty = await h.expandFromSeeds(req);
  assert.equal(empty.stoppedBy, "done");
  assert.equal(empty.seeds, 0);
  assert.equal(empty.used, 0);
  const all = Array.from({ length: 201 }, (_, i) => work(i + 1));
  for (let i = 0; i < all.length; i += 25) {
    const ingested = ingestProviderJson(page(all.slice(i, i + 25)), { provider: "openalex" });
    const result = await admitImport({ root, importId: `I-${String(i + 1).padStart(4, "0")}`, ...ingested, state: loadLibraryState(root), actor: { id: "fixture" }, ts });
    assert.equal(result.accepted, true, result.problems.join("; "));
  }
  const result = await h.expandFromSeeds(req);
  assert.equal(result.seeds, 200);
  assert.equal(result.used, 4);
  assert.equal(result.stoppedBy, "done");
  assert.equal(urls.length, 4);
  for (const url of urls) {
    assert.equal(url.searchParams.get("filter").slice(4).split("|").length, 50);
    assert.equal(url.searchParams.has("mailto"), false);
  }
});

test("imports matching works without a discovery mark, reports rejected entries, and preserves other provider routes", async t => {
  const workspace = scratch(t);
  const root = join(workspace, "lib");
  createLibrary({ root, id: "papers", name: "Papers", ts });
  const ingested = ingestProviderJson(page([work(2)]), { provider: "openalex" });
  const admission = await admitImport({ root, importId: "I-0001", ...ingested, state: loadLibraryState(root), actor: { id: "fixture" }, ts });
  assert.equal(admission.accepted, true);
  const run = record(workspace, [work(2)]);
  const result = await h.importWorks({ workspace, libraryRoot: "lib", keys: run.keys, actor: "app:workbench", now });
  assert.deepEqual(result.imported, [{ key: run.keys[0], sourceId: admission.entries[0].sourceId, action: "matched" }]);
  assert.equal(LibraryCatalog.open(root).state.sources.length, 1);
  // Invalid provenance must be present on the first save: later providers cannot replace it.
  const invalid = ingestProviderJson(page([work(3)]), { provider: "openalex" });
  const bad = h.recordRun(workspace, { ts, origin: "agent", queries: [{ query: "mesh", providers: ["openalex"], coverage: [], works: invalid.entries.map(entry => ({ ...entry.fields, entry, format: invalid.format, adapterVersion: invalid.adapterVersion, payloadHash: "invalid", provider: "openalex" })) }] });
  const before = LibraryCatalog.open(root).snapshot();
  const rejected = await h.importWorks({ workspace, libraryRoot: "lib", keys: bad.keys, now });
  assert.equal(rejected.imported.length, 0);
  assert.ok(rejected.problems.length);
  assert.equal(LibraryCatalog.open(root).snapshot(), before);
  assert.equal(h.readWork(workspace, bad.keys[0]).imported, undefined);
  const crossref = await h.searchProvidersDetailed({ query: "mesh", providers: ["crossref"], requestBudget: 1 }, context(workspace, { get: async () => ({ status: 200, headers: {}, body: JSON.stringify({ message: { items: [{ DOI: "10.1000/cross", title: ["Cross"], "container-title": ["Venue"] }] } }) }) }));
  assert.equal(crossref.found[0].provider, "crossref");
  assert.equal(crossref.found[0].work.venue, "Venue");
});

async function tools(workspace, http) {
  const { createDiscoverExtension } = await import("./discover.js");
  const registered = new Map();
  createDiscoverExtension(context(workspace, http))({ registerTool: tool => registered.set(tool.name, tool) });
  return registered;
}
const execute = (tools, name, args, ctx = {}) => tools.get(name).execute("test", args, undefined, undefined, ctx).then(r => r.details);

test("discover search tools are on from the start, import and expansion are lazy, all explicit, manifested, shipped, and individually exposed", async t => {
  const workspace = scratch(t);
  const registered = await tools(workspace, { get: async () => ok([]) });
  assert.equal(registered.size, 8);
  const { default: capabilities } = await import("./capabilities.js");
  let active = []; const all = [...registered.values()];
  const pi = { registerTool: tool => all.push(tool), getAllTools: () => all, getActiveTools: () => active, setActiveTools: names => { active = names; } };
  capabilities(pi);
  const manifest = JSON.parse((await import("node:fs")).readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.ok(manifest.pi.extensions.includes("./extensions/discover.js"));
  for (const tool of registered.values()) {
    assert.equal(tool.defaultActive, ["discover_run", "discover_get", "discover_judge", "discover_propose", "discover_screen", "discover_status"].includes(tool.name));
    assert.equal(tool.executionMode, "sequential");
    assert.ok(tool.parameters.required.includes("workspace"));
    const entry = h.DISCOVER_CAPABILITIES.find(e => e.tool === tool.name);
    assert.ok(entry);
    assert.equal(entry.manifest.kind, "primitive");
    assert.equal(entry.manifest.network, ["discover_run", "discover_expand", "discover_screen"].includes(tool.name) ? "required" : "none");
    const described = await all.find(x => x.name === "capability_describe").execute("test", { capability: entry.manifest.capability });
    assert.ok(described.details);
    assert.ok(active.includes(tool.name));
  }
});

test("run shares one request budget, merges queries once, omits abstracts; get paginates and judgments remain proposals", async t => {
  const workspace = scratch(t); let requests = 0;
  const registered = await tools(workspace, { get: async url => { if (new URL(url).hostname === "doi.org") return { status: 200, headers: {}, body: '{"responseCode":1}' }; requests++; return ok([work(2), work(2)]); } });
  const result = await execute(registered, "discover_run", { workspace, question: "Does mesh help?", queries: [{ query: "mesh", providers: ["openalex"] }, { query: "grid", providers: ["openalex"] }], requestBudget: 1 }, { model: { id: "fixture-model" } });
  assert.equal(requests, 1);
  assert.equal(result.merged, 1);
  assert.equal(result.duplicates, 1);
  assert.equal(result.works[0].hasAbstract, true);
  assert.equal(JSON.stringify(result).includes("Some evidence"), false);
  assert.equal(h.readRun(workspace, result.runId).model, "fixture-model");
  const key = result.works[0].key;
  h.judge(workspace, key, { by: "person", verdict: "relevant", ts });
  await execute(registered, "discover_judge", { workspace, judgments: [{ key, verdict: "not_relevant", reason: "Not about mesh", packet: "with_abstract" }] }, { model: { id: "fixture-model" } });
  const got = await execute(registered, "discover_get", { workspace, runId: result.runId, offset: 0, limit: 1 });
  assert.equal(got.works[0].abstract, "Some evidence");
  assert.equal(got.works[0].judgments.person.verdict, "relevant");
  assert.equal(got.works[0].judgments.agent.model, "fixture-model");
  assert.equal((await execute(registered, "discover_get", { workspace, runId: result.runId, offset: 1 })).works.length, 0);
  const status = await execute(registered, "discover_status", { workspace });
  assert.equal(status.runs.length, 1);
  assert.equal(status.relevanceCounts.byPerson, 1);
  const propose = (gap, reason = "Gives it") => execute(registered, "discover_propose", { workspace, gap, works: [{ key, reason, packet: "with_abstract" }] }, { model: { id: "fixture-model" } });
  const proposed = await propose("the effect of mesh");
  assert.equal(proposed.proposed, 1);
  assert.deepEqual(h.readProposedWorks(workspace, proposed.proposalId).works, [{ key, reason: "Gives it", packet: "with_abstract" }]);
  assert.equal(h.readJudgment(workspace, key).agent.verdict, "relevant");
  await assert.rejects(propose(" "), /gap/);
  await assert.rejects(propose("x", " "), /reason/);
  h.judge(workspace, key, { by: "person", verdict: "not_relevant", ts });
  assert.deepEqual((await propose("the effect of mesh")).dismissed, [key]);
});

test("discover_run hides missing OpenAlex DOIs, keeps unverified and DOI-less works and reports bounded counts", async t => {
  const workspace = scratch(t); let checks = 0;
  const registered = await tools(workspace, { get: async url => {
    if (new URL(url).hostname !== "doi.org") return ok([work(1), work(2), work(3, [], { doi: null })]);
    checks++;
    return url.endsWith("w1") ? { status: 404, headers: {}, body: '{"responseCode":100}' } : { status: 503, headers: {}, body: "" };
  } });
  const result = await execute(registered, "discover_run", { workspace, question: "Which?", queries: [{ query: "paper", providers: ["openalex"] }], requestBudget: 1 });
  assert.equal(checks, 2);
  assert.equal(result.hiddenDoiNotFound, 1);
  assert.equal(result.doiUnverified, 1);
  assert.equal(result.merged, 2);
  const stored = h.readRun(workspace, result.runId);
  assert.deepEqual(stored.rejected.map(w => [w.doi, w.reason]), [["10.1000/w1", "doi_not_found"]]);
  assert.equal(h.readWork(workspace, "doi:10.1000/w1"), undefined);
  assert.equal(h.readWork(workspace, "doi:10.1000/w2").doiStatus, "unverified");
  assert.equal(JSON.stringify(result).includes("10.1000/w1"), false);
});

test("Crossref-only and OpenAlex plus Crossref works need no registry request", async t => {
  for (const providers of [["crossref"], ["openalex", "crossref"]]) {
    const workspace = scratch(t); let checks = 0;
    const prior = record(workspace, [work(1)]);
    h.saveWork(workspace, { ...h.readWork(workspace, prior.keys[0]), doiStatus: "unverified" });
    const registered = await tools(workspace, { get: async url => {
      const host = new URL(url).hostname;
      if (host === "doi.org") { checks++; throw Error("unexpected registry request"); }
      return host === "api.openalex.org" ? ok([work(1)]) : { status: 200, headers: {}, body: JSON.stringify({ message: { items: [{ DOI: "10.1000/w1", title: ["Paper 1"] }] } }) };
    } });
    const result = await execute(registered, "discover_run", { workspace, question: "Which?", queries: [{ query: "paper", providers }], requestBudget: 2 });
    assert.equal(checks, 0);
    assert.equal(result.merged, 1);
    assert.equal(result.hiddenDoiNotFound, 0);
    assert.equal(result.doiUnverified, 0);
    assert.equal(h.readWork(workspace, result.works[0].key).doiStatus, undefined);
  }
});

test("import refuses without a person, shows titles, respects effective exclusions and explicit overrides", async t => {
  const workspace = scratch(t);
  createLibrary({ root: join(workspace, "lib"), id: "papers", name: "Papers", ts });
  h.writeProject(workspace, { schema: "kinquiria.project/1", project: { title: "Mine" }, library_configuration: "project-yaml/1", libraries: [{ id: "papers", root: "lib" }] });
  const run = record(workspace, [work(2), work(3)]);
  h.judge(workspace, run.keys[1], { by: "person", verdict: "not_relevant", ts });
  const registered = await tools(workspace, { get: async () => { throw Error("no network"); } });
  const req = { workspace, libraryRoot: "lib", keys: run.keys };
  await assert.rejects(execute(registered, "discover_import", req), /needs a person/);
  assert.equal(LibraryCatalog.open(join(workspace, "lib")).state.imports.length, 0);
  const decline = { hasUI: true, ui: { confirm: async () => false } };
  await execute(registered, "discover_import", req, decline);
  assert.equal(LibraryCatalog.open(join(workspace, "lib")).state.imports.length, 0);
  let message;
  const person = { hasUI: true, ui: { confirm: async (_title, text) => { message = text; return true; } } };
  const accepted = await execute(registered, "discover_import", req, person);
  assert.match(message, /Paper 2/);
  assert.equal(accepted.imported.length, 1);
  assert.equal(accepted.works.length, 1);
  assert.deepEqual(accepted.works[0].inLibrary, { libraryId: "papers", sourceId: accepted.imported[0].sourceId });
  assert.equal(LibraryCatalog.open(join(workspace, "lib")).state.sources.length, 1);
  const override = await execute(registered, "discover_import", { ...req, includeNotRelevant: [run.keys[1]] }, person);
  assert.equal(override.imported.length, 1);
  assert.equal(LibraryCatalog.open(join(workspace, "lib")).state.sources.length, 2);
});

test("expand tool returns only the top 25 summaries and get reads its screening packet; import retains expansion origin", async t => {
  const workspace = scratch(t);
  await library(workspace);
  const registered = await tools(workspace, { get: async url => {
    if (new URL(url).hostname === "doi.org") return { status: 200, headers: {}, body: '{"responseCode":1}' };
    const filter = new URL(url).searchParams.get("filter");
    return filter.startsWith("doi:") ? ok([work(1, Array.from({ length: 30 }, (_, i) => i + 2))]) : ok(Array.from({ length: 30 }, (_, i) => work(i + 2)));
  } });
  h.writeProject(workspace, { schema: "kinquiria.project/1", project: { title: "Mine" }, library_configuration: "project-yaml/1", libraries: [{ id: "papers", root: "lib" }] });
  const expanded = await execute(registered, "discover_expand", { workspace, libraryRoot: "lib", direction: "references", depth: 1, requestBudget: 2 });
  assert.equal(expanded.stoppedBy, "done");
  assert.equal(expanded.used, 2);
  assert.equal(expanded.candidates, 30);
  assert.equal(expanded.works.length, 25);
  assert.equal(JSON.stringify(expanded).includes("Some evidence"), false);
  assert.deepEqual(expanded.works[0].links, { citedBy: 1, cites: 0 });
  const screening = await execute(registered, "discover_get", { workspace, expansionId: expanded.expansionId });
  assert.equal(screening.total, 30);
  assert.equal(screening.works.length, 25);
  assert.equal(screening.works[0].abstract, "Some evidence");
  const imported = await h.importWorks({ workspace, libraryRoot: "lib", keys: [screening.works[0].key], now });
  assert.equal(imported.imported[0].action, "admitted");
  const catalog = LibraryCatalog.open(join(workspace, "lib"));
  assert.equal(catalog.state.imports.at(-1).inputName, `discover:${expanded.expansionId}`);
  createLibrary({ root: join(workspace, "other"), id: "other", name: "Other", ts });
  h.writeProject(workspace, { schema: "kinquiria.project/1", project: { title: "Mine" }, library_configuration: "project-yaml/1", libraries: [{ id: "papers", root: "lib" }, { id: "other", root: "other" }] });
  const kept = await h.importWorks({ workspace, libraryRoot: "other", keys: [screening.works[1].key], now });
  const again = await execute(registered, "discover_expand", { workspace, libraryRoot: "lib", direction: "references", depth: 1, requestBudget: 2 });
  const held = again.works.find(w => w.key === screening.works[1].key);
  assert.deepEqual(held.inLibrary, { libraryId: "other", sourceId: kept.imported[0].sourceId });
});

test("run validates every query and bound before network; ten queries share a budget and remain visible", async t => {
  const workspace = scratch(t); let requests = 0;
  const registered = await tools(workspace, { get: async () => { requests++; return ok([]); } });
  const query = { query: "mesh", providers: ["openalex"] };
  const base = { workspace, question: "Question", queries: [query], requestBudget: 1 };
  for (const extra of [
    { queries: [] }, { queries: Array(11).fill(query) }, { requestBudget: 0 }, { requestBudget: 101 },
    { limit: 501 }, { limit: 0 }, { question: " " },
    { queries: [query, { query: "(mesh" }] },
    { queries: [query, { query: "mesh", providers: ["unknown"] }] },
    { queries: [{ ...query, yearFrom: 2021, yearTo: 2020 }] },
  ]) await assert.rejects(execute(registered, "discover_run", { ...base, ...extra }), /queries|requestBudget|limit|question|query|provider|year/);
  assert.equal(requests, 0);
  assert.deepEqual(h.listRuns(workspace), []);
  const result = await execute(registered, "discover_run", { ...base, requestBudget: 50, limit: 100, queries: Array(10).fill(query) });
  assert.equal(requests, 10);
  assert.equal(result.queries.length, 10);
  assert.equal(result.merged, 0);
  assert.equal(result.duplicates, 0);
  assert.equal(h.readRun(workspace, result.runId).model, undefined);
});

test("judgment batches honor their cap, require packet and reason, and cannot write the person slot", async t => {
  const workspace = scratch(t);
  const run = record(workspace, [work(2)]);
  const key = run.keys[0];
  h.judge(workspace, key, { by: "person", verdict: "relevant", ts });
  const registered = await tools(workspace, { get: async () => { throw Error("no network"); } });
  const proposal = { key, verdict: "unclear", reason: "x".repeat(300), packet: "titles_only", by: "person" };
  await execute(registered, "discover_judge", { workspace, judgments: Array(50).fill(proposal) });
  const before = h.readJudgment(workspace, key);
  assert.equal(before.person.verdict, "relevant");
  assert.equal(before.agent.by, "agent");
  for (const judgments of [[], Array(51).fill(proposal), [{ ...proposal, reason: " " }], [{ ...proposal, packet: "unknown" }], [{ ...proposal, verdict: "unknown" }]])
    await assert.rejects(execute(registered, "discover_judge", { workspace, judgments }), /judgments|reason|packet|verdict/);
  assert.deepEqual(h.readJudgment(workspace, key), before);
});

test("invalid tool inputs reject atomically and screening abstracts are truncated", async t => {
  const workspace = scratch(t);
  const run = record(workspace, [work(2, [], { abstract_inverted_index: { ["x".repeat(1600)]: [0] } })]);
  const registered = await tools(workspace, { get: async () => { throw Error("no HTTP expected"); } });
  const key = run.keys[0];
  await assert.rejects(execute(registered, "discover_judge", { workspace, judgments: [{ key, verdict: "relevant", reason: "ok", packet: "titles_only" }, { key, verdict: "relevant", reason: "x".repeat(301), packet: "with_abstract" }] }), /reason/);
  assert.equal(h.readJudgment(workspace, key), undefined);
  for (const args of [{ limit: 26 }, { offset: -1 }]) await assert.rejects(execute(registered, "discover_get", { workspace, ...args }), /limit|offset/);
  const got = await execute(registered, "discover_get", { workspace, keys: [key] });
  assert.equal(got.works[0].abstract.length, 1500);
  assert.equal(h.listRuns(workspace).length, 1);
});

test("discover_screen judges each work with its own call through the host model and never writes a person's judgment", async t => {
  const workspace = scratch(t);
  const run = record(workspace, [work(1), work(2), work(3)]);
  h.judge(workspace, run.keys[0], { by: "person", verdict: "not_relevant", reason: "mine", ts });
  const registered = await tools(workspace, { get: async () => ok([]) });
  const prompts = [];
  const options = [];
  const ctx = {
    model: { id: "test-model", provider: "p", maxTokens: 1000 },
    modelRegistry: { streamSimple: (_model, request, opts) => ({ result: async () => {
      prompts.push(request.messages[0].content[0].text);
      options.push(opts);
      // A model that thinks answers with a thinking block before its text (the Claude bridge does).
      return { stopReason: "stop", content: [{ type: "thinking", thinking: "weighing it" }, { type: "text", text: JSON.stringify({ verdict: "relevant", reason: "on topic" }) }] };
    } }) },
  };
  const out = await execute(registered, "discover_screen", { workspace, runId: run.id, question: "Which models?" }, ctx);
  assert.equal(out.judged, 2);
  assert.equal(out.skipped, 1);
  assert.equal(prompts.length, 2);
  for (const text of prompts) assert.equal(["Paper 1", "Paper 2", "Paper 3"].filter(title => text.includes(title)).length, 1);
  // The instruction is in the message too: the Claude bridge does not forward a system prompt.
  for (const text of prompts) assert.match(text, /verdict/);
  // Each judge is its own one-shot conversation: a provider that serves one request per conversation
  // (the Claude bridge, while this tool holds the conversation's turn) runs it apart and forgets it after.
  for (const opts of options) assert.equal(opts.cacheRetention, "none");
  const sessions = options.map(opts => opts.sessionId);
  for (const id of sessions) assert.match(id, /^kinquiria-nested-[0-9a-f-]{36}$/);
  assert.equal(new Set(sessions).size, sessions.length);
  assert.equal(h.readJudgment(workspace, run.keys[0]).agent, undefined);
  assert.equal(h.readJudgment(workspace, run.keys[1]).agent.model, "test-model");
  // Without a model there is nothing to judge with.
  await assert.rejects(execute(registered, "discover_screen", { workspace, runId: run.id, question: "q" }, {}), /configured Pi model/);
});

test("discover_run validates and retains a session label without granting it authority", async t => {
  const workspace = scratch(t); let requests = 0;
  const registered = await tools(workspace, { get: async url => {
    // The DOI registry check is not a provider request.
    if (new URL(url).hostname === "doi.org") return { status: 200, headers: {}, body: '{"responseCode":1}' };
    requests++; return ok([work(2)]);
  } });
  const base = { workspace, question: "Which?", queries: [{ query: "mesh", providers: ["openalex"] }], requestBudget: 1 };
  for (const sessionId of ["", "s", "S1", "../s1", "s1\n", 1, null]) {
    await assert.rejects(execute(registered, "discover_run", { ...base, sessionId }), { message: "sessionId must match /^s\\d+$/" });
    assert.equal(requests, 0);
    assert.deepEqual(h.listRuns(workspace), []);
    assert.equal(h.readWork(workspace, "doi:10.1000/w2"), undefined);
  }
  const result = await execute(registered, "discover_run", { ...base, sessionId: "s123" });
  assert.equal(result.runId, "D-0001");
  assert.equal(h.readRun(workspace, result.runId).sessionId, "s123");
  assert.equal(requests, 1);
  assert.equal(registered.get("discover_run").parameters.properties.sessionId.pattern, "^s\\d+$");
  assert.equal(registered.get("discover_run").parameters.required.includes("sessionId"), false);
});

test("discover_screen takes an expansion id and exactly one of run or expansion", async t => {
  const workspace = scratch(t);
  const run = record(workspace, [work(1), work(2)]);
  const expansion = h.recordExpansion(workspace, { ts, direction: "both", depth: 1, budget: 1, used: 1, seeds: 1, stoppedBy: "done", candidates: [{ key: run.keys[1], citedBy: 1, cites: 0, depth: 1 }] });
  const registered = await tools(workspace, { get: async () => ok([]) });
  const prompts = [];
  const ctx = {
    model: { id: "test-model", provider: "p", maxTokens: 1000 },
    modelRegistry: { streamSimple: (_model, request) => ({ result: async () => {
      prompts.push(request.messages[0].content[0].text);
      return { stopReason: "stop", content: [{ type: "text", text: JSON.stringify({ verdict: "unclear", reason: "r" }) }] };
    } }) },
  };
  const out = await execute(registered, "discover_screen", { workspace, expansionId: expansion.id, question: "q" }, ctx);
  assert.equal(out.judged, 1);
  assert.equal(out.expansionId, expansion.id);
  assert.equal(prompts.length, 1);
  assert.ok(prompts[0].includes("Paper 2"));
  await assert.rejects(execute(registered, "discover_screen", { workspace, question: "q" }, ctx), /give one of/);
  await assert.rejects(execute(registered, "discover_screen", { workspace, runId: run.id, expansionId: expansion.id, question: "q" }, ctx), /give one of/);
});

test("discover_run says which queries were cut, and what a provider counts by any word is not one", async t => {
  const workspace = scratch(t);
  const work = { id: "https://openalex.org/W1", display_name: "Bees in farmland", ids: {} };
  const registered = await tools(workspace, { get: async url => {
    const wide = decodeURIComponent(url).includes("farming");
    return { status: 200, headers: {}, body: JSON.stringify(url.includes("crossref")
      ? { message: { items: [{ DOI: "10.5555/a", title: ["Bees"] }], "total-results": 9000 } }
      : { results: [work], meta: { count: wide ? 5000 : 1 } }) };
  } });
  const run = queries => execute(registered, "discover_run", { workspace, question: "Q?", requestBudget: 20, limit: 1, queries });
  const providers = ["openalex", "crossref"];
  const wide = await run([{ query: "farming", providers }, { query: "bee", providers }]);
  assert.deepEqual(wide.cut, [{ n: 1, query: "farming", provider: "openalex", read: 1, total: 5000 }]);
  assert.equal((await run([{ query: "bee", providers }])).cut, undefined);
});
