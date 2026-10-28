import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { admitImport, dashboard, dashboardNetwork, dashboardWorks, hashText, LibraryCatalog, loadLibraryState, qualifyRef, selectDashboard, type CatalogState } from "@gentle-science/library";
import { createBibliometricsService } from "./bibliometrics.js";
import { createLibraryService } from "./library-service.js";
import { type MethodName, type Methods, type WorkbenchEvent, validateResult } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { fakePackages, withHarness } from "./test-support.js";

/** Reuse the public fixture, disabling watching so fixture setup cannot race event assertions. */
const withDashboardHarness = (run: Parameters<typeof withHarness>[0]) => withHarness(async h => {
  await h.server.close();
  const server = createWorkbenchServer({ projectDir: h.fixture.projectDir, registry: h.fixture.registry, watch: false, env: {}, packages: fakePackages(), credentialsPath: join(h.fixture.dir, "no-credentials.json") });
  const events: WorkbenchEvent[] = [];
  server.subscribe(e => events.push(e));
  let id = 0;
  const raw = (method: string, params: unknown) => server.handle({ id: `dashboard-${++id}`, method, params });
  const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]): Promise<Methods[M]["result"]> => {
    const response = await raw(method, params);
    assert.ok(response.ok, JSON.stringify(response));
    assert.deepEqual(validateResult(method, response.result), []);
    return response.result as Methods[M]["result"];
  };
  try { await run({ ...h, server, events, raw, call }); } finally { await server.close(); }
});

/** Includes record bytes, counters, manifest, assets and directory names, not only the catalog projection. */
function tree(root: string): unknown {
  return readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).map(entry => [
    entry.name, entry.isDirectory() ? tree(join(root, entry.name)) : readFileSync(join(root, entry.name)),
  ]);
}
function unchanged(fixture: { thesisRoot: string; labRoot: string; projectDir: string; registry: string }) {
  const before = {
    libraries: [tree(fixture.thesisRoot), tree(fixture.labRoot)],
    yaml: readFileSync(join(fixture.projectDir, "project.yaml")), registry: readFileSync(fixture.registry),
    catalogs: [fixture.thesisRoot, fixture.labRoot].map(root => LibraryCatalog.open(root).snapshot()),
  };
  return () => assert.deepEqual({
    libraries: [tree(fixture.thesisRoot), tree(fixture.labRoot)],
    yaml: readFileSync(join(fixture.projectDir, "project.yaml")), registry: readFileSync(fixture.registry),
    catalogs: [fixture.thesisRoot, fixture.labRoot].map(root => LibraryCatalog.open(root).snapshot()),
  }, before);
}

test("dashboard RPC scopes one library, validates all result shapes and preserves bytes/counters/events on reads", () =>
  withDashboardHarness(async ({ fixture, call, events }) => {
    const check = unchanged(fixture), beforeEvents = events.length;
    try {
      const result = await call("library.bibliometrics", { libraryId: "thesis" });
      assert.equal(result.selectedWorks, 12);
      assert.equal(result.libraryId, "thesis");
      assert.equal(result.byYear.counted, 11);
      assert.equal(result.byYear.missing, 1);
      assert.equal(result.invalidRecords, 0);
      assert.deepEqual(result.citations, {
        provider: null, counted: 0, missing: 12, dateRange: null, rows: [], truncated: false,
        distribution: ["0", "1–9", "10–49", "50–99", "100+"].map(key => ({ key, count: 0 })),
        note: "Latest valid citation assertion per source from one provider; missing is not zero. Dates are per assertion, not a time series. Providers are never summed.",
      });
      assert.equal((await call("library.bibliometrics", { libraryId: "lab-shared" })).selectedWorks, 6);
      const works = await call("library.bibliometrics.works", { libraryId: "lab-shared", limit: 1 });
      assert.equal(works.total, 6);
      assert.equal(works.nextOffset, 1);
      assert.equal(works.rows[0]!.qualifiedRef, "lab-shared:S-0001");
      assert.equal(works.rows[0]!.year, 2020); // Thesis has the same source id, but 2019.
      assert.equal((await call("library.bibliometrics.works", { libraryId: "thesis", yearFrom: 2020, yearTo: 2020 })).total, 1);
      assert.equal((await call("library.bibliometrics", { libraryId: "thesis", collectionId: "C-9999" })).selectedWorks, 0);
      for (const kind of ["coauthorship", "keyword-cooccurrence", "citation", "cocitation", "bibliographic-coupling"] as const) {
        const graph = await call("library.network", { libraryId: "thesis", kind, displayLimit: 1 });
        assert.equal(graph.network.kind, kind);
        assert.equal(graph.network.coverage.denominator, 12);
        assert.ok(graph.visualization.items.length <= 1);
      }
      // PRESERVE: existing source queries still support the cross-library path, and exact library scope.
      assert.equal((await call("library.sources", {})).total, 18);
      assert.equal((await call("library.sources", { libraryId: "thesis" })).total, 12);
      assert.equal((await call("library.source", { qualifiedRef: "lab-shared:S-0001" })).metadata.year, 2020);
    } finally {
      check();
      assert.equal(events.length, beforeEvents);
    }
  }));

