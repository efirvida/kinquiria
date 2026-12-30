import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Chart,
  chartCsv,
  chartPaperCsv,
  type Place,
  readChart,
  valuesOf,
} from "./chart-data.js";
import { type DrawnShape, drawnChart } from "./chart-drawn.js";
import { type Colour, findBars, findIntervals, findPieces } from "./chart-find.js";
import { chartPicture } from "./chart-picture.test.helper.js";
import { asRead, pointBack, turnedArea, turnedPixels } from "./chart-side.js";

const BLUE: Colour = [0, 114, 178];
const ORANGE: Colour = [213, 94, 0];
const BLACK: Colour = [0, 0, 0];
const AREA = { left: 90, top: 40, right: 618, bottom: 380 };
const NAMES = ["Dry", "Humid", "Salt"];
const VALUES = [168, 139, 117];
/** 0 to 200 across, and a name every 100 pixels down. */
const across = (value: number) => 90 + value * 2.64;
const axes = {
  x: {
    label: "Life",
    scale: "linear",
    known: [
      { at: [90, 380], value: "0" },
      { at: [618, 380], value: "200" },
    ],
  },
  y: {
    label: "Environment",
    scale: "category",
    known: NAMES.map((value, i) => ({ at: [90, 80 + i * 100] as Place, value })),
  },
} as const;
const read = (chart: Chart) => {
  const own = readChart(chart);
  assert.ok(!("problem" in own));
  return own;
};
const seen = (find: typeof findBars, pixels: Parameters<typeof turnedPixels>[0], colour: Colour) =>
  find(turnedPixels(pixels), turnedArea(AREA, pixels.width), colour).points.map((point) => ({
    ...pointBack(point, pixels.width),
    made: "found" as const,
  }));

test("bars that lie are found in the picture turned, and read with their names and their values", () => {
  const { pixels, box, line } = chartPicture();
  VALUES.forEach((value, i) => {
    box(90, 60 + i * 100, across(value), 100 + i * 100, BLUE);
  });
  line(
    [
      [90, 40],
      [90, 380],
    ],
    1,
    BLACK,
  );
  const points = seen(findBars, pixels, BLUE);
  assert.equal(points.length, 3);
  const chart: Chart = {
    kind: "bars",
    lying: true,
    ...axes,
    series: [{ name: "a", axis: "y", points }],
  };
  const values = valuesOf(chart, read(chart));
  assert.deepEqual(
    values.map(({ x }) => x),
    NAMES,
  );
  values.forEach(({ y, yUncertainty }, i) => {
    assert.ok(Math.abs(Number(y) - (VALUES[i] ?? 0)) <= (yUncertainty ?? 0), `${y}`);
  });
  const [head, first] = chartCsv(chart, read(chart), "Figure 1").split("\n");
  assert.match(head ?? "", /^series,x,y,/);
  assert.match(first ?? "", /^a,Dry,16[78]/);
  assert.match(chartPaperCsv(chart, read(chart)), /^Environment,Life,±\nDry,/);
});

test("an error bar of a bar that lies is along its value, and a second axis says nothing of it", () => {
  const chart: Chart = {
    kind: "bars",
    lying: true,
    ...axes,
    y2: { label: "Other", scale: "linear", known: [] },
    series: [
      {
        name: "a",
        axis: "y",
        points: [{ at: [across(100), 80], made: "hand", low: across(90), high: across(110) }],
      },
    ],
  };
  const [value] = valuesOf(chart, read({ ...chart, y2: undefined } as unknown as Chart));
  assert.equal(value?.x, "Dry");
  assert.deepEqual(
    [value?.yLow, value?.y, value?.yHigh].map((one) => Math.round(Number(one))),
    [90, 100, 110],
  );
  assert.equal(asRead(chart).y2, undefined);
  assert.equal(asRead(chart).y.label, "Life");
});

test("the pieces of a lying stacked bar have both ends, and those of a histogram the interval each one counts", () => {
  const stacked = chartPicture();
  for (const top of [60, 160, 260]) {
    stacked.box(90, top, across(60), top + 40, BLUE);
    stacked.box(across(60), top, across(150), top + 40, ORANGE);
  }
  const chart: Chart = {
    kind: "stacked",
    lying: true,
    ...axes,
    series: [{ name: "b", axis: "y", points: seen(findPieces, stacked.pixels, ORANGE) }],
  };
  const values = valuesOf(chart, read(chart));
  assert.equal(values.length, 3);
  for (const { y, yFrom, yTo } of values) {
    assert.ok(Math.abs(Number(y) - 90) < 1.5, `${y}`);
    assert.deepEqual(
      [yFrom, yTo].map((one) => Math.round(Number(one) / 5) * 5).toSorted((a, b) => a - b),
      [60, 150],
    );
  }
  const counted = chartPicture();
  [40, 120, 160, 90].forEach((value, i) => {
    counted.box(90, 60 + i * 60, across(value), 120 + i * 60, BLUE);
  });
  const histogram: Chart = {
    kind: "histogram",
    lying: true,
    x: axes.x,
    y: {
      label: "Depth",
      scale: "linear",
      known: [
        { at: [90, 60], value: "0" },
        { at: [90, 300], value: "40" },
      ],
    },
    series: [{ name: "n", axis: "y", points: seen(findIntervals, counted.pixels, BLUE) }],
  };
  assert.deepEqual(
    valuesOf(histogram, read(histogram)).map(({ xLow, xHigh }) =>
      [xLow, xHigh].map((one) => Math.round(Number(one))).toSorted((a, b) => a - b),
    ),
    [
      [0, 10],
      [10, 20],
      [20, 30],
      [30, 40],
    ],
  );
});

test("the bars of a drawing are said to lie when they do, with their places as they are drawn", () => {
  const line = (...points: Place[]): DrawnShape => ({ points, closed: false, stroke: BLACK });
  const box = (left: number, top: number, right: number, bottom: number, fill: Colour) => ({
    points: [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ] as Place[],
    closed: true,
    fill,
  });
  const frame = [
    line([90, 380], [618, 380]),
    line([90, 40], [618, 40]),
    line([90, 40], [90, 380]),
    line([618, 40], [618, 380]),
  ];
  const size = { width: 660, height: 440 };
  const bars = drawnChart(
    [...frame, ...VALUES.map((v, i) => box(90, 60 + i * 100, across(v), 100 + i * 100, BLUE))],
    size,
  );
  assert.deepEqual([bars?.kind, bars?.lying], ["bars", true]);
  assert.deepEqual(
    bars?.series[0]?.points.map(({ at }) => at.map(Math.round)),
    VALUES.map((v, i) => [across(v), 80 + i * 100].map(Math.round)),
  );
  const stacked = drawnChart(
    [
      ...frame,
      ...VALUES.flatMap((v, i) => [
        box(90, 60 + i * 100, across(v / 2), 100 + i * 100, BLUE),
        box(across(v / 2), 60 + i * 100, across(v), 100 + i * 100, ORANGE),
      ]),
    ],
    size,
  );
  assert.deepEqual([stacked?.kind, stacked?.lying, stacked?.series.length], ["stacked", true, 2]);
});
