import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Chart,
  type ChartScale,
  type Place,
  type ReadChart,
  readChart,
} from "./chart-data.js";
import type { Colour } from "./chart-find.js";
import { chartPicture } from "./chart-picture.test.helper.js";
import {
  type ChartTrace,
  curveOf,
  type FitForm,
  fitLatex,
  fitPython,
  fitTrace,
  measure,
  tighten,
  tightenedBy,
  tracePoints,
} from "./chart-trace.js";

const BLUE: Colour = [0, 114, 178];
const ORANGE: Colour = [213, 94, 0];
const area = { left: 92, top: 42, right: 616, bottom: 378 };

/** Axes over the area: x from `x[0]` to `x[1]`, y the same. */
function axes(x: [number, number], y: [number, number], xs: ChartScale = "linear", ys = xs) {
  const chart: Pick<Chart, "x" | "y"> = {
    x: {
      label: "x",
      scale: xs,
      known: [
        { at: [100, 370], value: String(x[0]) },
        { at: [600, 370], value: String(x[1]) },
      ],
    },
    y: {
      label: "y",
      scale: ys,
      known: [
        { at: [100, 370], value: String(y[0]) },
        { at: [100, 50], value: String(y[1]) },
      ],
    },
  };
  const read = readChart(chart);
  assert.ok("straight" in read);
  return read;
}
const place = (read: ReadChart, x: number, y: number): Place => [
  read.x.place(x) ?? 0,
  read.y.place(y) ?? 0,
];
const range = (from: number, to: number, count: number) =>
  Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));
const trace = (knots: readonly Place[], more: Partial<ChartTrace> = {}): ChartTrace => ({
  knots,
  smooth: true,
  as: "along",
  count: 21,
  ...more,
});
const wave = (x: number) => 210 + 90 * Math.sin(x / 70);
const offLine = (line: readonly Place[], of: (x: number) => number) =>
  line.map(([x, y]) => Math.abs(y - of(x)));

test("a curve goes through every place, and two places give a straight line", () => {
  const knots: Place[] = [
    [100, 300],
    [180, 120],
    [200, 130],
    [420, 260],
  ];
  const line = curveOf({ knots, smooth: true });
  for (const knot of knots)
    assert.ok(line.some((at) => Math.hypot(at[0] - knot[0], at[1] - knot[1]) < 1e-6));
  const straight = curveOf({ knots: [knots[0], knots[3]] as Place[], smooth: true });
  for (const [x, y] of straight) assert.ok(Math.abs(y - (300 - ((x - 100) * 40) / 320)) < 1e-6);
  assert.equal(curveOf({ knots: [knots[0], knots[0]] as Place[], smooth: true }).length, 1);
});

test("a line drawn by eye goes to the ink beside it", () => {
  const { pixels, line } = chartPicture();
  line(
    range(110, 590, 200).map((x) => [x, wave(x)]),
    2,
    BLUE,
  );
  // Seven places, each some pixels off, as a hand puts them.
  const off = [5, -6, 4, -5, 6, -4, 5];
  const knots = range(115, 585, 7).map((x, i): Place => [x, wave(x) + (off[i] ?? 0)]);
  const drawn = offLine(curveOf({ knots, smooth: true }), wave);
  const tight = tighten(pixels, area, { knots, smooth: true }, [ORANGE, BLUE]);
  assert.ok(tight);
  assert.deepEqual(tight.colour, BLUE);
  assert.deepEqual(tight.unseen, []);
  assert.ok(Math.max(...drawn) > 5);
  assert.ok(
    Math.max(...offLine(tight.line, wave)) < 1.2,
    `${Math.max(...offLine(tight.line, wave))}`,
  );
});