test("malformed dashboard params return exact errors before attempting library resolution, without any mutation", () =>
  withDashboardHarness(async ({ fixture, raw, events }) => {
    // A read of this deliberately corrupt fixture registry would fail. Invalid params must fail earlier.
    writeFileSync(fixture.registry, "not JSON\n");
    const check = unchanged(fixture), beforeEvents = events.length;
    const cases: readonly [string, unknown, string][] = [
      ["library.bibliometrics", {}, "params.libraryId: required"],
      ["library.bibliometrics", { libraryId: "../outside" }, "params.libraryId: expected a library id (1 to 63 lowercase letters, digits or hyphens)"],
      ["library.bibliometrics", { libraryId: "a".repeat(64) }, "params.libraryId: expected a library id (1 to 63 lowercase letters, digits or hyphens)"],
      ["library.bibliometrics", { libraryId: "thesis", root: "/outside" }, "params.root: unknown field"],
      ["library.bibliometrics", { libraryId: "thesis", collectionId: "../../outside" }, "params.collectionId: expected a collection record id"],
      ["library.bibliometrics", { libraryId: "thesis", yearFrom: 2021, yearTo: 2020 }, "params.yearFrom: must not exceed yearTo"],
      ["library.bibliometrics", { libraryId: "thesis", yearFrom: -1 }, "params.yearFrom: expected an integer from 0 to 9999"],
      ["library.bibliometrics", { libraryId: "thesis", yearTo: 10000 }, "params.yearTo: expected an integer from 0 to 9999"],
      ["library.bibliometrics", { libraryId: "thesis", yearFrom: 2019.5 }, "params.yearFrom: expected an integer from 0 to 9999"],
      ["library.bibliometrics", { libraryId: "thesis", workKind: "report" }, "params.workKind: expected one of article, preprint, book, chapter, dataset, software, other, unknown"],
      ["library.bibliometrics", { libraryId: "thesis", provider: "" }, "params.provider: expected a provider id (1 to 100 printable characters, without surrounding whitespace)"],
      ["library.bibliometrics.works", { libraryId: "thesis", dimension: "author" }, "params.dimension: dimension and key must be supplied together"],
      ["library.bibliometrics.works", { libraryId: "thesis", offset: -1 }, "params.offset: expected an integer from 0 to 1000000"],
      ["library.bibliometrics.works", { libraryId: "thesis", limit: 501 }, "params.limit: expected an integer from 1 to 500"],
      ["library.network", { libraryId: "thesis", kind: "clusters" }, "params.kind: expected one of coauthorship, keyword-cooccurrence, citation, cocitation, bibliographic-coupling"],
      ["library.network", { libraryId: "thesis", kind: "citation", entity: "country" }, "params.entity: not applicable to this network kind"],
      ["library.network", { libraryId: "thesis", kind: "keyword-cooccurrence", entity: "author" }, "params.entity: not applicable to this network kind"],
      ["library.network", { libraryId: "thesis", kind: "citation", counting: "weighted" }, "params.counting: expected one of full, fractional"],
      ["library.network", { libraryId: "thesis", kind: "citation", minOccurrences: NaN }, "params.minOccurrences: expected a number from 0 to 1000000"],
      ["library.network", { libraryId: "thesis", kind: "citation", minLinkStrength: Infinity }, "params.minLinkStrength: expected a number from 0 to 1000000"],
      ["library.network", { libraryId: "thesis", kind: "citation", displayLimit: 201 }, "params.displayLimit: expected an integer from 1 to 200"],
    ];
    for (const [method, params, message] of cases) {
      const response = await raw(method, params);
      assert.deepEqual(response, { id: response.id, ok: false, error: { code: "invalid_params", message } });
      check();
      assert.equal(events.length, beforeEvents);
    }
  }));

