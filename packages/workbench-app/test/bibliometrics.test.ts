import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { HREF, parseRoute } from "../src/renderer/route.ts";

type Bridge = Pick<WorkbenchBridge, "request" | "subscribe">;
/** The fake transports implement only the two methods the helpers call. */
const asBridge = (fake: object) => fake as unknown as Bridge;
const helpers = () => import("../src/renderer/views/library/bibliometrics.ts");

test("Bibliometrics has a distinct route; existing routes and unknown fallback are preserved", () => {
  assert.equal(parseRoute("#/library/bibliometrics"), "bibliometrics");
  assert.equal(HREF.bibliometrics, "#/library/bibliometrics");
  for (const [route, hash] of Object.entries(HREF)) assert.equal(parseRoute(hash), route);
  assert.equal(parseRoute("#unknown"), "library");
  assert.equal(parseRoute("#/discover/build-2"), "discover");
});

test("Selection uses actual IDs and enum kinds, never emits empty optional filters", async () => {
  const { selectionParams, kindLabel, activeLibrary } = await helpers();
  assert.deepEqual(
    selectionParams("thesis", {
      collection: "COL-0001",
      since: "2020",
      kind: "preprint",
      provider: "openalex",
    }),
    {
      libraryId: "thesis",
      collectionId: "COL-0001",
      yearFrom: 2020,
      workKind: "preprint",
      provider: "openalex",
    },
  );
  assert.deepEqual(
    selectionParams("thesis", { collection: "", since: "", kind: "", provider: "" }),
    { libraryId: "thesis" },
  );
  assert.equal(kindLabel("article"), "Journal article");
  assert.equal(kindLabel("preprint"), "Preprint");
  assert.equal(kindLabel("unknown"), "Unknown");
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

test("Inclusive period bounds are additive; old lower-only and library scope stay unchanged", async () => {
  const { selectionParams, EMPTY_FILTERS } = await helpers();
  assert.deepEqual(
    selectionParams("thesis", {
      ...EMPTY_FILTERS,
      since: "2017",
      until: "2021",
      collection: "COL-0001",
      provider: "openalex",
    }),
    {
      libraryId: "thesis",
      yearFrom: 2017,
      yearTo: 2021,
      collectionId: "COL-0001",
      provider: "openalex",
    },
  );
  assert.deepEqual(selectionParams("thesis", { ...EMPTY_FILTERS, since: "2020" }), {
    libraryId: "thesis",
    yearFrom: 2020,
  });
  assert.deepEqual(selectionParams("lab-shared", EMPTY_FILTERS), { libraryId: "lab-shared" });
});

test("Coverage explanation uses work coverage, including missing and empty selections without inventing zeros", async () => {
  const { coverageExplanation } = await helpers();
  assert.equal(
    coverageExplanation({ rows: [], counted: 3, missing: 2, note: "" }, 5),
    "In this selection, 3 of 5 works have a publication year. The year chart plots those 3; the other 2 cannot be placed on the timeline. They still count in the selection total. A gap in the chart is not proof that no work was published then.",
  );
  assert.equal(
    coverageExplanation({ rows: [], counted: 0, missing: 0, note: "" }, 0),
    "No works match these filters, so there is no metadata to count or year-chart pattern to interpret.",
  );
});

function transport(pages: object[], onPage?: (n: number, emit: (event: object) => void) => void) {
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
        assert.equal(method, "library.bibliometrics.works");
        params.push(p);
        onPage?.(calls, (event) => listener?.(event));
        const page = pages[calls++];
        if (page instanceof Error) throw page;
        return page;
      },
    },
  };
}
const page = (offset: number, nextOffset: number | null, rows: object[], total = 2) => ({
  libraryId: "thesis",
  invalidRecords: 0,
  offset,
  limit: 500,
  total,
  nextOffset,
  rows,
});

test("Selection export fetches every bounded page and preserves provenance, without mutating input", async () => {
  const { collectSelection } = await helpers();
  const t = transport([
    page(0, 1, [{ sourceId: "S-0001" }]),
    page(1, null, [{ sourceId: "S-0002" }]),
  ]);
  const params = { libraryId: "thesis", provider: "openalex" };
  const result = await collectSelection(asBridge(t.bridge), params, new AbortController().signal);
  assert.deepEqual(result.rows, [{ sourceId: "S-0001" }, { sourceId: "S-0002" }]);
  assert.deepEqual(t.params, [
    { ...params, offset: 0, limit: 500 },
    { ...params, offset: 1, limit: 500 },
  ]);
  assert.equal(result.total, 2);
  assert.equal(result.invalidRecords, 0);
  assert.deepEqual(params, { libraryId: "thesis", provider: "openalex" });
  assert.equal(t.disposed, true);
});