test("another line of the same colour that crosses does not lead it away, and a hidden part follows the hand", () => {
  const { pixels, line, box } = chartPicture();
  const up = (x: number) => 340 - 0.5 * (x - 100);
  const down = (x: number) => 80 + 0.5 * (x - 100);
  for (const of of [up, down])
    line(
      [
        [110, of(110)],
        [590, of(590)],
      ],
      2,
      BLUE,
    );
  // A legend over the line.
  box(180, 260, 240, 320, [255, 255, 255]);
  const knots: Place[] = [
    [120, up(120) + 4],
    [350, up(350) - 4],
    [580, up(580) + 4],
  ];
  const tight = tighten(pixels, area, { knots, smooth: true }, [BLUE]);
  assert.ok(tight);
  const { kept = [] } =
    tightenedBy(trace(knots, { tight: tight.line, unseen: tight.unseen })) ?? {};
  assert.equal(kept.length, 1);
  assert.ok(Math.abs((kept[0]?.[0][0] ?? 0) - 180) < 5);
  assert.ok(Math.abs((kept[0]?.[1][0] ?? 0) - 240) < 5);
  assert.ok(Math.max(...offLine(tight.line, up)) < 3, `${Math.max(...offLine(tight.line, up))}`);
  // The points of the hidden part are the person's, and the others are of the ink.
  const points = tracePoints(trace(knots, { tight: tight.line, unseen: tight.unseen, count: 41 }));
  for (const { at, made } of points) {
    if (at[0] > 190 && at[0] < 230) assert.equal(made, "hand");
    if (at[0] < 170 || at[0] > 250) assert.equal(made, "tightened");
  }
  const spread = (from: number) => points.find(({ at }) => at[0] > from)?.spread ?? 0;
  assert.ok(spread(205) > spread(300));
});

test("dashes are one line, and nothing beside the drawing is said to be nothing", () => {
  const { pixels, line } = chartPicture();
  for (let x = 110; x < 590; x += 14)
    line(
      [
        [x, 200],
        [x + 8, 200],
      ],
      2,
      BLUE,
    );
  const knots: Place[] = [
    [115, 205],
    [350, 196],
    [585, 204],
  ];
  const tight = tighten(pixels, area, { knots, smooth: true }, [BLUE]);
  assert.ok(tight);
  assert.deepEqual(tight.unseen, []);
  assert.ok(Math.max(...offLine(tight.line, () => 200)) < 1);
  const away = knots.map(([x, y]): Place => [x, y + 100]);
  assert.equal(tighten(pixels, area, { knots: away, smooth: true }, [BLUE, ORANGE]), undefined);
});

test("points along a line are as far one from the next, and its corners are where they were put", () => {
  const knots: Place[] = [
    [100, 300],
    [200, 300],
    [200, 200],
  ];
  const along = tracePoints(trace(knots, { smooth: false, count: 5 }));
  assert.deepEqual(
    along.map(({ at }) => at.map((v) => Math.round(v))),
    [
      [100, 300],
      [150, 300],
      [200, 300],
      [200, 250],
      [200, 200],
    ],
  );
  assert.ok(along.every(({ made, traced }) => made === "hand" && traced === true));
  // Going up, a place beside the line is far above or below it.
  assert.ok((along[3]?.spread ?? 0) > (along[1]?.spread ?? 0) * 5);
  assert.deepEqual(
    tracePoints(trace(knots, { smooth: false, as: "corners" })).map(({ at }) => at),
    knots,
  );
});

const FORMS: readonly [FitForm, readonly number[], (x: number) => number][] = [
  ["linear", [3, -0.2], (x) => 3 - 0.2 * x],
  ["power", [3.4, 0.75], (x) => 3.4 * x ** 0.75],
  ["exponential", [12, -0.3], (x) => 12 * Math.exp(-0.3 * x)],
  ["logarithmic", [2, 1.5], (x) => 2 + 1.5 * Math.log(x)],
  ["polynomial", [1, 2, -0.15], (x) => 1 + 2 * x - 0.15 * x * x],
  ["polynomial", [5, -3, 0.9, -0.06], (x) => 5 - 3 * x + 0.9 * x ** 2 - 0.06 * x ** 3],
];
for (const [form, terms, of] of FORMS)
  test(`a line gives back the function it was drawn from: ${form} ${terms.length}`, () => {
    const xs = range(1, 10, 40);
    const ys = xs.map(of);
    const read = axes([0, 10], [Math.min(...ys) - 1, Math.max(...ys) + 1]);
    const knots = xs.map((x) => place(read, x, of(x)));
    const fit = fitTrace(read, { name: "a", axis: "y" }, trace(knots), form, {
      x: "linear",
      y: "linear",
    });
    assert.ok(typeof fit === "object", String(fit));
    fit.terms.forEach((term, i) => {
      const own = terms[i] ?? 0;
      assert.ok(Math.abs(term - own) < Math.max(0.01, Math.abs(own) * 0.02), `${fit.terms}`);
    });
    const high = Math.max(...ys.map(Math.abs));
    assert.ok(fit.farthest < high * 0.005, `${fit.farthest}`);
    assert.ok(Math.abs(fit.from - 1) < 1e-6 && Math.abs(fit.to - 10) < 1e-6);
  });

