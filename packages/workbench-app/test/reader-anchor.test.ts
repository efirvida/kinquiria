import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildPageText,
  excerpt,
  findMatches,
  indexOfPoint,
  itemAt,
  pageRects,
  selectionRange,
  shortName,
  wholeLines,
} from "../src/renderer/pdf/anchor.ts";

const items = [
  { str: "Under spectrum B the " },
  { str: "mean life to failure", hasEOL: true },
  { str: "of adhesive T1 was 231 400 cycles." },
];
const page = buildPageText(items);

test("a page's text joins the items and puts a space where a line ends", () => {
  assert.equal(
    page.text,
    "Under spectrum B the mean life to failure of adhesive T1 was 231 400 cycles.",
  );
  assert.deepEqual(page.starts, [0, 21, 42]);
  // No double space when the item already ends with one.
  assert.equal(buildPageText([{ str: "a ", hasEOL: true }, { str: "b" }]).text, "a b");
});

test("a line that ends in a hyphen or a slash goes on, and both forms of the signs are as long", () => {
  const lines = (sign: string) => [
    { str: "accord-", hasEOL: true },
    { str: "ing to 3/" },
    { str: "", hasEOL: true },
    { str: "4 of " },
    { str: sign },
    { str: "0.37", hasEOL: true },
    { str: "mm", hasEOL: true },
  ];
  const { text, before, starts } = buildPageText(lines("−"), lines("2"));
  assert.equal(text, "accord-ing to 3/4 of −0.37 mm");
  assert.deepEqual(before, ["accord-ing to 3/4 of 20.37 mm"]);
  assert.deepEqual(starts, [0, 7, 16, 16, 21, 22, 27]);
  assert.equal(buildPageText(lines("−")).before, undefined);
});

test("points and indexes map both ways, and an index past the last start belongs to the last item", () => {
  assert.equal(indexOfPoint(page, { item: 1, offset: 5 }), 26);
  assert.equal(itemAt(page, 26), 1);
  assert.equal(itemAt(page, 0), 0);
  assert.equal(itemAt(page, 999), 2);
});

test("a selection becomes an ordered, trimmed range; an empty one is nothing", () => {
  const range = selectionRange(page, { item: 1, offset: 20 }, { item: 0, offset: 16 });
  assert.deepEqual(range, { start: 17, end: 41 });
  assert.equal(page.text.slice(17, 41), "the mean life to failure");
  const trimmed = selectionRange(page, { item: 0, offset: 15 }, { item: 1, offset: 20 });
  assert.equal(page.text.slice(trimmed?.start, trimmed?.end), "B the mean life to failure");
  assert.equal(selectionRange(page, { item: 0, offset: 5 }, { item: 0, offset: 5 }), undefined);
  assert.equal(selectionRange(page, { item: 0, offset: 20 }, { item: 1, offset: 0 }), undefined);
});

test("search ignores case and treats blanks alike, and finds every occurrence", () => {
  assert.deepEqual(findMatches("Life, life and LIFE", "life"), [
    { start: 0, end: 4 },
    { start: 6, end: 10 },
    { start: 15, end: 19 },
  ]);
  assert.deepEqual(findMatches(page.text, "to   failure of"), [{ start: 31, end: 44 }]);
  assert.deepEqual(findMatches("a.b a+b", "a.b"), [{ start: 0, end: 3 }]);
  assert.deepEqual(findMatches("abc", "  "), []);
  // A word that a line breaks, and a minus written with the hyphen of the keyboard.
  assert.deepEqual(findMatches("accord-ing to −0.37", "According"), [{ start: 0, end: 10 }]);
  assert.deepEqual(findMatches("accord-ing to −0.37", "-0.37"), [{ start: 14, end: 19 }]);
  assert.deepEqual(findMatches("İstanbul istanbul", "istanbul").length >= 1, true);
});

test("selection rectangles become page points, one per line", () => {
  // Scale 2, page at (100, 50): two pieces on one line touch and merge; a second line stays apart.
  const boxes = [
    { left: 120, top: 70, width: 40, height: 24 },
    { left: 160, top: 71, width: 60, height: 24 },
    { left: 120, top: 100, width: 80, height: 24 },
    { left: 0, top: 0, width: 0, height: 10 },
  ];
  assert.deepEqual(pageRects(boxes, { left: 100, top: 50 }, 2), [
    [10, 10, 50, 12.5],
    [10, 25, 40, 12],
  ]);
});

test("excerpt keeps short text and cuts long text with an ellipsis", () => {
  assert.equal(excerpt("  one\ntwo  "), "one two");
  assert.equal(excerpt("x".repeat(100), 10), "xxxxxxxxx…");
});

test("a PDF's short name is the first author's family name and the year, else its title, else its file", () => {
  assert.equal(
    shortName({ authors: ["Okonkwo, N.", "Brandt, M."], year: 2019 }, {}),
    "Okonkwo 2019",
  );
  assert.equal(shortName({ authors: ["Ngozi Okonkwo"], year: 2019 }, {}), "Okonkwo 2019");
  assert.equal(
    shortName({ authors: [], year: 2019 }, { title: "A title", name: "a.pdf" }),
    "A title",
  );
  assert.equal(shortName(undefined, { name: "okonkwo-2019.pdf" }), "okonkwo-2019");
  assert.equal(shortName(undefined, {}), "PDF");
});

test("an exponent is one line with its base, and does not cut the mark in two", () => {
  const at = { left: 0, top: 0 };
  const line = (x: number, top: number, width: number) => ({ left: x, top, width, height: 12 });
  const raised = (x: number, top: number, width: number) => ({ left: x, top, width, height: 7 });
  const twoLines = [
    line(10, 100, 60),
    raised(70, 96, 5),
    raised(75, 96, 12),
    line(87, 100, 100),
    line(10, 114, 90),
  ];
  const whole = [
    [10, 100, 177, 12],
    [10, 114, 90, 12],
  ];
  assert.deepEqual(pageRects(twoLines, at, 1), whole);
  // The pieces that a mark of before was kept in are drawn as its lines.
  assert.deepEqual(wholeLines(twoLines.map((b) => [b.left, b.top, b.width, b.height])), whole);
});

test("a large first letter and another column stay apart from the lines beside them", () => {
  const drop = [10, 100, 30, 40] as const;
  const lines = [
    [41, 100, 200, 12],
    [41, 114, 200, 12],
  ] as const;
  assert.equal(wholeLines([drop, ...lines]).length, 3);
  assert.equal(wholeLines([lines[0], [260, 103, 200, 12]]).length, 2);
});
