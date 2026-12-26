import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { readProject, writeProject } from "@kinquiria/harness";
import {
  admitImport,
  type CatalogState,
  dashboard,
  dashboardNetwork,
  dashboardWorks,
  hashText,
  LibraryCatalog,
  loadLibraryState,
  qualifyRef,
  selectDashboard,
} from "@kinquiria/library";
import { createBibliometricsService } from "./bibliometrics.js";
import { createLibraryService } from "./library-service.js";
import { type MethodName, type Methods, validateResult, type WorkbenchEvent } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { fakePackages, withHarness } from "./test-support.js";

/** Reuse the public fixture, disabling watching so fixture setup cannot race event assertions. */
const withDashboardHarness = (run: Parameters<typeof withHarness>[0]) =>
  withHarness(async (h) => {
    await h.server.close();
    const server = createWorkbenchServer({
      projectDir: h.fixture.projectDir,
      registry: h.fixture.registry,
      watch: false,
      env: {},
      packages: fakePackages(),
      credentialsPath: join(h.fixture.dir, "no-credentials.json"),
    });
    const events: WorkbenchEvent[] = [];
    server.subscribe((e) => events.push(e));
    let id = 0;
    const raw = (method: string, params: unknown) =>
      server.handle({ id: `dashboard-${++id}`, method, params });
    const call = async <M extends MethodName>(
      method: M,
      params: Methods[M]["params"],
    ): Promise<Methods[M]["result"]> => {
      const response = await raw(method, params);
      assert.ok(response.ok, JSON.stringify(response));
      assert.deepEqual(validateResult(method, response.result), []);
      return response.result as Methods[M]["result"];
    };
    try {
      await run({ ...h, server, events, raw, call });
    } finally {
      await server.close();
    }
  });

/** Includes record bytes, counters, manifest, assets and directory names, not only the catalog projection. */
function tree(root: string): unknown {
  return readdirSync(root, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => [
      entry.name,
      entry.isDirectory() ? tree(join(root, entry.name)) : readFileSync(join(root, entry.name)),
    ]);
}
function unchanged(fixture: {
  thesisRoot: string;
  labRoot: string;
  projectDir: string;
  registry: string;
}) {
  const before = {
    libraries: [tree(fixture.thesisRoot), tree(fixture.labRoot)],
    yaml: readFileSync(layoutPath(fixture.projectDir, "projectFile")),
    registry: readFileSync(fixture.registry),
    catalogs: [fixture.thesisRoot, fixture.labRoot].map((root) =>
      LibraryCatalog.open(root).snapshot(),
    ),
  };
  return () =>
    assert.deepEqual(
      {
        libraries: [tree(fixture.thesisRoot), tree(fixture.labRoot)],
        yaml: readFileSync(layoutPath(fixture.projectDir, "projectFile")),
        registry: readFileSync(fixture.registry),
        catalogs: [fixture.thesisRoot, fixture.labRoot].map((root) =>
          LibraryCatalog.open(root).snapshot(),
        ),
      },
      before,
    );
}

test("project Bibliometrics RPC results reject missing aggregate fields", () => {
  for (const method of [
    "project.bibliometrics",
    "project.bibliometrics.works",
    "project.network",
  ] as const)
    assert.notDeepEqual(
      validateResult(method, {}),
      [],
      `${method} must validate its response schema`,
    );
});

test("project bibliometrics aggregates only ordered project libraries and attributes duplicate winners", () =>
  withDashboardHarness(async ({ call }) => {
    const result = await call("project.bibliometrics", {});
    assert.equal(result.selectedWorks, 16);
    assert.equal(result.selectionStatus, "complete");
    assert.deepEqual(
      result.libraries.map((x) => x.libraryId),
      ["thesis", "lab-shared"],
    );
    const works = await call("project.bibliometrics.works", { limit: 500 });
    assert.equal(works.total, 16);
    const duplicate = works.rows.find((row) => row.qualifiedRef === "thesis:S-0001");
    assert.equal(duplicate?.libraryId, "thesis");
    assert.equal(duplicate?.sourceId, "S-0001");
    assert.equal(duplicate?.qualifiedRef, "thesis:S-0001");
    const provenance = duplicate?.duplicateSources.find(
      (item) => item.libraryId === "lab-shared" && item.sourceId === "S-0001",
    );
    assert.deepEqual(
      provenance && [
        provenance.qualifiedRef,
        provenance.winnerLibraryId,
        provenance.winnerQualifiedRef,
      ],
      ["lab-shared:S-0001", "thesis", "thesis:S-0001"],
    );
  }));

