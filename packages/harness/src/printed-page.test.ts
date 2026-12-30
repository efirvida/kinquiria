import assert from "node:assert/strict";
import { test } from "node:test";
import { pdfWithSigns } from "./pdf-signs-test-support.js";
import { firstPageOf, printedPages } from "./printed-page.js";

test("the numbers are read at the edges of the pages, and not in their text", async () => {
  const text = Array.from({ length: 12 }, (_, line) => `Line ${line} of the text`);
  const pdf = pdfWithSigns([211, 212, 213, 214].map((page) => [`Meshes ${page}`, ...text]));
  assert.deepEqual(
    [...(await printedPages(pdf, [1, 3, 9]))],
    [
      [1, "211"],
      [3, "213"],
    ],
  );
  assert.deepEqual([...(await printedPages(pdf, [3], 940))], [[3, null]]);
});

test("the first page is taken from a range, and never from the number of an article", () => {
  assert.equal(firstPageOf("1234–1245"), 1234);
  assert.equal(firstPageOf("61-68.e7"), 61);
  for (const other of [undefined, "", "104512", "e12-e20"])
    assert.equal(firstPageOf(other), undefined);
});