test("on logarithmic axes a power is a straight line, however many tenfolds it crosses", () => {
  const read = axes([0.01, 10000], [0.1, 10000], "log10");
  const of = (x: number) => 3.4 * x ** 0.75;
  const knots = [place(read, 0.02, of(0.02)), place(read, 5000, of(5000))];
  const scales = { x: "log10", y: "log10" } as const;
  const fit = fitTrace(read, { name: "a", axis: "y" }, trace(knots), "power", scales);
  assert.ok(typeof fit === "object");
  assert.ok(Math.abs((fit.terms[0] ?? 0) - 3.4) < 0.01);
  assert.ok(Math.abs((fit.terms[1] ?? 0) - 0.75) < 0.001);
});

test("a form that cannot be says why", () => {
  const read = axes([-5, 5], [-5, 5]);
  const series = { name: "a", axis: "y" } as const;
  const linear = { x: "linear", y: "linear" } as const;
  const line = trace([place(read, -4, 1), place(read, 4, 3)]);
  assert.equal(fitTrace(read, series, line, "power", linear), "sign");
  assert.equal(fitTrace(read, series, line, "linear", { x: "date", y: "linear" }), "axis");
  const back = trace([place(read, -4, 1), place(read, 4, 3), place(read, -4, 4)]);
  assert.equal(fitTrace(read, series, back, "linear", linear), "turns");
  assert.equal(typeof fitTrace(read, series, line, "exponential", linear), "object");
});

test("a function is written as LaTeX and as Python", () => {
  const fit = { from: 1, to: 2, farthest: 0, size: 1 };
  const power = { ...fit, form: "power", terms: [3.4, -0.75] } as const;
  assert.equal(fitLatex(power), "y = 3.4\\,x^{-0.75}");
  assert.equal(fitPython(power), "y = 3.4 * x ** (-0.75)");
  const square = { ...fit, form: "polynomial", terms: [1, -2, 0.00001] } as const;
  assert.equal(fitLatex(square), "y = 1 - 2\\,x + 1\\times 10^{-5}\\,x^{2}");
  assert.equal(fitPython(square), "y = 1 - 2 * x + 0.00001 * x**2");
  const log = { ...fit, form: "logarithmic", terms: [1, 2] } as const;
  assert.equal(fitLatex(log), "y = 1 + 2\\ln x");
  assert.equal(fitPython(log), "y = 1 + 2 * np.log(x)");
  const falls = { ...fit, form: "exponential", terms: [12, -0.3] } as const;
  assert.equal(fitLatex(falls), "y = 12\\,e^{-0.3\\,x}");
  assert.equal(fitPython(falls), "y = 12 * np.exp(-0.3 * x)");
});

test("what is measured between two places is in the values of the axes", () => {
  const series = { name: "a", axis: "y", points: [] } as const;
  const linear = { x: "linear", y: "linear" } as const;
  const read = axes([0, 10], [0, 100]);
  const one = measure(read, series, place(read, 2, 20), place(read, 6, 80), linear);
  assert.ok(Math.abs((one.x?.by ?? 0) - 4) < 1e-9 && Math.abs((one.y?.by ?? 0) - 60) < 1e-9);
  assert.ok(Math.abs((one.y?.times ?? 0) - 4) < 1e-9);
  assert.equal(one.slope?.of, "unit");
  assert.ok(Math.abs((one.slope?.value ?? 0) - 15) < 1e-9);
  assert.ok((one.y?.unsure ?? 0) > 0);
  const logs = axes([1, 1000], [1, 1000], "log10");
  const scales = { x: "log10", y: "log10" } as const;
  const two = measure(logs, series, place(logs, 1, 1), place(logs, 1000, 100), scales);
  assert.equal(two.slope?.of, "power");
  assert.ok(Math.abs((two.slope?.value ?? 0) - 2 / 3) < 1e-9);
});