test("project aggregate reads only YAML-selected libraries and reports unavailable entries safely", () =>
  withDashboardHarness(async ({ fixture, call, events }) => {
    const created = await call("library.create", {
      id: "registry-only",
      name: "Registry only",
      root: "libs/registry-only",
    });
    await call("library.register", { root: "libs/registry-only" });
    assert.equal(created.id, "registry-only");
    const project = defined(readProject(fixture.projectDir));
    writeProject(fixture.projectDir, {
      ...project,
      libraries: [
        defined(defined(project.libraries)[0]),
        { id: "ghost", root: "libs/ghost" },
        defined(defined(project.libraries)[1]),
      ],
    });
    const yamlBefore = readFileSync(layoutPath(fixture.projectDir, "projectFile"));
    const check = unchanged(fixture),
      beforeEvents = events.length;
    try {
      const summary = await call("project.bibliometrics", {});
      assert.equal(summary.selectedWorks, 16);
      assert.equal(summary.selectionStatus, "incomplete");
      assert.deepEqual(
        summary.libraries.map((x) => x.libraryId),
        ["thesis", "lab-shared"],
      );
      assert.ok(!summary.libraries.some((x) => x.libraryId === "registry-only"));
      assert.deepEqual(
        summary.omittedLibraries.map((x) => x.libraryId),
        ["ghost"],
      );
      assert.match(defined(summary.omittedLibraries[0]).reason, /unavailable|could not be read/i);
      assert.ok(!defined(summary.omittedLibraries[0]).reason.includes(fixture.dir));
      const works = await call("project.bibliometrics.works", { limit: 1 });
      assert.equal(works.selectionStatus, "incomplete");
      assert.deepEqual(
        works.omittedLibraries.map((x) => x.libraryId),
        ["ghost"],
      );
      const graph = await call("project.network", {
        kind: "citation",
        entity: "document",
        displayLimit: 1,
      });
      assert.equal(graph.selectionStatus, "incomplete");
      assert.deepEqual(
        graph.omittedLibraries.map((x) => x.libraryId),
        ["ghost"],
      );
    } finally {
      check();
      assert.deepEqual(readFileSync(layoutPath(fixture.projectDir, "projectFile")), yamlBefore);
      assert.equal(events.length, beforeEvents);
    }
  }));

test("the items to draw say their group, their mean year and their citations, and the network goes to VOSviewer", () =>
  withDashboardHarness(async ({ call }) => {
    const works = (await call("project.bibliometrics.works", { limit: 500 })).rows;
    const people = await call("project.network", { kind: "coauthorship", entity: "author" });
    assert.ok(people.visualization.items.length > 0);
    for (const item of people.visualization.items) {
      assert.ok((item.cluster ?? 0) >= 1, item.id);
      const years = works
        .filter((row) => row.authorIds.includes(item.id))
        .flatMap((row) => (row.year === undefined ? [] : [row.year]));
      assert.equal(
        item.meanYear,
        years.length === 0 ? undefined : years.reduce((a, b) => a + b, 0) / years.length,
        item.id,
      );
    }
    assert.equal(people.clustering.seed, 1);
    assert.deepEqual(
      (await call("project.network", { kind: "coauthorship", entity: "author" })).network,
      people.network,
    );
    const terms = await call("project.network", { kind: "term-cooccurrence", minOccurrences: 2 });
    const term = terms.visualization.items[0];
    assert.ok(term !== undefined && term.weight >= 2);
    const using = await call("project.bibliometrics.works", { dimension: "term", key: term.id });
    assert.equal(using.total, term.weight);
    const cited = await call("project.network", { kind: "citation" });
    for (const item of cited.visualization.items)
      assert.equal(
        item.meanCitations,
        works.find((row) => row.qualifiedRef === item.qualifiedRef)?.citation?.count,
        item.id,
      );
    const file = JSON.parse((await call("project.network.vosviewer", { kind: "citation" })).text);
    assert.equal(file.network.items.length, cited.network.items.length);
    assert.equal(file.network.links.length, cited.network.links.length);
    assert.equal(file.config.description, cited.network.description);
  }));

