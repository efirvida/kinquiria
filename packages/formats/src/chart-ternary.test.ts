import assert from "node:assert/strict";
import { test } from "node:test";
import { type Chart, chartCsv, type Place, readAxes, readChart, valuesOf } from "./chart-data.js";

const [A, B, C]: Place[] = [
  [150, 370],
  [510, 370],
  [330, 58],
] as Place[] as [Place, Place, Place];
const at = (a: number, b: number): Place => {
  const c = 1 - a - b;
  return [
    a * (A?.[0] ?? 0) + b * (B?.[0] ?? 0) + c * (C?.[0] ?? 0),
    a * (A?.[1] ?? 0) + b * (B?.[1] ?? 0) + c * (C?.[1] ?? 0),
  ];
};
const component = (label: string, place: Place | undefined, value = "100") => ({
  label,
  scale: "linear" as const,
  known: [{ value, ...(place && { at: place }) }],
});
const chart = (points: readonly Place[] = []): Chart => ({
  kind: "ternary",
  x: component("Sand (%)", A),
  y: component("Silt (%)", B),
  c: component("Clay (%)", C),
  series: [
    { name: "Soil", axis: "y", points: points.map((place) => ({ at: place, made: "found" })) },
  ],
});

test("a ternary chart: each point has its three components, which are the whole", () => {
  const one = chart([at(0.2, 0.3), at(1, 0), at(0, 0.5)]);
  const read = readChart(one);
  assert.ok("straight" in read, JSON.stringify(read));
  const values = valuesOf(one, read);
  assert.deepEqual(
    values.map(({ x, y, z }) =>
      [x, y, z].map((value) => Math.abs(Math.round(Number(value) * 100) / 100)),
    ),
    [
      [0, 50, 50],
      [20, 30, 50],
      [100, 0, 0],
    ],
  );
  for (const { xUncertainty, yUncertainty, zUncertainty } of values)
    for (const each of [xUncertainty, yUncertainty, zUncertainty])
      assert.ok(each !== undefined && each > 0.1 && each < 1, `${each}`);
  const [head] = chartCsv(one, read, "Figure 1").split("\n");
  assert.equal(head, "series,x,y,x_uncertainty,y_uncertainty,z,z_uncertainty,estimated_from");
});

test("a ternary chart that cannot be read says why, at the component that is wrong", () => {
  const { c: _, ...two } = chart();
  assert.equal(readAxes(two).c, "few");
  assert.equal(readAxes({ ...chart(), c: component("", C, "1") }).c, "whole");
  assert.equal(readAxes({ ...chart(), y: component("", B, "all") }).y, "value");
  assert.equal(readAxes({ ...chart(), c: component("", [330, 370]) }).x, "same");
  assert.deepEqual(readChart({ ...chart(), y: component("", undefined) }), {
    axis: "y",
    problem: "few",
  });
});
