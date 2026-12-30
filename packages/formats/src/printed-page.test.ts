import assert from "node:assert/strict";
import { test } from "node:test";
import { type PageEdges, printedPage } from "./printed-page.js";

/** The pages of a PDF, each with the lines at its top and its foot. */
const pages = (count: number, lines: (page: number) => string[]): PageEdges[] =>
  Array.from({ length: count }, (_, at) => ({ page: at + 1, lines: lines(at + 1) }));
const all = (edges: readonly PageEdges[], known?: Parameters<typeof printedPage>[2]) =>
  edges.map(({ page }) => printedPage(edges, page, known));

test("a page of an article has the number of its volume, also the first one, which prints none", () => {
  const edges = pages(6, (page) => [
    "Journal of Meshes 131 (2020)",
    ...(page === 1
      ? []
      : [page % 2 === 0 ? `${1233 + page} A. Lovelace` : `Meshes ${1233 + page}`]),
  ]);
  assert.deepEqual(all(edges), ["1234", "1235", "1236", "1237", "1238", "1239"]);
});

test("the count of a file gives way to the number of the volume", () => {
  const edges = pages(5, (page) => [`Page ${page} of 5`, String(87 + page)]);
  assert.deepEqual(all(edges), ["88", "89", "90", "91", "92"]);
  assert.equal(
    printedPage(
      pages(5, (page) => [`Page ${page} of 5`]),
      3,
    ),
    "3",
  );
});

test("what goes before the work, or after it, has no number of the work", () => {
  const edges = pages(12, (page) => (page === 1 || page > 8 ? ["Supplement"] : [`${page + 98}`]));
  assert.deepEqual(all(edges, { first: 100 }), [
    null,
    ...["100", "101", "102", "103", "104", "105", "106"],
    ...[null, null, null, null],
  ]);
});

test("the pages of the manuscript of the author are not those of the journal", () => {
  const edges = pages(6, (page) => [`Author manuscript, page ${page}`]);
  assert.equal(printedPage(edges, 3, { first: 940 }), null);
  assert.equal(printedPage(edges, 3), "3");
});

test("a thesis: Roman numbers, then the others; and the letter of a supplement", () => {
  const roman = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii"];
  const edges = pages(16, (page) => [roman[page - 1] ?? String(page - 8)]);
  assert.deepEqual(all(edges), [...roman, "1", "2", "3", "4", "5", "6", "7", "8"]);
  assert.equal(
    printedPage(
      pages(4, (page) => [`e${page + 4}`]),
      2,
    ),
    "e6",
  );
});

test("nothing is said without pages that agree", () => {
  // A year, the row of a table, a DOI and a number that does not go up by one.
  const edges = pages(6, (page) => [
    "2020",
    `${page} ${page + 1} ${page + 2} ${page + 3} ${page + 4}`,
    `doi:10.1000/${page}`,
    `Table ${page * 2}`,
  ]);
  assert.deepEqual(all(edges), Array(6).fill(undefined));
  assert.equal(
    printedPage(
      pages(1, () => ["7"]),
      1,
    ),
    undefined,
  );
});

test("figures and tables one to a page at the end are not pages, with the number of the page or without it", () => {
  const both = pages(27, (page) => [String(page), ...(page > 20 ? [`Figure ${page - 20}`] : [])]);
  assert.equal(printedPage(both, 26), "26");
  assert.equal(printedPage(both, 27), "27");
  const volume = pages(12, (page) => [
    String(page + 100),
    ...(page > 6 ? [`Tabla ${page - 6}`] : []),
  ]);
  assert.equal(printedPage(volume, 12), "112");
  const bare = pages(27, (page) => [page > 20 ? `Fig. ${page - 20}` : String(page)]);
  assert.equal(printedPage(bare, 27), undefined);
});
