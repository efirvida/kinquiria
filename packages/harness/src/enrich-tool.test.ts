import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type HttpResponse, recordedHttp } from "@gentle-science/discovery";
import {
  admitImport,
  ingestBibtex,
  LibraryCatalog,
  loadCatalogState,
  loadLibraryState,
  referenceTree,
} from "@gentle-science/library";
import { enrichReferences } from "./index.js";

const TS = "2026-10-24T12:00:00.000Z";
const work = (reference: unknown[]): HttpResponse => ({
  status: 200,
  headers: {},
  body: JSON.stringify({ status: "ok", message: { DOI: "10.1000/a", reference } }),
});

let library: string;
beforeEach(async () => {
  library = mkdtempSync(join(tmpdir(), "enrich-"));
  const ingested = ingestBibtex(
    "@article{a,\n title = {Meshes},\n doi = {10.1000/a},\n author = {Lovelace, A.},\n year = 2015\n}\n@article{b,\n title = {Adaptive meshes},\n doi = {10.1000/b},\n author = {Babbage, C.},\n year = 2010\n}\n",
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
});
afterEach(() => rmSync(library, { recursive: true, force: true }));

const REFS = [
  { key: "r1", DOI: "10.1000/B", "article-title": "Adaptive meshes" },
  { key: "r2", DOI: "10.1000/zzz", "article-title": "A forgotten paper", year: "2001" },
  { key: "r3", unstructured: "Nobody, N. (1999). Reference with no identifier." },
];
const run = (rec: Record<string, HttpResponse>, extra: Record<string, unknown> = {}) =>
  enrichReferences(
    {
      workspace: library,
      libraryRoot: ".",
      sourceId: "S-0001",
      requestBudget: 3,
      ...extra,
    } as never,
    { env: {}, http: recordedHttp(rec), now: () => new Date(TS) },
  );

describe("enrichReferences", () => {
  it("connects references that are already in the library as edges and leaves the rest pending, as candidates", async () => {
    const result = await run({ "api.crossref.org": work(REFS) });
    assert.equal(result.status, "enriched");
    assert.equal(result.references, 3);
    assert.equal(result.edges, 1);
    assert.equal(result.pending, 2);
    const { state } = loadCatalogState(library);
    const tree = referenceTree({ edges: state.edges, versions: state.versions }, "S-0001", {
      direction: "references",
    });
    assert.deepEqual(
      tree.nodes.map((n) => n.sourceId),
      ["S-0002"],
    );
    assert.equal(LibraryCatalog.open(library).pendingReferences().length, 2);
    assert.equal(state.sources.length, 2, "a reference never creates a source");
  });

  it("is idempotent: asking again adds no edge, mention or pending record", async () => {
    await run({ "api.crossref.org": work(REFS) });
    const before = JSON.stringify(loadCatalogState(library).state);
    const again = await run({ "api.crossref.org": work(REFS) });
    assert.equal(again.status, "enriched");
    assert.equal(
      JSON.stringify(loadCatalogState(library).state.edges),
      JSON.stringify(JSON.parse(before).edges),
    );
    assert.equal(loadCatalogState(library).state.pending.length, 2);
    assert.equal(
      loadCatalogState(library).state.mentions.length,
      JSON.parse(before).mentions.length,
    );
  });

  it("says a deposit with no references is a fact about the deposit, not 'no citations'", async () => {
    const result = await run({ "api.crossref.org": work([]) });
    assert.equal(result.status, "no_references_deposited");
    assert.match(result.note, /not evidence that the work cites nothing/);
    assert.equal(loadCatalogState(library).state.edges.length, 0);
  });

  it("changes nothing and says why when Crossref does not know the DOI, fails, or the source has no DOI", async () => {
    assert.equal((await run({})).status, "not_found");
    assert.equal(
      (await run({ "api.crossref.org": { status: 503, headers: {}, body: "" } })).status,
      "failed",
    );
    assert.equal(loadCatalogState(library).state.mentions.length, 0);
    await assert.rejects(run({}, { sourceId: "S-9999" }), /source S-9999 does not exist/);
  });

  it("requires a request budget and a library inside the workspace", async () => {
    await assert.rejects(run({}, { requestBudget: 0 }), /requestBudget/);
    await assert.rejects(run({}, { libraryRoot: ".." }), /inside caller workspace/);
  });
});
