import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pixels } from "./chart-find.js";
import { findTick } from "./chart-tick.js";

/** White paper with black boxes, each from a corner to another, the second left out. */
function paper(...boxes: [left: number, top: number, right: number, bottom: number][]): Pixels {
  const [width, height] = [200, 120];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const [left, top, right, bottom] of boxes)
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
  return { width, height, data };
}
const LINE: [number, number, number, number] = [20, 60, 180, 62];

test("the mark under the axis, and not the middle of the number", () => {
  const found = findTick(paper(LINE, [99, 62, 101, 70]), 0, 104, 74, 12);
  assert.equal(found?.at[0], 100);
});
test("a mark that goes into the chart, and the shorter ones between two numbers are passed over", () => {
  const found = findTick(paper(LINE, [96, 48, 98, 60], [103, 54, 105, 60]), 0, 103, 66, 12);
  assert.equal(found?.at[0], 97);
});
test("the frame at the end of an axis is its mark", () => {
  const at = findTick(paper(LINE, [20, 5, 22, 62]), 0, 23, 66, 12)?.at[0] ?? 0;
  assert.ok(Math.abs(at - 21) < 0.1);
});
test("a mark at the left of a vertical axis", () => {
  const found = findTick(paper([60, 10, 62, 110], [54, 49, 60, 51]), 1, 52, 50, 12);
  assert.equal(found?.at[1], 50);
});
test("nothing is said where there is no mark", () => {
  assert.equal(findTick(paper(LINE), 0, 100, 66, 12), undefined);
  assert.equal(findTick(paper(), 0, 100, 66, 12), undefined);
});
