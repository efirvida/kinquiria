import assert from "node:assert/strict";
import { test } from "node:test";
import { type Chart, chartCsv, chartPaperCsv, readChart, valuesOf } from "./chart-data.js";
import type { Colour } from "./chart-find.js";
import { cellsOf, findMap, mapColours, scaleColours } from "./chart-map.js";
import { chartPicture } from "./chart-picture.test.helper.js";

const VIRIDIS: readonly Colour[] = [
  [68, 1, 84],
  [59, 82, 139],
  [33, 145, 140],
  [94, 201, 98],
  [253, 231, 37],
];
const RED_BLUE: readonly Colour[] = [
  [5, 48, 97],
  [146, 197, 222],
  [247, 247, 247],
  [244, 165, 130],
  [103, 0, 31],
];
/** The colour of a part of the scale, from 0 to 1. */
const shade = (ramp: readonly Colour[], part: number): Colour => {
  const at = Math.min(0.99999, Math.max(0, part)) * (ramp.length - 1);
  const [a, b] = [ramp[Math.floor(at)] ?? [0, 0, 0], ramp[Math.floor(at) + 1] ?? [0, 0, 0]];
  return a.map((one, k) => Math.round(one + ((b[k] ?? 0) - one) * (at % 1))) as unknown as Colour;
};
/** Five columns and four rows, from 0 to 200. */
const LIFE = [
  [182, 141, 96, 60, 22],
  [160, 118, 80, 41, 15],
  [121, 90, 52, 30, 9],
  [75, 48, 33, 12, 4],
];
const INK: Colour = [20, 20, 20];
interface Look {
  readonly ramp?: readonly Colour[];
  readonly gap?: number;
  readonly numbers?: boolean;
  readonly bands?: number;
  readonly noise?: number;
}
function picture({ ramp = VIRIDIS, gap = 0, numbers = false, bands = 0, noise = 0 }: Look) {
  const p = chartPicture();
  const of = (part: number) =>
    shade(ramp, bands === 0 ? part : (Math.min(bands - 1, Math.floor(part * bands)) + 0.5) / bands);
  LIFE.forEach((row, j) => {
    row.forEach((value, i) => {
      const [x, y] = [90 + i * 80, 40 + j * 80];
      p.box(x + gap, y + gap, x + 80 - gap, y + 80 - gap, of(value / 200));
      if (numbers) p.box(x + 30, y + 34, x + 50, y + 46, INK);
    });
  });
  for (let y = 40; y < 360; y++) p.box(530, y, 550, y + 1, of(1 - (y + 0.5 - 40) / 320));
  p.line(
    [
      [530, 40],
      [550, 40],
      [550, 360],
      [530, 360],
      [530, 40],
    ],
    1,
    INK,
  );
  if (noise > 0)
    // The same noise each time.
    for (let i = 0, next = 7; i < p.pixels.data.length; i++) {
      if (i % 4 === 3) continue;
      next = (next * 48271) % 2147483647;
      p.pixels.data[i] = (p.pixels.data[i] ?? 0) + ((next / 2147483647) * 2 - 1) * noise;
    }
  return p.pixels;
}
const SCALE = {
  label: "Life (kcycles)",
  scale: "linear",
  known: [
    { at: [540, 320], value: "25" },
    { at: [540, 80], value: "175" },
  ],
} as const;
function mapOf(look: Look) {
  const pixels = picture(look);
  const seen = scaleColours(pixels, SCALE);
  const grid = findMap(pixels, seen);
  assert.ok(grid);
  const chart: Chart = {
    kind: "map",
    x: {
      label: "Frequency (Hz)",
      scale: "linear",
      known: [
        { at: [130, 360], value: "5" },
        { at: [450, 360], value: "25" },
      ],
    },
    y: {
      label: "Temperature (°C)",
      scale: "linear",
      known: [
        { at: [90, 320], value: "20" },
        { at: [90, 80], value: "80" },
      ],
    },
    c: { ...SCALE, seen },
    series: [
      {
        name: "Life",
        axis: "y",
        points: mapColours(pixels, grid.area, grid.columns ?? 1, grid.rows ?? 1).map((one) => ({
          ...one,
          made: "found" as const,
        })),
      },
    ],
  };
  const read = readChart(chart);
  assert.ok("straight" in read, JSON.stringify(read));
  return { pixels, chart, read, grid };
}

