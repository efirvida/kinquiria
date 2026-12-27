import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Chart,
  type ChartAxis,
  chartCsv,
  chartDate,
  chartNumber,
  chartPaperCsv,
  type Place,
  type ReadAxis,
  readAxis,
  readChart,
  straightener,
  valuesOf,
  written,
} from "./chart-data.js";

const axis = (scale: ChartAxis["scale"], known: [Place, string][], label = ""): ChartAxis => ({
  label,
  scale,
  known: known.map(([at, value]) => ({ at, value })),
});
const read = (one: ChartAxis, direction: 0 | 1 = 0): ReadAxis => {
  const result = readAxis(one, direction);
  assert.ok(typeof result !== "string", `read: ${String(result)}`);
  return result;
};
const near = (actual: number | string | undefined, expected: number, part = 1e-9) =>
  assert.ok(
    typeof actual === "number" && Math.abs(actual - expected) <= Math.abs(expected) * part + 1e-12,
    `${actual} is not ${expected}`,
  );

test("numbers as papers and people write them", () => {
  for (const [text, value] of [
    ["1,000", 1000],
    ["12,345,678.5", 12345678.5],
    ["0,5", 0.5],
    ["0,500", 0.5],
    ["−4", -4],
    ["10³", 1000],
    ["10⁻³", 0.001],
    ["10^7", 1e7],
    ["2 × 10^-3", 0.002],
    ["1.5e6", 1.5e6],
    [".25", 0.25],
  ] as const)
    assert.equal(chartNumber(text), value, text);
  for (const text of ["", "ten", "1.2.3", "5 MPa", "10^", "-"])
    assert.equal(chartNumber(text), undefined, text);
  assert.equal(chartDate("2019-03"), Date.UTC(2019, 2, 1));
  assert.equal(chartDate("2019-02-30"), undefined);
});

test("linear, logarithmic, date and category axes give the value of a place, and the place of a value", () => {
  const down = read(
    axis("linear", [
      [[0, 380], "100"],
      [[0, 40], "500"],
    ]),
    1,
  );
  near(down.value(210), 300);
  near(down.uncertainty(210, 1), 400 / 340);
  near(down.place(300), 210);
  const log = read(
    axis("log10", [
      [[90, 0], "10³"],
      [[618, 0], "10^7"],
    ]),
  );
  near(log.value(354), 1e5);
  near(log.place(1e4), 222);
  // On a logarithmic axis a pixel is a part of the value, not an amount.
  near((log.uncertainty(354, 1) ?? 0) / 1e5, 10 ** (4 / 528) - 1, 1e-6);
  near((log.uncertainty(222, 1) ?? 0) / 1e4, 10 ** (4 / 528) - 1, 1e-6);
  near(
    read(
      axis("log2", [
        [[0, 0], "1"],
        [[100, 0], "16"],
      ]),
    ).value(50),
    4,
  );
  near(
    read(
      axis("ln", [
        [[0, 0], "1"],
        [[100, 0], "e".length === 1 ? "100" : ""],
      ]),
    ).value(50),
    10,
  );
  const dates = read(
    axis("date", [
      [[0, 0], "2019-01-01"],
      [[365, 0], "2020-01-01"],
    ]),
  );
  near(dates.value(31), Date.UTC(2019, 1, 1));
  const names = read(
    axis("category", [
      [[10, 0], "Dry"],
      [[50, 0], "Humid"],
      [[90, 0], "Salt"],
    ]),
  );
  assert.equal(names.value(33), "Humid");
  assert.equal(names.uncertainty(33, 1), undefined);
  assert.equal(names.place("Salt"), 90);
});

