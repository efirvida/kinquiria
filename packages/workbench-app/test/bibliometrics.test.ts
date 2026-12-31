import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { HREF, parseRoute } from "../src/renderer/route.ts";

type Bridge = Pick<WorkbenchBridge, "request" | "subscribe">;
/** The fake transports implement only the two methods the helpers call. */
const asBridge = (fake: object) => fake as unknown as Bridge;
const helpers = () => import("../src/renderer/views/library/bibliometrics-data.ts");

test("Bibliometrics has a distinct route; existing routes and unknown fallback are preserved", () => {
  assert.equal(parseRoute("#/library/bibliometrics"), "bibliometrics");
  assert.equal(HREF.bibliometrics, "#/library/bibliometrics");
  for (const [route, hash] of Object.entries(HREF)) assert.equal(parseRoute(hash), route);
  assert.equal(parseRoute("#unknown"), "files");
  assert.equal(parseRoute("#/discover/build-2"), "discover");
});

test("Filters are sent only when they are set, a period with both its years", async () => {
  const { projectSelectionParams, filtersOn, EMPTY_FILTERS } = await helpers();
  assert.deepEqual(projectSelectionParams(EMPTY_FILTERS), {});
  assert.equal(filtersOn(EMPTY_FILTERS), 0);
  const filters = { ...EMPTY_FILTERS, since: "2017", until: "2021", kind: "preprint" };
  assert.deepEqual(projectSelectionParams(filters), {
    yearFrom: 2017,
    yearTo: 2021,
    workKind: "preprint",
  });
  assert.equal(filtersOn(filters), 2);
  // The provider is the source of the counts, not a filter.
  assert.equal(filtersOn({ ...EMPTY_FILTERS, provider: "crossref" }), 0);
});

test("Kinds, countries, providers and dates are written for a person", async () => {
  const { kindLabel, countryName, providerName, countedOn, activeLibrary } = await helpers();
  assert.equal(kindLabel("article"), "Journal article");
  assert.equal(kindLabel("unknown"), "Unknown");
  assert.equal(kindLabel("poster"), "poster");
  assert.equal(countryName({ key: "ES", label: "Spain" }), "Spain");
  assert.equal(
    countryName({ key: "ZZ", label: "Country name unavailable" }),
    "Country name unavailable",
  );
  assert.equal(countryName({ key: "Ruritania" }), "Ruritania");
  assert.equal(providerName("openalex"), "OpenAlex");
  assert.equal(providerName("other"), "other");
  assert.equal(countedOn(null), "");
  assert.equal(countedOn({ from: "2026-10-24T10:00:00Z", to: "2026-10-24" }), "2026-10-24");
  assert.equal(countedOn({ from: "2026-10-01", to: "2026-10-24" }), "2026-10-01 – 2026-10-24");
  const path = [
    { id: "missing", status: "missing" },
    { id: "first", status: "ok" },
    { id: "second", status: "ok" },
  ];
  assert.equal(activeLibrary(path, null)?.id, "first");
  assert.equal(activeLibrary(path, "second")?.id, "second");
  assert.equal(activeLibrary(path, "missing")?.id, "missing");
  assert.equal(activeLibrary([], null), undefined);
});

test("Five-year periods are consecutive inclusive windows anchored to the latest held year", async () => {
  const { fiveYearPeriods } = await helpers();
  const years = [2026, 2013, 2021, 2026];
  assert.deepEqual(fiveYearPeriods(years), [
    { from: 2022, to: 2026 },
    { from: 2017, to: 2021 },
    { from: 2012, to: 2016 },
  ]);
  assert.deepEqual(years, [2026, 2013, 2021, 2026]);
  assert.deepEqual(fiveYearPeriods([1990, 2000]), [
    { from: 1996, to: 2000 },
    { from: 1991, to: 1995 },
    { from: 1986, to: 1990 },
  ]);
  assert.deepEqual(fiveYearPeriods([2024]), [{ from: 2020, to: 2024 }]);
  assert.deepEqual(fiveYearPeriods([]), []);
});

test("the chart of the years has those with no work too", async () => {
  const { everyYear } = await helpers();
  const row = (key: string, count: number) => ({ key, label: key, count });
  assert.deepEqual(everyYear([row("2018", 4), row("2015", 2)]), [
    row("2015", 2),
    row("2016", 0),
    row("2017", 0),
    row("2018", 4),
  ]);
  assert.deepEqual(everyYear([]), []);
});