test("project pagination is global and equal local collection ids remain library-scoped", () =>
  withDashboardHarness(async ({ fixture, call }) => {
    const all = await call("project.bibliometrics.works", { limit: 500 });
    const pages = [];
    for (let offset = 0; offset < all.total; offset += 5) {
      const page = await call("project.bibliometrics.works", { offset, limit: 5 });
      assert.equal(page.total, all.total);
      pages.push(...page.rows);
    }
    assert.deepEqual(
      pages.map((row) => row.qualifiedRef),
      all.rows.map((row) => row.qualifiedRef),
    );
    assert.equal(new Set(pages.map((row) => row.qualifiedRef)).size, all.total);

    const withSharedCollection = (state: CatalogState): CatalogState => ({
      ...state,
      sources: state.sources.map((source) => ({ ...source, collectionIds: ["C-0099"] })),
    });
    const states = [
      {
        libraryId: "thesis",
        state: withSharedCollection(LibraryCatalog.open(fixture.thesisRoot).state),
      },
      {
        libraryId: "lab-shared",
        state: withSharedCollection(LibraryCatalog.open(fixture.labRoot).state),
      },
    ];
    const analytics = createBibliometricsService(
      (id) => {
        const entry = states.find((item) => item.libraryId === id);
        if (!entry) throw new Error("unknown library");
        return { state: entry.state, invalidRecords: 0 };
      },
      { dashboard, dashboardNetwork, dashboardWorks, selectDashboard, qualifyRef },
      () =>
        states.map((item) => ({
          libraryId: item.libraryId,
          read: () => ({ state: item.state, invalidRecords: 0 }),
        })),
    );
    const thesis = analytics.projectWorks({ collectionId: "thesis::C-0099", limit: 500 });
    const lab = analytics.projectWorks({ collectionId: "lab-shared::C-0099", limit: 500 });
    assert.deepEqual(validateResult("project.bibliometrics.works", thesis), []);
    assert.deepEqual(validateResult("project.bibliometrics.works", lab), []);
    assert.equal(thesis.total, 12);
    assert.equal(lab.total, 4);
    assert.ok(thesis.rows.every((row) => row.qualifiedRef.startsWith("thesis:")));
    assert.ok(lab.rows.every((row) => row.qualifiedRef.startsWith("lab-shared:")));
  }));

test("project document networks keep node attribution joinable from every link endpoint", () =>
  withDashboardHarness(async ({ call }) => {
    const result = await call("project.network", {
      kind: "citation",
      entity: "document",
      displayLimit: 200,
    });
    const ids = new Set(result.network.items.map((item) => item.id));
    for (const edge of result.network.links) {
      assert.ok(ids.has(edge.source), `missing source node ${edge.source}`);
      assert.ok(ids.has(edge.target), `missing target node ${edge.target}`);
    }
    for (const node of [...result.network.items, ...result.visualization.items]) {
      if (!node.id.includes("::S-")) continue;
      assert.ok(node.libraryId);
      assert.ok(node.sourceId);
      assert.equal(node.qualifiedRef, `${node.libraryId}:${node.sourceId}`);
    }
    const provenance = new Map(result.attribution.map((item) => [item.mergedId, item]));
    const winner = provenance.get("thesis::S-0001");
    assert.deepEqual(winner && [winner.libraryId, winner.sourceId, winner.qualifiedRef], [
      "thesis",
      "S-0001",
      "thesis:S-0001",
    ]);
    const duplicate = result.attribution.find(
      (item) =>
        item.kind === "duplicate" && item.libraryId === "lab-shared" && item.sourceId === "S-0001",
    );
    assert.deepEqual(
      duplicate && [
        duplicate.qualifiedRef,
        duplicate.winnerLibraryId,
        duplicate.winnerQualifiedRef,
      ],
      ["lab-shared:S-0001", "thesis", "thesis:S-0001"],
    );
  }));