test("Bounded period export forwards both bounds to every page without changing library or provider", async () => {
  const { collectSelection } = await helpers();
  const t = transport([
    page(0, 1, [{ sourceId: "S-0001" }]),
    page(1, null, [{ sourceId: "S-0002" }]),
  ]);
  const params = { libraryId: "thesis", yearFrom: 2017, yearTo: 2021, provider: "openalex" };
  assert.equal(
    (await collectSelection(asBridge(t.bridge), params, new AbortController().signal)).rows.length,
    2,
  );
  assert.deepEqual(t.params, [
    { ...params, offset: 0, limit: 500 },
    { ...params, offset: 1, limit: 500 },
  ]);
  assert.equal(t.disposed, true);
});

test("Export handles empty selections, errors and cancellation, always unsubscribing", async () => {
  const { collectSelection } = await helpers();
  const empty = transport([page(0, null, [], 0)]);
  assert.deepEqual(
    (
      await collectSelection(
        asBridge(empty.bridge),
        { libraryId: "thesis" },
        new AbortController().signal,
      )
    ).rows,
    [],
  );
  assert.equal(empty.disposed, true);
  const failed = transport([new Error("read failed")]);
  await assert.rejects(
    collectSelection(
      asBridge(failed.bridge),
      { libraryId: "thesis" },
      new AbortController().signal,
    ),
    /read failed/,
  );
  assert.equal(failed.disposed, true);
  const controller = new AbortController();
  const cancelled = transport([page(0, 1, [{}])], () => controller.abort());
  await assert.rejects(
    collectSelection(asBridge(cancelled.bridge), { libraryId: "thesis" }, controller.signal),
    /cancelled/,
  );
  assert.equal(cancelled.params.length, 1);
  assert.equal(cancelled.disposed, true);
});

test("Cancelling export stops an unresolved transport read and immediately releases its event subscription", {
  timeout: 1000,
}, async () => {
  const { collectSelection } = await helpers();
  let disposed = false;
  const controller = new AbortController();
  const bridge = {
    subscribe() {
      return () => {
        disposed = true;
      };
    },
    request() {
      return new Promise(() => {});
    },
  };
  const pending = collectSelection(asBridge(bridge), { libraryId: "thesis" }, controller.signal);
  controller.abort();
  await assert.rejects(pending, /cancelled/);
  assert.equal(disposed, true);
});

test("Export refuses changed libraries and inconsistent pages rather than claiming a snapshot", async () => {
  const { collectSelection } = await helpers();
  for (const event of [
    { event: "library.changed", data: { libraryId: "thesis" } },
    { event: "project.changed", data: {} },
  ]) {
    const t = transport([page(0, 1, [{}])], (_, emit) => emit(event));
    await assert.rejects(
      collectSelection(asBridge(t.bridge), { libraryId: "thesis" }, new AbortController().signal),
      /changed during export/,
    );
    assert.equal(t.params.length, 1);
    assert.equal(t.disposed, true);
  }
  const other = transport([page(0, null, [{}], 1)], (_, emit) =>
    emit({ event: "library.changed", data: { libraryId: "other" } }),
  );
  assert.equal(
    (
      await collectSelection(
        asBridge(other.bridge),
        { libraryId: "thesis" },
        new AbortController().signal,
      )
    ).rows.length,
    1,
  );
  for (const pages of [
    [page(0, 0, [{}])],
    [page(0, 1, [{ sourceId: "S-0001" }]), page(1, null, [{ sourceId: "S-0001" }])],
    [page(0, 1, [{}]), page(1, null, [{}], 3)],
  ]) {
    const t = transport(pages);
    await assert.rejects(
      collectSelection(asBridge(t.bridge), { libraryId: "thesis" }, new AbortController().signal),
      /inconsistent/,
    );
    assert.equal(t.disposed, true);
  }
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
      /changed during export/,
    );
    assert.equal(t.params.length, 1);
    assert.equal(t.disposed, true);
  }
});
