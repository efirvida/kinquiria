import assert from "node:assert/strict";
import { test } from "node:test";
import { parseChart } from "./chart-file.js";
import { parseReading } from "./chart-reading.js";

const axis = { label: "Cycles  to\nfailure", scale: "log10", from: "10^3", to: "10^7" };

test("what a model says is read, and only that", () => {
  const read = parseReading(
    `Sure: ${JSON.stringify({ kind: "points", shows: "Points", x: axis, y: { label: "S", scale: "odd", from: 100, to: "about 500" }, series: ["T1", "", "T1", 3], points: [[1, 2]] })} done`,
  );
  assert.deepEqual(read, {
    kind: "points",
    shows: "Points",
    x: { label: "Cycles to failure", scale: "log10", from: "10^3", to: "10^7" },
    y: { label: "S", scale: "linear", from: "100", to: "" },
    series: ["T1", "3"],
  });
});

test("a kind that is not known is only told, and an end that the scale cannot have is left out", () => {
  const read = parseReading(
    JSON.stringify({
      kind: "radar",
      shows: "A radar chart",
      x: { ...axis, from: "0" },
      y: { ...axis, from: "10", to: "10" },
    }),
  );
  assert.equal(read?.kind, undefined);
  assert.equal(read?.x.from, "");
  assert.deepEqual([read?.y.from, read?.y.to], ["10", ""]);
  for (const answer of ["", "no", "{", "{}", '{"x": 1, "y": 2}'])
    assert.equal(parseReading(answer), undefined);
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
    reading: { ...parseReading(JSON.stringify({ x: axis, y: axis })), by: "m", state: "waiting" },
  };
  assert.ok(!("problem" in parseChart(JSON.stringify(chart))));
  const wrong = { ...chart, reading: { ...chart.reading, state: "accepted" } };
  assert.ok("problem" in parseChart(JSON.stringify(wrong)));
});
