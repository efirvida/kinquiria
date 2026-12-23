import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHOSEN,
  COLUMNS,
  DEFAULT_COLUMNS,
  DEFAULT_SORT,
  filterCount,
  filterParams,
  NO_FILTERS,
  nextSort,
  tableWidth,
} from "../src/renderer/views/library/reference-filters.ts";

test("only the filters that are set are asked, and a year once it has four digits", () => {
  assert.deepEqual(filterParams(NO_FILTERS, ["fatigue"]), {});
  assert.deepEqual(filterParams({ ...NO_FILTERS, from: "201", to: "2020" }, []), { yearTo: 2020 });
  assert.deepEqual(
    filterParams(
      { ...NO_FILTERS, keyword: CHOSEN, theme: "thesis/T-1", claims: true, notEnriched: true },
      ["fatigue", "joint"],
    ),
    {
      keywords: ["fatigue", "joint"],
      theme: { libraryId: "thesis", themeId: "T-1" },
      usedInClaim: true,
      notEnriched: true,
    },
  );
});

test("the two years count as one filter", () => {
  assert.equal(filterCount(NO_FILTERS), 0);
  assert.equal(filterCount({ ...NO_FILTERS, from: "2010", to: "2020", retracted: true }), 2);
});

test("the column that orders the table turns round; a new one starts with what a person looks for", () => {
  assert.deepEqual(nextSort(DEFAULT_SORT, "year"), { by: "year", order: "asc" });
  assert.deepEqual(nextSort(DEFAULT_SORT, "citedBy"), { by: "citedBy", order: "desc" });
  assert.deepEqual(nextSort(DEFAULT_SORT, "title"), { by: "title", order: "asc" });
});

test("the title is the widest column of the default table and keeps its width when more are shown", () => {
  const others = COLUMNS.filter(({ id }) => DEFAULT_COLUMNS.includes(id)).map(({ width }) => width);
  const title = tableWidth(DEFAULT_COLUMNS) - others.reduce((sum, width) => sum + width, 0);
  assert.ok(title > Math.max(...others));
  const all = COLUMNS.reduce((sum, { width }) => sum + width, 0);
  assert.equal(tableWidth(COLUMNS.map(({ id }) => id)) - all, title);
});