test("an axis says why it cannot be read, and which known value does not fit the others", () => {
  assert.equal(readAxis(axis("linear", [[[0, 0], "1"]]), 0), "few");
  assert.equal(
    readAxis(
      axis("linear", [
        [[0, 0], "1"],
        [[9, 0], "x"],
      ]),
      0,
    ),
    "value",
  );
  assert.equal(
    readAxis(
      axis("log10", [
        [[0, 0], "0"],
        [[9, 0], "10"],
      ]),
      0,
    ),
    "value",
  );
  assert.equal(
    readAxis(
      axis("linear", [
        [[0, 0], "1"],
        [[9, 0], "1"],
      ]),
      0,
    ),
    "same",
  );
  assert.equal(
    readAxis(
      axis("linear", [
        [[5, 0], "1"],
        [[5, 0], "2"],
      ]),
      0,
    ),
    "same",
  );
  const off = read(
    axis("linear", [
      [[0, 380], "100"],
      [[0, 40], "500"],
      [[0, 210], "350"],
    ]),
    1,
  );
  near(off.off[2], 42.5, 1e-6);
  assert.ok(off.residual > 10);
  const fits = read(
    axis("linear", [
      [[0, 380], "100"],
      [[0, 40], "500"],
      [[0, 210.4], "300"],
    ]),
    1,
  );
  assert.ok(fits.residual < 0.3);
});

test("the four corners straighten a turned and skewed scan", () => {
  const corners: [Place, Place, Place, Place] = [
    [100, 90],
    [620, 130],
    [600, 470],
    [80, 400],
  ];
  const straight = straightener(corners);
  assert.ok(straight);
  const [topLeft, topRight, bottomRight, bottomLeft] = corners.map(straight);
  near(topLeft?.[0], 0, 0);
  near(topRight?.[1], 0, 0);
  near(bottomRight?.[0], topRight?.[0] ?? 0, 1e-6);
  near(bottomRight?.[1], bottomLeft?.[1] ?? 0, 1e-6);
  assert.equal(
    straightener([
      [0, 0],
      [10, 0],
      [20, 0],
      [0, 10],
    ]),
    undefined,
  );
});

const chart: Chart = {
  kind: "points",
  x: axis(
    "log10",
    [
      [[90, 380], "1000"],
      [[618, 380], "10000000"],
    ],
    "Cycles",
  ),
  y: axis(
    "linear",
    [
      [[90, 380], "100"],
      [[90, 40], "500"],
    ],
    "Stress",
  ),
  series: [
    {
      name: 'T1, "new"',
      axis: "y",
      points: [
        { at: [354, 210], made: "hand" },
        { at: [222, 125], made: "found", low: 142, high: 108 },
      ],
    },
  ],
};

test("one row for each point, from left to right, with its uncertainty and where it was read", () => {
  const axes = readChart(chart);
  assert.ok("straight" in axes);
  assert.equal(
    chartCsv(chart, axes, "Figure 5, doi:10.1/x"),
    [
      "series,x,y,x_uncertainty,y_uncertainty,y_low,y_high,estimated_from",
      '"T1, ""new""",10000,400,270,1.8,380,420,"Figure 5, doi:10.1/x"',
      '"T1, ""new""",100000,300,2700,1.8,,,"Figure 5, doi:10.1/x"',
      "",
    ].join("\n"),
  );
});

test("a drawing in the PDF is exact to its line, and a wrong known value makes every point less sure", () => {
  const value = (made: "hand" | "drawn", third?: string, spread?: number) => {
    const known = [
      ...chart.y.known.map((one) => (spread === undefined ? one : { ...one, spread })),
      ...(third ? [{ at: [90, 210] as Place, value: third }] : []),
    ];
    const other: Chart = {
      ...chart,
      y: { ...chart.y, known },
      series: [{ name: "a", axis: "y", points: [{ at: [354, 210], made }] }],
    };
    const axes = readChart(other);
    assert.ok("straight" in axes);
    return valuesOf(other, axes)[0]?.yUncertainty ?? 0;
  };
  // The known values that a person put are as exact as a click; those read with the drawing are as exact as it.
  near(value("drawn"), 400 / 340, 1e-6);
  assert.ok(value("drawn", undefined, 0) < 1e-9);
  near(value("hand"), Math.hypot(0.5, 1, 1) * (400 / 340), 1e-6);
  assert.ok(value("hand", "350") > 10 * value("hand"));
});

test("a value has the digits its uncertainty allows", () => {
  assert.equal(written(269.4837, 0.93), "269.48");
  assert.equal(written(43519.2, 565), "43520");
  assert.equal(written(0.0012345, 0.00002), "0.001234");
  assert.equal(written(5, undefined), "5");
});