function projectTransport(
  pages: object[],
  onPage?: (n: number, emit: (event: object) => void) => void,
) {
  let listener: ((event: unknown) => void) | undefined;
  let calls = 0,
    disposed = false;
  const params: object[] = [];
  return {
    get disposed() {
      return disposed;
    },
    params,
    bridge: {
      subscribe(fn: (event: unknown) => void) {
        listener = fn;
        return () => {
          disposed = true;
          listener = undefined;
        };
      },
      async request(method: string, p: object) {
        assert.equal(method, "project.bibliometrics.works");
        params.push(p);
        onPage?.(calls, (event) => listener?.(event));
        const result = pages[calls++];
        if (result instanceof Error) throw result;
        return result;
      },
    },
  };
}
const projectPage = (offset: number, nextOffset: number | null, rows: object[], total = 2) => ({
  offset,
  limit: 500,
  total,
  nextOffset,
  selectionStatus: "incomplete",
  libraries: [{ libraryId: "thesis" }, { libraryId: "lab-shared" }],
  omittedLibraries: [{ libraryId: "ghost", reason: "unavailable" }],
  rows,
});

test("Project export globally pages winner rows with qualified filters and duplicate provenance", async () => {
  const { collectProjectSelection, projectSelectionParams, EMPTY_FILTERS } = await helpers();
  const winner = {
    qualifiedRef: "thesis:S-0001",
    libraryId: "thesis",
    duplicateSources: [{ libraryId: "lab-shared", qualifiedRef: "lab-shared:S-0099" }],
  };
  const second = {
    qualifiedRef: "lab-shared:S-0002",
    libraryId: "lab-shared",
    duplicateSources: [],
  };
  const t = projectTransport([projectPage(0, 1, [winner]), projectPage(1, null, [second])]);
  const filters = {
    ...EMPTY_FILTERS,
    collection: "lab-shared::C-0001",
    since: "2017",
    until: "2021",
    provider: "openalex",
  };
  const params = projectSelectionParams(filters);
  const result = await collectProjectSelection(
    asBridge(t.bridge),
    params,
    ["thesis", "lab-shared", "ghost"],
    new AbortController().signal,
  );
  assert.deepEqual(params, {
    collectionId: "lab-shared::C-0001",
    yearFrom: 2017,
    yearTo: 2021,
    provider: "openalex",
  });
  assert.deepEqual(t.params, [
    { ...params, offset: 0, limit: 500 },
    { ...params, offset: 1, limit: 500 },
  ]);
  assert.equal(result.total, 2);
  assert.equal(result.selectionStatus, "incomplete");
  assert.deepEqual(result.libraries, [{ libraryId: "thesis" }, { libraryId: "lab-shared" }]);
  assert.deepEqual(result.omittedLibraries, [{ libraryId: "ghost", reason: "unavailable" }]);
  assert.deepEqual(result.rows, [winner, second]);
  assert.equal(t.disposed, true);
});

test("Project export ignores unselected-library changes and refuses selected or project changes", async () => {
  const { collectProjectSelection } = await helpers();
  const unrelated = projectTransport([projectPage(0, null, [], 0)], (_, emit) =>
    emit({ event: "library.changed", data: { libraryId: "registry-only" } }),
  );
  assert.equal(
    (
      await collectProjectSelection(
        asBridge(unrelated.bridge),
        {},
        ["thesis", "lab-shared"],
        new AbortController().signal,
      )
    ).total,
    0,
  );
  assert.equal(unrelated.disposed, true);
  for (const event of [
    { event: "library.changed", data: { libraryId: "lab-shared" } },
    { event: "project.changed", data: {} },
  ]) {
    const t = projectTransport([projectPage(0, null, [], 0)], (_, emit) => emit(event));
    await assert.rejects(
      collectProjectSelection(
        asBridge(t.bridge),
        {},
        ["thesis", "lab-shared"],
        new AbortController().signal,
      ),
      /changed during the export/,
    );
    assert.equal(t.params.length, 1);
    assert.equal(t.disposed, true);
  }
});
