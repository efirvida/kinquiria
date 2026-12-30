import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChartFile, Place } from "@kinquiria/formats";
import {
  addBar,
  addPoint,
  colourIn,
  formOf,
  likeBars,
  moveKnots,
  withDrawnAxis,
  withErrorBar,
  withFound,
  withKind,
  withLying,
  withTrace,
} from "../src/renderer/viewers/chart-data/chart-edit.ts";

const axis = { label: "", scale: "linear", known: [] } as const;
const chart: ChartFile = {
  version: 1,
  kind: "lines",
  source: { name: "Figure 1", work: "" },
  picture: { path: "a.png", width: 600, height: 400 },
  x: axis,
  y: axis,
  series: [{ name: "a", axis: "y", points: [] }],
};
const trace = {
  knots: [
    [100, 100],
    [300, 200],
  ] as Place[],
  smooth: false,
  as: "along",
  count: 5,
} as const;

test("a line gives its points and takes them away, and what was put one by one stays", () => {
  const own = addPoint(chart, 0, [10, 10]);
  const drawn = withTrace(own, 0, trace);
  assert.equal(drawn.series[0]?.points.length, 6);
  const fewer = withTrace(drawn, 0, { ...trace, count: 3 });
  assert.equal(fewer.series[0]?.points.length, 4);
  // What is found does not take the place of what was drawn.
  const found = withFound(fewer, 0, [{ at: [500, 50], made: "found" }], [0, 0, 0]);
  assert.equal(found.series[0]?.points.length, 5);
  assert.deepEqual(withTrace(drawn, 0, undefined).series, own.series);
});

test("moving a place of a tightened line leaves nothing of what it was tightened to", () => {
  const moved = moveKnots({ ...trace, tight: [[1, 1]], unseen: [0] }, trace.knots);
  assert.equal("tight" in moved || "unseen" in moved, false);
});

test("an error bar goes to both sides at first, and then each side by itself", () => {
  const bar = addBar(chart, 0, [100, 380], [140, 200]);
  assert.deepEqual(bar.series[0]?.points[0], { at: [120, 200], made: "hand", bar: [20, 380] });
  const both = withErrorBar(bar, { series: 0, point: 0 }, 190);
  assert.deepEqual([both.series[0]?.points[0]?.high, both.series[0]?.points[0]?.low], [190, 210]);
  const one = withErrorBar(both, { series: 0, point: 0 }, 225);
  assert.deepEqual([one.series[0]?.points[0]?.high, one.series[0]?.points[0]?.low], [190, 225]);
});

test("a bar that was drawn is not found again, and the others are as wide", () => {
  const drawn = addBar(chart, 0, [100, 380], [140, 200]).series[0]?.points ?? [];
  const found = [
    { at: [121, 204] as Place, made: "found" as const },
    { at: [260, 300] as Place, made: "found" as const },
  ];
  assert.deepEqual(likeBars(drawn, found), [{ at: [260, 300], made: "found", bar: [20, 380] }]);
});

test("the colour of a bar is the one there is most of in it, grey too", () => {
  const data = new Uint8ClampedArray(40 * 40 * 4).fill(255);
  for (let y = 10; y < 40; y++)
    for (let x = 10; x < 30; x++) data.set([90, 90, 90], (y * 40 + x) * 4);
  const pixels = { width: 40, height: 40, data };
  assert.deepEqual(colourIn(pixels, [20, 10], [10, 40]), [90, 90, 90]);
  assert.equal(colourIn(pixels, [3, 0], [2, 8]), undefined);
});

test("which axis was drawn is told by the way it goes", () => {
  assert.equal(withDrawnAxis(chart, [100, 380], [600, 370], false).axis, "x");
  const up = withDrawnAxis(chart, [100, 380], [104, 40], true);
  assert.equal(up.axis, "y");
  assert.deepEqual(
    up.chart.y.known.map(({ at }) => at),
    [
      [100, 380],
      [104, 40],
    ],
  );
});

test("the function offered first is the one that is straight on the axes", () => {
  assert.equal(formOf("log10", "log10"), "power");
  assert.equal(formOf("linear", "log10"), "exponential");
  assert.equal(formOf("log10", "linear"), "logarithmic");
  assert.equal(formOf("linear", "linear"), "linear");
});

test("bars read standing are taken away when they are said to lie, and what lay leaves no names behind in another kind", () => {
  const read: ChartFile = {
    ...chart,
    kind: "bars",
    x: { ...axis, scale: "category", known: [{ at: [90, 100], value: "Dry" }] },
    series: [
      {
        name: "a",
        axis: "y",
        points: [
          { at: [200, 80], made: "found", sides: [60, 100] },
          { at: [10, 10], made: "hand" },
        ],
      },
    ],
  };
  const lying = withLying(read, true);
  assert.deepEqual(
    lying.series[0]?.points.map(({ at }) => at),
    [[10, 10]],
  );
  assert.deepEqual([lying.x.scale, lying.x.known], ["linear", []]);
  const named = { ...lying, y: read.x };
  assert.equal(withKind(named, "stacked").lying, true);
  const lines = withKind(named, "lines");
  assert.deepEqual([lines.lying, lines.y.scale], [undefined, "linear"]);
});