test("the known value that is blamed: of three the last added, of four the one that is wrong", () => {
  const worst = (...known: [number, string][]) => {
    const read = readAxis(
      { label: "", scale: "linear", known: known.map(([y, value]) => ({ at: [0, y], value })) },
      1,
    );
    assert.ok(typeof read === "object");
    return [read.worst, Math.round(read.off[read.worst] ?? 0)];
  };
  assert.deepEqual(worst([380, "100"], [40, "500"], [210, "350"]), [2, 43]);
  assert.deepEqual(worst([380, "100"], [40, "550"], [210, "300"], [295, "200"]), [1, 43]);
});

test("as a paper prints it: the names of the axes, ± beside each value, and no column that says nothing", () => {
  const points = (...places: Place[]) => places.map((at) => ({ at, made: "hand" as const }));
  const chart: Chart = {
    kind: "points",
    x: axis(
      "log10",
      [
        [[0, 400], "1"],
        [[400, 400], "10000"],
      ],
      "Cycles, N",
    ),
    y: axis(
      "linear",
      [
        [[0, 400], "0"],
        [[0, 0], "400"],
      ],
      "Stress (MPa)",
    ),
    series: [{ name: "T1", axis: "y", points: points([200, 100], [100, 200]) }],
  };
  const table = (one: Chart) => {
    const done = readChart(one);
    assert.ok("straight" in done);
    return chartPaperCsv(one, done).trimEnd().split("\n");
  };
  const [head, ...rows] = table(chart);
  assert.equal(head, '"Cycles, N",±,Stress (MPa),±');
  assert.equal(rows.length, 2);
  assert.match(rows[0] ?? "", /^10,[\d.]+ %,200,[\d.]+$/);
  const two = table({
    ...chart,
    y2: axis(
      "linear",
      [
        [[400, 400], "0"],
        [[400, 0], "1"],
      ],
      "Ratio",
    ),
    series: [
      ...chart.series,
      { name: "R", axis: "y2", points: [{ at: [200, 200], made: "hand", low: 220, high: 180 }] },
    ],
  });
  assert.equal(two[0], 'Series,"Cycles, N",±,Stress (MPa),±,Ratio,±,From,To');
  assert.match(two[1] ?? "", /^T1,.*,200,[\d.]+,,,,$/);
  assert.match(two[3] ?? "", /^R,100,[\d.]+ %,,,0\.5,[\d.]+,0\.45,0\.55$/);
});

test("a histogram says between which values each bar counts; bars of names or of another kind do not", () => {
  const known = (axis: 0 | 1, ends: readonly [number, string][]) =>
    ends.map(([along, value]) => ({
      at: axis === 0 ? ([along, 380] as const) : ([90, along] as const),
      value,
    }));
  const counted: Chart = {
    kind: "histogram",
    x: {
      label: "Life (h)",
      scale: "linear",
      known: known(0, [
        [100, "0"],
        [500, "40"],
      ]),
    },
    y: {
      label: "Specimens",
      scale: "linear",
      known: known(1, [
        [380, "0"],
        [80, "30"],
      ]),
    },
    series: [
      {
        name: "All",
        axis: "y",
        points: [
          { at: [150, 280], made: "found", sides: [100, 200] },
          // Drawn by a person: its box says its sides.
          { at: [250, 180], made: "hand", bar: [50, 380] },
          // Only a click: its end, and nothing of its sides.
          { at: [350, 330], made: "hand" },
        ],
      },
    ],
  };
  const axes = readChart(counted);
  assert.ok("straight" in axes);
  const rows = chartCsv(counted, axes, "Figure 2")
    .trim()
    .split("\n")
    .map((row) => row.split(","));
  assert.deepEqual(rows[0], [
    "series",
    "x",
    "y",
    "x_uncertainty",
    "y_uncertainty",
    "x_low",
    "x_high",
    "estimated_from",
  ]);
  assert.deepEqual(
    rows.slice(1).map((row) => row.slice(5, 7)),
    [
      ["0", "10"],
      ["10", "20"],
      ["", ""],
    ],
  );
  assert.match(chartPaperCsv(counted, axes), /^Life \(h\),±,From,To,Specimens,±\n/);
  assert.ok(!chartCsv({ ...counted, kind: "bars" }, axes, "Figure 2").includes("x_low"));
});