test("project dashboard rejects a catalog that exceeds the aggregate interactive capacity", () =>
  withDashboardHarness(async ({ fixture }) => {
    const base = LibraryCatalog.open(fixture.thesisRoot).state;
    const template = defined(base.sources[0]);
    const largeState: CatalogState = {
      ...base,
      sources: Array.from({ length: 50_001 }, (_, index) => ({
        ...template,
        id: `S-${index + 1}`,
        externalIds: [],
      })),
    };
    const analytics = createBibliometricsService(
      () => ({ state: largeState, invalidRecords: 0 }),
      { dashboard, dashboardNetwork, dashboardWorks, selectDashboard, qualifyRef },
      () => [{ libraryId: "thesis", read: () => ({ state: largeState, invalidRecords: 0 }) }],
    );
    assert.throws(
      () => analytics.projectSummary({}),
      /project is too large for an interactive dashboard/,
    );
  }));

test("project aggregate params reject unqualified collections, partial dimensions and inapplicable network entities before reading project config", () =>
  withDashboardHarness(async ({ fixture, raw, events }) => {
    writeFileSync(layoutPath(fixture.projectDir, "projectFile"), "schema: [broken\\n");
    const check = unchanged(fixture),
      beforeEvents = events.length;
    const cases: readonly [string, unknown, string][] = [
      ["project.bibliometrics", { libraryId: "thesis" }, "params.libraryId: unknown field"],
      ["project.bibliometrics", { root: "/outside" }, "params.root: unknown field"],
      [
        "project.bibliometrics",
        { collectionId: "C-0001" },
        "params.collectionId: expected a library-qualified collection id",
      ],
      [
        "project.bibliometrics.works",
        { dimension: "author" },
        "params.dimension: dimension and key must be supplied together",
      ],
      [
        "project.network",
        { kind: "citation", entity: "country" },
        "params.entity: not applicable to this network kind",
      ],
    ];
    for (const [method, params, message] of cases) {
      const response = await raw(method, params);
      assert.deepEqual(response, {
        id: response.id,
        ok: false,
        error: { code: "invalid_params", message },
      });
      check();
      assert.equal(events.length, beforeEvents);
    }
  }));