test("unknown and unavailable libraries fail honestly, direct service calls also validate, empty library works", () =>
  withDashboardHarness(async ({ fixture, raw, call, events }) => {
    await call("library.create", { id: "empty", name: "Empty", root: "libs/empty" });
    await call("library.register", { root: "libs/empty" });
    const empty = await call("library.bibliometrics", { libraryId: "empty" });
    assert.equal(empty.selectedWorks, 0);
    assert.equal(empty.period, null);
    assert.equal(empty.citations.provider, null);
    assert.deepEqual((await call("library.network", { libraryId: "empty", kind: "citation" })).network.items, []);
    const service = createLibraryService({ projectDir: fixture.projectDir, registry: fixture.registry, defaultLibraryRoot: "library", libraryHome: join(fixture.dir, "user-data", "libraries"), now: () => new Date("2026-01-01"), changed: () => assert.fail("read-only operation emitted changed") });
    assert.throws(() => service.bibliometrics({ libraryId: "../outside" }), { message: "params.libraryId: expected a library id (1 to 63 lowercase letters, digits or hyphens)" });
    // Make the named fixture unavailable without deleting anything: a manifest id mismatch.
    const manifest = join(fixture.labRoot, "library.json");
    writeFileSync(manifest, JSON.stringify({ id: "different", name: "Lab", createdAt: "2026-01-01" }));
    const check = unchanged(fixture), beforeEvents = events.length;
    for (const method of ["library.bibliometrics", "library.bibliometrics.works", "library.network"]) {
      for (const [libraryId, code, message] of [["unknown", "not_found", "unknown library: unknown"], ["lab-shared", "rejected", "the library is not available"]]) {
        const response = await raw(method, { libraryId, ...(method === "library.network" ? { kind: "citation" } : {}) });
        assert.deepEqual(response, { id: response.id, ok: false, error: { code, message } });
        check();
        assert.equal(events.length, beforeEvents);
      }
    }
  }));

