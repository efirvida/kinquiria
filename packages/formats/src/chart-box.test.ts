import assert from "node:assert/strict";
import { test } from "node:test";
import { findBox } from "./chart-box.js";
import type { Colour } from "./chart-find.js";
import { chartPicture } from "./chart-picture.test.helper.js";

const INK: Colour = [35, 35, 35];
const PALE: Colour = [160, 205, 235];
const WHITE: Colour = [255, 255, 255];
const area = { left: 90, top: 40, right: 618, bottom: 380 };
const near = (got: number | undefined, wanted: number) =>
  assert.ok(got !== undefined && Math.abs(got - wanted) < 1.1, `${got} for ${wanted}`);

/** A box from 200 to 260 across and from 150 to 260 down, its median on 190, its whiskers to 90 and 320. */
function boxPlot(
  { fill = WHITE, median = true, caps = true, dashed = false, line = 1.5 } = {},
  p = chartPicture(),
) {
  const h = line / 2;
  if (line > 0) p.box(200 - h, 150 - h, 260 + h, 260 + h, INK);
  p.box(200 + h, 150 + h, 260 - h, 260 - h, fill);
  if (median) p.box(200, 189, 260, 191, [213, 94, 0]);
  for (const [a, b] of [
    [90, 150 - h],
    [260 + h, 320],
  ] as const)
    for (let y = a; y < b; y += dashed ? 8 : b - a)
      p.box(229.3, y, 230.7, Math.min(b, y + (dashed ? 4 : b - a)), INK);
  if (caps) for (const y of [90, 320]) p.box(215, y - 0.7, 245, y + 0.7, INK);
  return p.pixels;
}

test("a box that is drawn roughly is read on its lines: quartiles, median and whiskers", () => {
  for (const look of [
    {},
    { fill: PALE },
    { fill: PALE, line: 0 },
    { dashed: true },
    { caps: false },
  ]) {
    const box = findBox(boxPlot(look), area, [196, 155], [264, 256]);
    assert.ok(box, JSON.stringify(look));
    near(box.quartiles[0], 150);
    near(box.quartiles[1], 260);
    near(box.sides[0], 200);
    near(box.sides[1], 260);
    near(box.median, 190);
    near(box.high, 90);
    near(box.low, 320);
  }
});

test("a grid behind and a point beyond a whisker are not taken for the end of it", () => {
  const p = chartPicture();
  for (const y of [60, 120, 180, 240, 300, 360]) p.box(90, y - 0.5, 618, y + 0.5, [220, 220, 220]);
  p.disc([230, 70], 4, INK);
  const box = findBox(boxPlot({}, p), area, [200, 150], [260, 260]);
  near(box?.high, 90);
  near(box?.low, 320);
  near(box?.median, 190);
});

test("what is not seen is not given: no median, two lines inside, no box", () => {
  const without = findBox(boxPlot({ median: false }), area, [200, 150], [260, 260]);
  assert.ok(without && without.median === undefined);
  const p = chartPicture();
  boxPlot({}, p);
  p.box(200, 219, 260, 221, INK);
  assert.equal(findBox(p.pixels, area, [200, 150], [260, 260])?.median, undefined);
  assert.equal(findBox(p.pixels, area, [400, 150], [460, 260]), undefined);
});