test("dashboard RPC scopes one library, validates all result shapes and preserves bytes/counters/events on reads", () =>
  withDashboardHarness(async ({ fixture, call, events }) => {
    const check = unchanged(fixture),
      beforeEvents = events.length;
    try {
      const result = await call("library.bibliometrics", { libraryId: "thesis" });
      assert.equal(result.selectedWorks, 12);
      assert.equal(result.libraryId, "thesis");
      assert.equal(result.byYear.counted, 11);
      assert.equal(result.byYear.missing, 1);
      assert.equal(result.invalidRecords, 0);
      assert.deepEqual(result.citations, {
        provider: null,
        counted: 0,
        missing: 12,
        dateRange: null,
        rows: [],
        truncated: false,
        distribution: ["0", "1–9", "10–49", "50–99", "100+"].map((key) => ({ key, count: 0 })),
        note: "Latest valid citation assertion per source from one provider; missing is not zero. Dates are per assertion, not a time series. Providers are never summed.",
      });
      assert.equal(
        (await call("library.bibliometrics", { libraryId: "lab-shared" })).selectedWorks,
        6,
      );
      const works = await call("library.bibliometrics.works", {
        libraryId: "lab-shared",
        limit: 1,
      });
      assert.equal(works.total, 6);
      assert.equal(works.nextOffset, 1);
      assert.equal(defined(works.rows[0]).qualifiedRef, "lab-shared:S-0001");
      assert.equal(defined(works.rows[0]).year, 2020); // Thesis has the same source id, but 2019.
      assert.equal(
        (
          await call("library.bibliometrics.works", {
            libraryId: "thesis",
            yearFrom: 2020,
            yearTo: 2020,
          })
        ).total,
        1,
      );
      assert.equal(
        (await call("library.bibliometrics", { libraryId: "thesis", collectionId: "C-9999" }))
          .selectedWorks,
        0,
      );
      for (const kind of [
        "coauthorship",
        "keyword-cooccurrence",
        "citation",
        "cocitation",
        "bibliographic-coupling",
      ] as const) {
        const graph = await call("library.network", { libraryId: "thesis", kind, displayLimit: 1 });
        assert.equal(graph.network.kind, kind);
        assert.equal(graph.network.coverage.denominator, 12);
        assert.ok(graph.visualization.items.length <= 1);
      }
      // PRESERVE: existing source queries still support the cross-library path, and exact library scope.
      assert.equal((await call("library.sources", {})).total, 18);
      assert.equal((await call("library.sources", { libraryId: "thesis" })).total, 12);
      assert.equal(
        (await call("library.source", { qualifiedRef: "lab-shared:S-0001" })).metadata.year,
        2020,
      );
    } finally {
      check();
      assert.equal(events.length, beforeEvents);
    }
  }));

