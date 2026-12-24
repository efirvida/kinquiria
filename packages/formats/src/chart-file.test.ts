import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ChartFile,
  chartTable,
  chartTablePath,
  parseChart,
  serializeChart,
  validateChart,
} from "./chart-file.js";
import { formatOf, validateContent } from "./formats.js";

const chart: ChartFile = {
  version: 1,
  kind: "points",
  source: {
    name: "Figure 5",
    work: "Wang and Li 2022",
    doi: "10.1/x",
    path: "papers/wang.pdf",
    page: 7,
    box: [40, 60, 300, 200],
  },
  picture: { path: "data/charts/wang2022-figure-5.png", width: 900, height: 600 },
  x: {
    label: "Cycles",
    scale: "log10",
    known: [
      { at: [100, 500], value: "10³" },
      { at: [800.123456, 500], value: "10⁷" },
    ],
  },
  y: {
    label: "Stress",
    scale: "linear",
    known: [
      { at: [100, 500], value: "100" },
      { at: [100, 50], value: "500" },
    ],
  },
  series: [
    { name: "T1", axis: "y", colour: [0, 114, 178], points: [{ at: [450, 275], made: "found" }] },
  ],
};

test("a chart file is read back as it was written, and the same chart is the same text", () => {
  const text = serializeChart(chart);
  const back = parseChart(text);
  assert.ok(!("problem" in back));
  assert.equal(serializeChart(back), text);
  assert.match(text, /"at": \[800\.12, 500\]/);
  assert.equal(formatOf("data/charts/a.chart.json"), "chart");
  assert.equal(formatOf("data/a.json"), "text");
  assert.deepEqual(validateContent("chart", text, {}), []);
  assert.equal(chartTablePath("data/charts/a.chart.json"), "data/charts/a.csv");
});

test("a file that is not a chart says what is wrong, and never leads outside the project", () => {
  const broken = (change: object) => validateChart({ ...chart, ...change })[0];
  assert.equal(broken({ version: 2 }), "version: this application knows version 1");
  assert.equal(
    broken({ picture: { path: "../../etc/passwd", width: 1, height: 1 } }),
    "picture.path: expected a path inside the project",
  );
  assert.equal(
    broken({ source: { ...chart.source, path: "/etc/passwd" } }),
    "source.path: expected a path inside the project",
  );
  assert.equal(broken({ x: { ...chart.x, scale: "cubic" } }), "x.scale: unknown scale");
  assert.equal(
    broken({ series: [{ name: "a", axis: "y", points: [{ at: [1, null], made: "hand" }] }] }),
    "series[0].points[0]: expected a point",
  );
  assert.deepEqual(parseChart("{"), { problem: "not valid JSON" });
  assert.deepEqual(validateContent("chart", "[]", {}), ["expected an object"]);
});

test("the table names the figure and its source in each row, or says which axis cannot be read", () => {
  const table = chartTable(chart);
  assert.ok("csv" in table);
  assert.match(
    table.csv,
    /^series,x,y,x_uncertainty,y_uncertainty,estimated_from\nT1,.*,"Figure 5, Wang and Li 2022, doi:10\.1\/x"\n$/,
  );
  assert.deepEqual(chartTable({ ...chart, y: { ...chart.y, known: [] } }), {
    axis: "y",
    problem: "few",
  });
});