test("public snapshot responses carry qualified refs, provider-specific counts and actual mixed assertion dates", () =>
  withDashboardHarness(async ({ fixture, call, events }) => {
    // Seed through admission: reuse record allocation, validation and cache invalidation.
    for (const [importId, sourceId, provider, asOf, citations] of [
      ["I-0002", "S-0001", "openalex", "2025-01-01", 100],
      ["I-0003", "S-0001", "openalex", "2026-01-01", 0],
      ["I-0004", "S-0001", "Repository / snapshots", "2026-01-01", 900],
      ["I-0005", "S-0002", "openalex", "2025-06-01", 9],
    ] as const) {
      const source = LibraryCatalog.open(fixture.thesisRoot).source(sourceId)!;
      const fields = { title: source.title, doi: source.externalIds.find(x => x.scheme === "doi")!.value, citations };
      const raw = JSON.stringify(fields);
      const admitted = await admitImport({ root: fixture.thesisRoot, importId, provider, format: "provider-json", adapterVersion: "test.v1", payloadHash: hashText(raw), entries: [{ position: 0, raw, rawHash: hashText(raw), fields, problems: [] }], state: loadLibraryState(fixture.thesisRoot), actor: { id: "test" }, ts: asOf });
      assert.ok(admitted.accepted, admitted.problems.join("; "));
    }
    const check = unchanged(fixture), beforeEvents = events.length;
    try {
      const response = await call("library.bibliometrics", { libraryId: "thesis", provider: "openalex" });
      assert.deepEqual(response.citations.rows, [
        { sourceId: "S-0002", qualifiedRef: "thesis:S-0002", title: "A discontinuous Galerkin scheme for conservation laws", count: 9, asOf: "2025-06-01", descriptorId: "D-0004" },
        { sourceId: "S-0001", qualifiedRef: "thesis:S-0001", title: "Adaptive mesh refinement for wave propagation", count: 0, asOf: "2026-01-01", descriptorId: "D-0002" },
      ]);
      assert.deepEqual(response.citations.dateRange, { from: "2025-06-01", to: "2026-01-01" });
      assert.equal(response.citations.missing, 10);
      assert.equal((await call("library.bibliometrics", { libraryId: "thesis", provider: "Repository / snapshots" })).citations.rows[0]!.count, 900);
      assert.notDeepEqual(validateResult("library.bibliometrics", { ...response, bogus: true }), []);
    } finally { check(); assert.equal(events.length, beforeEvents); }
  }));

test("service capacity guards reject rather than silently truncate models; venue KPI/coverage stay untruncated", () =>
  withDashboardHarness(async ({ fixture }) => {
    const original = LibraryCatalog.open(fixture.thesisRoot).state;
    let state: CatalogState = original;
    let reads = 0;
    const service = createBibliometricsService(() => { reads++; return { state, invalidRecords: 0 }; }, { dashboard, dashboardNetwork, dashboardWorks, selectDashboard, qualifyRef });
    assert.throws(() => service.works({ libraryId: "thesis", limit: 0 }), { message: "params.limit: expected an integer from 1 to 500" });
    assert.equal(reads, 0);
    state = { ...original, sources: Array(50_001).fill(original.sources[0]!) };
    assert.throws(() => service.bibliometrics({ libraryId: "thesis" }), { code: "rejected", message: "the library is too large for an interactive dashboard" });
    const sources = Array.from({ length: 1001 }, (_, i) => ({ ...original.sources[0]!, id: `S-${String(i + 1).padStart(4, "0")}` }));
    state = { ...original, sources };
    assert.throws(() => service.network({ libraryId: "thesis", kind: "citation" }), { code: "rejected", message: "network selection exceeds 1000 works; narrow the selection" });
    state = { ...state, sources: sources.slice(0, 1000) };
    assert.equal(service.network({ libraryId: "thesis", kind: "citation" }).network.coverage.denominator, 1000);
    state = { ...original, sources: [{ ...original.sources[0]!, title: "x".repeat(8 * 1024 * 1024) }] };
    assert.throws(() => service.works({ libraryId: "thesis" }), { code: "rejected", message: "the result is too large; narrow the selection or request a smaller page" });
    state = { ...original, sources: sources.slice(0, 110), versions: sources.slice(0, 110).map((s, i) => ({ ...original.versions[0]!, id: `V-${String(i + 1).padStart(4, "0")}`, sourceId: s.id, container: `Venue ${i}` })) };
    const summary = service.bibliometrics({ libraryId: "thesis" });
    assert.equal(summary.distinctVenues, 110);
    assert.equal(summary.byVenue.rows.length, 100);
    assert.equal(summary.byVenue.counted, 110);
    assert.equal(summary.byVenue.missing, 0);
    assert.match(summary.byVenue.note, /Top 100 rows; coverage is untruncated/);
    assert.deepEqual(original, LibraryCatalog.open(fixture.thesisRoot).state);
  }));
