import assert from "node:assert/strict";
import { test } from "node:test";
import { parseChart } from "./chart-file.js";
import { chartReading } from "./chart-reading.js";

const axis = { label: "Cycles  to\nfailure", scale: "log10", from: "10^3", to: "10^7" } as const;

test("what a model said is kept in one line, and an end that the scale cannot have is left out", () => {
  assert.deepEqual(
    chartReading({
      kind: "points",
      shows: "Points",
      x: axis,
      y: { label: "S", scale: "linear", from: "100", to: "about 500" },
      series: ["T1", "", "T1", "3"],
    }),
    {
      kind: "points",
      shows: "Points",
      x: { label: "Cycles to failure", scale: "log10", from: "10^3", to: "10^7" },
      y: { label: "S", scale: "linear", from: "100", to: "" },
      series: ["T1", "3"],
    },
  );
});

test("a kind that is not read here is only told", () => {
  const read = chartReading({
    kind: "other",
    shows: "A radar chart",
    x: { ...axis, from: "0" },
    y: { ...axis, from: "10", to: "10" },
    series: [],
  });
  assert.equal(read.kind, undefined);
  assert.equal(read.x.from, "");
  assert.deepEqual([read.y.from, read.y.to], ["10", ""]);
});

test("a chart file keeps what was said, and refuses what is not that", () => {
  const none = { label: "", scale: "linear", known: [] };
  const chart = {
    version: 1,
    kind: "points",
    source: { name: "a", work: "" },
    picture: { path: "a.png", width: 1, height: 1 },
    x: none,
    y: none,
    series: [],
    reading: {
      ...chartReading({ kind: "other", shows: "", x: axis, y: axis, series: [] }),
      by: "m",
      state: "waiting",
    },
  };
  assert.ok(!("problem" in parseChart(JSON.stringify(chart))));
  const wrong = { ...chart, reading: { ...chart.reading, state: "accepted" } };
  assert.ok("problem" in parseChart(JSON.stringify(wrong)));
});