test("malformed dashboard params return exact errors before attempting library resolution, without any mutation", () =>
  withDashboardHarness(async ({ fixture, raw, events }) => {
    // A read of this deliberately corrupt fixture registry would fail. Invalid params must fail earlier.
    writeFileSync(fixture.registry, "not JSON\n");
    const check = unchanged(fixture),
      beforeEvents = events.length;
    const cases: readonly [string, unknown, string][] = [
      ["library.bibliometrics", {}, "params.libraryId: required"],
      [
        "library.bibliometrics",
        { libraryId: "../outside" },
        "params.libraryId: expected a library id (1 to 63 lowercase letters, digits or hyphens)",
      ],
      [
        "library.bibliometrics",
        { libraryId: "a".repeat(64) },
        "params.libraryId: expected a library id (1 to 63 lowercase letters, digits or hyphens)",
      ],
      [
        "library.bibliometrics",
        { libraryId: "thesis", root: "/outside" },
        "params.root: unknown field",
      ],
      [
        "library.bibliometrics",
        { libraryId: "thesis", collectionId: "../../outside" },
        "params.collectionId: expected a collection record id",
      ],
      [
        "library.bibliometrics",
        { libraryId: "thesis", yearFrom: 2021, yearTo: 2020 },
        "params.yearFrom: must not exceed yearTo",
      ],
      [
        "library.bibliometrics",
        { libraryId: "thesis", yearFrom: -1 },
        "params.yearFrom: expected an integer from 0 to 9999",
      ],
      [
        "library.bibliometrics",
        { libraryId: "thesis", yearTo: 10000 },
        "params.yearTo: expected an integer from 0 to 9999",
      ],
      [
        "library.bibliometrics",
        { libraryId: "thesis", yearFrom: 2019.5 },
        "params.yearFrom: expected an integer from 0 to 9999",
      ],
      [
        "library.bibliometrics",
        { libraryId: "thesis", workKind: "report" },
        "params.workKind: expected one of article, preprint, book, chapter, dataset, software, other, unknown",
      ],
      [
        "library.bibliometrics",
        { libraryId: "thesis", provider: "" },
        "params.provider: expected a provider id (1 to 100 printable characters, without surrounding whitespace)",
      ],
      [
        "library.bibliometrics.works",
        { libraryId: "thesis", dimension: "author" },
        "params.dimension: dimension and key must be supplied together",
      ],
      [
        "library.bibliometrics.works",
        { libraryId: "thesis", offset: -1 },
        "params.offset: expected an integer from 0 to 1000000",
      ],
      [
        "library.bibliometrics.works",
        { libraryId: "thesis", limit: 501 },
        "params.limit: expected an integer from 1 to 500",
      ],
      [
        "library.network",
        { libraryId: "thesis", kind: "clusters" },
        "params.kind: expected one of coauthorship, keyword-cooccurrence, term-cooccurrence, citation, cocitation, bibliographic-coupling",
      ],
      [
        "library.network",
        { libraryId: "thesis", kind: "citation", entity: "country" },
        "params.entity: not applicable to this network kind",
      ],
      [
        "library.network",
        { libraryId: "thesis", kind: "keyword-cooccurrence", entity: "author" },
        "params.entity: not applicable to this network kind",
      ],
      [
        "library.network",
        { libraryId: "thesis", kind: "citation", counting: "weighted" },
        "params.counting: expected one of full, fractional",
      ],
      [
        "library.network",
        { libraryId: "thesis", kind: "citation", minOccurrences: NaN },
        "params.minOccurrences: expected a number from 0 to 1000000",
      ],
      [
        "library.network",
        { libraryId: "thesis", kind: "citation", minLinkStrength: Infinity },
        "params.minLinkStrength: expected a number from 0 to 1000000",
      ],
      [
        "library.network",
        { libraryId: "thesis", kind: "citation", displayLimit: 201 },
        "params.displayLimit: expected an integer from 1 to 200",
      ],
    ];
    for (const [method, params, message] of cases) {
      const response = await raw(method, params);
      assert.deepEqual(response, {
        id: response.id,
        ok: false,
        error: { code: "invalid_params", message },
      });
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
    assert.deepEqual(
      (await call("library.network", { libraryId: "empty", kind: "citation" })).network.items,
      [],
    );
    const service = createLibraryService({
      projectDir: fixture.projectDir,
      registry: fixture.registry,
      defaultLibraryRoot: layoutRelative("defaultLibrary"),
      libraryHome: join(fixture.dir, "user-data", "libraries"),
      now: () => new Date("2026-01-01"),
      changed: () => assert.fail("read-only operation emitted changed"),
    });
    assert.throws(() => service.bibliometrics({ libraryId: "../outside" }), {
      message:
        "params.libraryId: expected a library id (1 to 63 lowercase letters, digits or hyphens)",
    });
    // Make the named fixture unavailable without deleting anything: a manifest id mismatch.
    const manifest = join(fixture.labRoot, "library.json");
    writeFileSync(
      manifest,
      JSON.stringify({ id: "different", name: "Lab", createdAt: "2026-01-01" }),
    );
    const check = unchanged(fixture),
      beforeEvents = events.length;
    for (const method of [
      "library.bibliometrics",
      "library.bibliometrics.works",
      "library.network",
    ]) {
      for (const [libraryId, code, message] of [
        ["unknown", "not_found", "unknown library: unknown"],
        ["lab-shared", "rejected", "the library is not available"],
      ] as const) {
        const response = await raw(method, {
          libraryId,
          ...(method === "library.network" ? { kind: "citation" } : {}),
        });
        assert.equal(response.ok, false);
        if (response.ok) continue;
        assert.equal(response.error.code, code);
        assert.equal(response.error.message, message);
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
      const source = defined(LibraryCatalog.open(fixture.thesisRoot).source(sourceId));
      const fields = {
        title: source.title,
        doi: defined(source.externalIds.find((x) => x.scheme === "doi")).value,
        citations,
      };
      const raw = JSON.stringify(fields);
      const admitted = await admitImport({
        root: fixture.thesisRoot,
        importId,
        provider,
        format: "provider-json",
        adapterVersion: "test.v1",
        payloadHash: hashText(raw),
        entries: [{ position: 0, raw, rawHash: hashText(raw), fields, problems: [] }],
        state: loadLibraryState(fixture.thesisRoot),
        actor: { id: "test" },
        ts: asOf,
      });
      assert.ok(admitted.accepted, admitted.problems.join("; "));
    }
    const check = unchanged(fixture),
      beforeEvents = events.length;
    try {
      const response = await call("library.bibliometrics", {
        libraryId: "thesis",
        provider: "openalex",
      });
      assert.deepEqual(response.citations.rows, [
        {
          sourceId: "S-0002",
          qualifiedRef: "thesis:S-0002",
          title: "A discontinuous Galerkin scheme for conservation laws",
          count: 9,
          year: 2020,
          asOf: "2025-06-01",
          descriptorId: "D-0004",
        },
        {
          sourceId: "S-0001",
          qualifiedRef: "thesis:S-0001",
          title: "Adaptive mesh refinement for wave propagation",
          count: 0,
          year: 2019,
          asOf: "2026-01-01",
          descriptorId: "D-0002",
        },
      ]);
      assert.deepEqual(response.citations.dateRange, { from: "2025-06-01", to: "2026-01-01" });
      assert.equal(response.citations.missing, 10);
      const snapshots = await call("library.bibliometrics", {
        libraryId: "thesis",
        provider: "Repository / snapshots",
      });
      assert.equal(defined(snapshots.citations.rows[0]).count, 900);
      assert.notDeepEqual(
        validateResult("library.bibliometrics", { ...response, bogus: true }),
        [],
      );
    } finally {
      check();
      assert.equal(events.length, beforeEvents);
    }
  }));

test("service capacity guards reject rather than silently truncate models; venue KPI/coverage stay untruncated", () =>
  withDashboardHarness(async ({ fixture }) => {
    const original = LibraryCatalog.open(fixture.thesisRoot).state;
    let state: CatalogState = original;
    let reads = 0;
    const service = createBibliometricsService(
      () => {
        reads++;
        return { state, invalidRecords: 0 };
      },
      { dashboard, dashboardNetwork, dashboardWorks, selectDashboard, qualifyRef },
    );
    assert.throws(() => service.works({ libraryId: "thesis", limit: 0 }), {
      message: "params.limit: expected an integer from 1 to 500",
    });
    assert.equal(reads, 0);
    state = { ...original, sources: Array(50_001).fill(defined(original.sources[0])) };
    assert.throws(() => service.bibliometrics({ libraryId: "thesis" }), {
      code: "rejected",
      message: "the library is too large for an interactive dashboard",
    });
    const sources = Array.from({ length: 1001 }, (_, i) => ({
      ...defined(original.sources[0]),
      id: `S-${String(i + 1).padStart(4, "0")}`,
    }));
    state = { ...original, sources };
    assert.throws(() => service.network({ libraryId: "thesis", kind: "citation" }), {
      code: "rejected",
      message: "A network is drawn from at most 1000 works. Choose a period or a kind in Filters.",
    });
    state = { ...state, sources: sources.slice(0, 1000) };
    assert.equal(
      service.network({ libraryId: "thesis", kind: "citation" }).network.coverage.denominator,
      1000,
    );
    state = {
      ...original,
      sources: [{ ...defined(original.sources[0]), title: "x".repeat(8 * 1024 * 1024) }],
    };
    assert.throws(() => service.works({ libraryId: "thesis" }), {
      code: "rejected",
      message: "the result is too large; narrow the selection or request a smaller page",
    });
    state = {
      ...original,
      sources: sources.slice(0, 110),
      versions: sources.slice(0, 110).map((s, i) => ({
        ...defined(original.versions[0]),
        id: `V-${String(i + 1).padStart(4, "0")}`,
        sourceId: s.id,
        container: `Venue ${i}`,
      })),
    };
    const summary = service.bibliometrics({ libraryId: "thesis" });
    assert.equal(summary.distinctVenues, 110);
    assert.equal(summary.byVenue.rows.length, 100);
    assert.equal(summary.byVenue.counted, 110);
    assert.equal(summary.byVenue.missing, 0);
    assert.match(summary.byVenue.note, /Top 100 rows; coverage is untruncated/);
    assert.deepEqual(original, LibraryCatalog.open(fixture.thesisRoot).state);
  }));

function defined<T>(value: T | null | undefined): NonNullable<T> {
  assert.ok(value !== undefined && value !== null);
  return value;
}