for (const [name, look, most] of [
  ["alone", {}, 2],
  ["with a line between its cells", { gap: 1.5 }, 2],
  ["with a number on each cell", { numbers: true }, 2],
  ["from blue to red over white", { ramp: RED_BLUE }, 2],
  ["with the noise of a compressed picture", { noise: 5 }, 3],
] as const)
  test(`a map of colour ${name}: its cells are found, and each has the value of its colour`, () => {
    const { chart, read, grid } = mapOf(look);
    assert.deepEqual([grid.columns, grid.rows], [5, 4]);
    for (const [side, at] of Object.entries({ left: 90, top: 40, right: 490, bottom: 360 }))
      assert.ok(Math.abs(grid.area[side as "left"] - at) <= 2.5, `${side} ${JSON.stringify(grid)}`);
    const values = valuesOf(chart, read);
    assert.equal(values.length, 20);
    for (const value of values) {
      const [i, j] = [
        Math.round((Number(value.x) - 5) / 5),
        Math.round((80 - Number(value.y)) / 20),
      ];
      const truth = LIFE[j]?.[i] ?? Number.NaN;
      const off = Math.abs(Number(value.z) - truth);
      assert.ok(off <= most, `${value.z} for ${truth}`);
      assert.ok(off <= (value.zUncertainty ?? 0), `${off} within ${value.zUncertainty}`);
    }
  });

test("a scale of bands gives the middle of a band, and its half as what is not known", () => {
  const { chart, read } = mapOf({ bands: 8 });
  for (const value of valuesOf(chart, read)) {
    const [i, j] = [Math.round((Number(value.x) - 5) / 5), Math.round((80 - Number(value.y)) / 20)];
    const truth = LIFE[j]?.[i] ?? Number.NaN;
    assert.ok(
      Math.abs(Number(value.z) - truth) <= (value.zUncertainty ?? 0),
      `${value.z} ${truth}`,
    );
    assert.ok((value.zUncertainty ?? 0) > 11 && (value.zUncertainty ?? 0) < 16);
  }
});

test("a colour that is not on the scale has no value, and the table leaves it empty", () => {
  const { chart, read } = mapOf({});
  const [series] = chart.series;
  assert.ok(series);
  const points = [
    { at: [130, 80], made: "hand", colour: [255, 255, 255] },
    { at: [210, 80], made: "hand", colour: [200, 30, 30] },
    { at: [290, 80], made: "hand", colour: [33, 145, 140] },
  ] as const;
  const some = { ...chart, series: [{ ...series, points }] };
  assert.deepEqual(
    valuesOf(some, read).map(({ z }) => (z === "" ? z : Math.round(Number(z)))),
    ["", "", 100],
  );
  const [head, first, , third] = chartCsv(some, read, "Figure 4").split("\n");
  assert.equal(head, "series,x,y,x_uncertainty,y_uncertainty,z,z_uncertainty,estimated_from");
  assert.match(first ?? "", /^Life,5,80,[\d.]+,[\d.]+,,,Figure 4$/);
  assert.match(third ?? "", /^Life,15,80,[\d.]+,[\d.]+,100(\.\d)?,[\d.]+,Figure 4$/);
  assert.equal(
    chartPaperCsv(some, read).split("\n")[0],
    "Frequency (Hz),±,Temperature (°C),±,Life (kcycles),±",
  );
});

test("a scale whose values are beside its bar cannot be read, and a map that changes little by little has no cells", () => {
  const pixels = picture({});
  const beside = {
    ...SCALE,
    known: SCALE.known.map((one) => ({ ...one, at: [580, one.at[1]] as const })),
  };
  const read = readChart({
    kind: "map",
    x: { label: "", scale: "category", known: [{ at: [130, 360], value: "A" }] },
    y: SCALE,
    c: { ...beside, seen: scaleColours(pixels, beside) },
  });
  assert.deepEqual(read, { axis: "c", problem: "colours" });
  const p = chartPicture();
  for (let x = 90; x < 490; x++) p.box(x, 40, x + 1, 360, shade(VIRIDIS, (x - 90) / 400));
  assert.equal(
    cellsOf(p.pixels, { left: 90, top: 40, right: 490, bottom: 360 }).columns,
    undefined,
  );
});
