import assert from "node:assert/strict";
import { test } from "node:test";
import {
  captionOnce,
  headingRows,
  numberOf,
  objectAt,
  objectUnder,
  withCorner,
} from "../src/renderer/views/reader/figures.ts";
import type { DetectedObject } from "../src/renderer/views/reader/types.ts";

test("a figure is named by the number its caption gives it", () => {
  const cases: readonly (readonly [string | undefined, string | undefined])[] = [
    ["Figure 5. Secant stiffness against normalised life.", "5"],
    ["Fig. 3: The joint", "3"],
    ["Fig 12 Results", "12"],
    ["FIGURE S1 Specimens", "S1"],
    ["Figure A.2. More", "A.2"],
    ["Extended Data Fig. 4 | Loads", "4"],
    ["Table 2-1 Cycles", "2-1"],
    ["TABLE II", "II"],
    ["Tabla 4. Ciclos", "4"],
    ["Figure 3a and b", "3a"],
    ["Figure illustrating the joint", undefined],
    ["The specimens of Figure 5", undefined],
    [undefined, undefined],
  ];
  for (const [caption, number] of cases) assert.equal(numberOf(caption), number, caption);
});

const figure: DetectedObject = { page: 1, kind: "figure", x: 100, y: 100, width: 200, height: 100 };
const inset: DetectedObject = { page: 1, kind: "image", x: 120, y: 120, width: 40, height: 40 };

test("a box belongs to the figure it covers, also after its corners were moved; a small or a far one to none", () => {
  assert.equal(objectUnder([100, 100, 200, 100], [inset, figure]), figure);
  assert.equal(objectUnder([90, 95, 220, 120], [inset, figure]), figure);
  assert.equal(objectUnder([110, 110, 60, 40], [figure]), undefined);
  assert.equal(objectUnder([400, 400, 50, 50], [figure]), undefined);
  assert.equal(objectUnder(undefined, [figure]), undefined);
});

test("a click takes the smallest thing under it", () => {
  assert.equal(objectAt([figure, inset], { x: 130, y: 130 }), inset);
  assert.equal(objectAt([figure, inset], { x: 250, y: 150 }), figure);
  assert.equal(objectAt([figure, inset], { x: 20, y: 20 }), undefined);
});

test("a corner moves alone, never past the opposite one nor out of the page", () => {
  const page = { width: 600, height: 800 };
  assert.deepEqual(
    withCorner([100, 100, 200, 100], "se", { x: 350, y: 260 }, page),
    [100, 100, 250, 160],
  );
  assert.deepEqual(
    withCorner([100, 100, 200, 100], "nw", { x: 80, y: 90 }, page),
    [80, 90, 220, 110],
  );
  assert.deepEqual(
    withCorner([100, 100, 200, 100], "ne", { x: 900, y: 150 }, page),
    [100, 150, 500, 50],
  );
  assert.deepEqual(
    withCorner([100, 100, 200, 100], "sw", { x: 500, y: 0 }, page),
    [294, 100, 6, 6],
  );
});

test("the numbers of the headings say how deep they are, and no level is skipped", () => {
  const rows = headingRows(
    [
      "Abstract",
      "1. Introduction",
      "2 Methods",
      "2.1 Specimens",
      "2.1.1 Cure",
      "3 Results",
      "3.1.2 Odd",
      "References",
    ].map((text, at) => ({ text, page: 1, y: at * 10 })),
  );
  assert.deepEqual(
    rows.map(({ level, parent }) => `${level}${parent ? "+" : ""}`),
    ["0", "0", "0+", "1+", "2", "0+", "1", "0"],
  );
});

test("a caption drawn twice is read once", () => {
  assert.equal(
    captionOnce("Figure 2. The airfoil. Figure 2. The airfoil."),
    "Figure 2. The airfoil.",
  );
  assert.equal(
    captionOnce("Figure 2. The airfoil of Figure 1."),
    "Figure 2. The airfoil of Figure 1.",
  );
  assert.equal(captionOnce("Fig. 12."), "Fig. 12.");
  assert.equal(captionOnce("The joint"), "The joint");
});
