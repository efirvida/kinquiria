import assert from "node:assert/strict";
import { it } from "node:test";
import { equationsOfPage } from "./pdf-equations.js";
import type { PrintedText } from "./pdf-math.js";

const run = (text: string, x: number, y: number, width: number, more = {}): PrintedText => ({
  text,
  ...{ x, y, width, size: 10, font: "body" },
  ...more,
});
const paragraph = (y: number, count: number, x = 50) =>
  Array.from({ length: count }, (_, at) =>
    run("the mean life of the adhesive under the spectrum", x, y + at * 12, 250),
  );

it("finds what stands at the left of a number in brackets, with what is over and under it", () => {
  const found = equationsOfPage([
    ...paragraph(100, 4),
    run("ρ =", 120, 170, 20, { font: "math" }),
    run("N", 145, 163, 8, { font: "math" }),
    run("N", 145, 177, 8, { font: "math" }),
    run("(1)", 285, 170, 15),
    ...paragraph(200, 4),
  ]);
  assert.equal(found.length, 1);
  const [one] = found;
  assert.ok(one);
  assert.equal(one.label, "(1)");
  assert.ok(one.x < 120 && one.x + one.width >= 300);
  // The lines of the text over it and under it are not in the box.
  assert.ok(one.y > 139 && one.y < 157 && one.y + one.height > 179 && one.y + one.height < 192);
});

it("a number in brackets at the end of a sentence, or alone, is no equation", () => {
  const cited = [
    ...paragraph(100, 4),
    run("as the first of these equations says", 50, 148, 200),
    run("(1)", 285, 148, 15),
    run("(2)", 285, 172, 15),
    ...paragraph(200, 4),
  ];
  assert.deepEqual(equationsOfPage(cited), []);
});

it("keeps to its column", () => {
  const found = equationsOfPage([
    ...paragraph(100, 9),
    ...paragraph(100, 4, 320),
    run("a = b", 380, 160, 30, { font: "math" }),
    run("(2.3a)", 540, 160, 30),
    ...paragraph(184, 4, 320),
  ]);
  assert.equal(found.length, 1);
  assert.ok((found[0]?.x ?? 0) > 300);
});