test("a box plot gives the median with its quartiles and whiskers, and no median where none was seen", () => {
  const box = {
    quartiles: [180, 280],
    low: 330,
    high: 130,
    made: "tightened",
    sides: [100, 200],
  } as const;
  const plot: Chart = {
    kind: "boxes",
    x: {
      label: "Batch",
      scale: "category",
      known: [
        { at: [150, 380], value: "A" },
        { at: [350, 380], value: "B" },
      ],
    },
    y: {
      label: "Life (h)",
      scale: "linear",
      known: [
        { at: [90, 380], value: "0" },
        { at: [90, 80], value: "30" },
      ],
    },
    series: [
      {
        name: "All",
        axis: "y",
        points: [
          { ...box, at: [150, 230] },
          { ...box, at: [350, 230], unseen: true },
        ],
      },
    ],
  };
  const axes = readChart(plot);
  assert.ok("straight" in axes);
  const rows = chartCsv(plot, axes, "Figure 3").trim().split("\n");
  assert.equal(
    rows[0],
    "series,x,y,x_uncertainty,y_uncertainty,y_q1,y_q3,y_low,y_high,estimated_from",
  );
  assert.match(rows[1] ?? "", /^All,A,15,,[\d.]+,10,20,5,25,/);
  assert.match(rows[2] ?? "", /^All,B,,,,10,20,5,25,/);
  assert.match(chartPaperCsv(plot, axes), /^Batch,Life \(h\),±,Q1,Q3,From,To\n/);
});

test("a piece of a stacked bar is worth what it measures, with the doubt of both ends; one with a single end has no value", () => {
  const stacked: Chart = {
    kind: "stacked",
    x: { label: "Batch", scale: "category", known: [{ at: [150, 200], value: "A" }] },
    y: {
      label: "Share (%)",
      scale: "linear",
      known: [
        { at: [90, 200], value: "0" },
        { at: [90, 100], value: "50" },
      ],
    },
    series: [
      { name: "Fibre", axis: "y", points: [{ at: [150, 140], made: "found", foot: 200 }] },
      // Drawn by a person, from one end to the other.
      { name: "Resin", axis: "y", points: [{ at: [150, 100], made: "hand", bar: [20, 140] }] },
      { name: "Loss", axis: "y", points: [{ at: [150, 260], made: "found", foot: 200 }] },
      { name: "Voids", axis: "y", points: [{ at: [150, 90], made: "hand" }] },
    ],
  };
  const read = readChart(stacked);
  assert.ok("straight" in read);
  const values = valuesOf(stacked, read);
  assert.deepEqual(
    values.map(({ y, yFrom, yTo }) =>
      [y, yFrom, yTo].map((v) =>
        v === undefined || v === "" ? v : Math.round(Number(v) * 1e6) / 1e6,
      ),
    ),
    [
      [30, 0, 30],
      [20, 30, 50],
      [-30, -30, 0],
      ["", undefined, undefined],
    ],
  );
  const bars = valuesOf({ ...stacked, kind: "bars" }, read);
  assert.equal(Math.round(Number(bars[1]?.y)), 50);
  const ratio = (values[0]?.yUncertainty ?? 0) / (bars[0]?.yUncertainty ?? 1);
  assert.ok(Math.abs(ratio - Math.SQRT2) < 1e-9);
  const [head, first] = chartCsv(stacked, read, "Figure 2").split("\n");
  assert.equal(head, "series,x,y,x_uncertainty,y_uncertainty,y_from,y_to,estimated_from");
  assert.match(first ?? "", /^Fibre,A,30,,[\d.]+,0,30,Figure 2$/);
  assert.equal(chartPaperCsv(stacked, read).split("\n")[0], "Series,Batch,Share (%),±,From,To");
});
