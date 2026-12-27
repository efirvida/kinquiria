import assert from "node:assert/strict";
import { test } from "node:test";
import { type Chart, type Place, readAxes, readChart, valuesOf } from "./chart-data.js";
import { findLine, findMarks } from "./chart-find.js";
import { chartPicture } from "./chart-picture.test.helper.js";
import { unrolled } from "./chart-polar.js";

const CENTRE: Place = [330, 220];
const BLUE = [0, 114, 178] as const;
/** A place at an angle of the chart, in degrees, and a distance: zero is up and the angles go with the clock, as a compass. */
const compass = (angle: number, r: number): Place => [
  330 + Math.sin((angle * Math.PI) / 180) * r * 18,
  220 - Math.cos((angle * Math.PI) / 180) * r * 18,
];
const chart = (
  known: readonly (readonly [angle: number, value: string])[],
  points: readonly Place[] = [],
): Chart => ({
  kind: "polar",
  centre: CENTRE,
  x: {
    label: "Direction (°)",
    scale: "linear",
    known: known.map(([angle, value]) => ({ at: compass(angle, 10), value })),
  },
  y: {
    label: "Gain",
    scale: "linear",
    known: [
      { at: CENTRE, value: "0" },
      { at: compass(45, 10), value: "10" },
    ],
  },
  series: [{ name: "A", axis: "y", points: points.map((at) => ({ at, made: "found" })) }],
});
const area = { left: 0, top: 0, right: 660, bottom: 440 };

test("a polar chart: the way the angles turn, where they begin and their unit come from two of them", () => {
  for (const [known, wanted] of [
    [
      [
        [0, "0"],
        [90, "90"],
      ],
      210,
    ],
    // Radians, against the clock from the right, on the same picture.
    [
      [
        [90, "0"],
        [0, "1.5708"],
      ],
      ((90 - 210 + 360) * Math.PI) / 180,
    ],
    // From -180 to 180.
    [
      [
        [0, "0"],
        [270, "-90"],
      ],
      -150,
    ],
  ] as const) {
    const one = chart(known, [compass(210, 6)]);
    const read = readChart(one);
    assert.ok("straight" in read, JSON.stringify(read));
    const [value] = valuesOf(one, read);
    assert.ok(Math.abs(Number(value?.x) - wanted) < 0.02, `${value?.x} for ${wanted}`);
    assert.ok(Math.abs(Number(value?.y) - 6) < 0.01);
  }
});

test("an angle is less sure near the centre", () => {
  const one = chart(
    [
      [0, "0"],
      [90, "90"],
    ],
    [compass(30, 1), compass(60, 9)],
  );
  const read = readChart(one);
  assert.ok("straight" in read);
  const [near, far] = valuesOf(one, read).toSorted((a, b) => Number(a.y) - Number(b.y));
  assert.ok((near?.xUncertainty ?? 0) > 8 * (far?.xUncertainty ?? 1));
  assert.ok(Math.abs((near?.yUncertainty ?? 0) - (far?.yUncertainty ?? 1)) < 1e-9);
});

test("known angles that say nothing of the turn, or do not make one, are said", () => {
  assert.equal(
    readAxes(
      chart([
        [0, "0"],
        [180, "180"],
      ]),
    ).x,
    "opposite",
  );
  assert.equal(
    readAxes(
      chart([
        [0, "0"],
        [90, "50"],
      ]),
    ).x,
    "turn",
  );
  assert.equal(readAxes(chart([[0, "0"]])).x, "few");
  assert.deepEqual(
    readChart({
      ...chart([
        [0, "0"],
        [90, "90"],
      ]),
      centre: undefined,
    } as never),
    {
      axis: "centre",
      problem: "few",
    },
  );
  const third = readAxes(
    chart([
      [0, "0"],
      [180, "180"],
      [90, "90"],
    ]),
  ).x;
  assert.ok(typeof third === "object");
});

test("names around a centre: each point has that of the nearest direction, also over the end of the turn", () => {
  const radar = chart([], [compass(355, 7), compass(118, 4)]);
  const named: Chart = {
    ...radar,
    x: {
      label: "",
      scale: "category",
      known: ["Cost", "Life", "Mass"].map((value, i) => ({ at: compass(i * 120, 10), value })),
    },
  };
  const read = readChart(named);
  assert.ok("straight" in read);
  assert.deepEqual(new Set(valuesOf(named, read).map(({ x }) => x)), new Set(["Cost", "Life"]));
});

test("the marks and the closed line of a polar chart are found, the line on the chart unrolled", () => {
  const gain = (angle: number) => 6 + 3 * Math.cos((angle * Math.PI) / 90);
  const p = chartPicture();
  const turn = Array.from({ length: 181 }, (_, i) => compass(i * 2, gain(i * 2)));
  p.line(turn, 2, BLUE);
  const { pixels, back } = unrolled(p.pixels, CENTRE, 190);
  const { points, unsure } = findLine(
    pixels,
    { left: 0, top: 0, right: pixels.width, bottom: pixels.height },
    BLUE,
    pixels.width / 60,
  );
  assert.equal(unsure.length, 0);
  assert.ok(points.length >= 60);
  const one = chart(
    [
      [0, "0"],
      [90, "90"],
    ],
    points.map(({ at }) => back(at)),
  );
  const read = readChart(one);
  assert.ok("straight" in read);
  for (const { x, y } of valuesOf(one, read))
    assert.ok(Math.abs(Number(y) - gain(Number(x))) < 0.12, `${x}: ${y} for ${gain(Number(x))}`);
  const marks = chartPicture();
  for (const angle of [10, 100, 200, 300]) marks.disc(compass(angle, 7), 5, BLUE);
  assert.equal(findMarks(marks.pixels, area, BLUE).points.length, 4);
});
