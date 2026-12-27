import assert from "node:assert/strict";
import { test } from "node:test";
import type { Place } from "./chart-data.js";
import { type DrawnShape, type DrawnWord, drawnChart, drawnPanels } from "./chart-drawn.js";

const SIZE = { width: 660, height: 440 };
const BLACK = [0, 0, 0] as const;
const BLUE = [0, 114, 178] as const;
const WHITE = [255, 255, 255] as const;
const line = (points: readonly Place[], stroke: DrawnShape["stroke"] = BLACK, dash?: string) => ({
  points,
  closed: false,
  ...(stroke === undefined ? {} : { stroke }),
  ...(dash === undefined ? {} : { dash }),
});
const box = (
  x: number,
  y: number,
  w: number,
  h: number,
  look: Partial<DrawnShape>,
): DrawnShape => ({
  points: [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ],
  closed: true,
  ...look,
});
const mark = ([x, y]: Place, size = 8): DrawnShape =>
  box(x - size / 2, y - size / 2, size, size, { fill: BLUE });
const word = (text: string, left: number, y: number): DrawnWord => ({
  text,
  left,
  right: left + text.length * 6,
  top: y - 5,
  bottom: y + 5,
});
/** The paper, a frame of four lines, marks along the axes and a grid. */
const FRAME: readonly DrawnShape[] = [
  box(0, 0, 660, 440, { fill: WHITE }),
  line([
    [90, 380],
    [618, 380],
  ]),
  line([
    [90, 40],
    [618, 40],
  ]),
  line([
    [90, 40],
    [90, 380],
  ]),
  line([
    [618, 40],
    [618, 380],
  ]),
  line([
    [222, 380],
    [222, 373],
  ]),
  line(
    [
      [90, 200],
      [618, 200],
    ],
    [200, 200, 200],
  ),
];
const PLACES: readonly Place[] = [
  [120, 100],
  [200.25, 150.5],
  [300, 210],
  [410, 260],
  [520, 330],
];

test("marks are taken by their middles, and the one before a word of the legend gives the name", () => {
  const drawn = drawnChart([...FRAME, ...PLACES.map((at) => mark(at)), mark([480, 60])], SIZE, [
    word("Toughened", 494, 60),
    word("T1", 552, 60),
  ]);
  assert.equal(drawn?.kind, "points");
  assert.deepEqual(drawn?.area, { left: 90, right: 618, top: 40, bottom: 380 });
  assert.equal(drawn?.series.length, 1);
  assert.equal(drawn?.series[0]?.name, "Toughened T1");
  assert.deepEqual(
    drawn?.series[0]?.points,
    PLACES.map((at) => ({ at, made: "drawn" })),
  );
});

test("a line that joins the marks is not a second series; one of the same colour that goes elsewhere is", () => {
  const joined = [...FRAME, line(PLACES, BLUE), ...PLACES.map((at) => mark(at))];
  assert.equal(drawnChart(joined, SIZE)?.series.length, 1);
  const fitted = PLACES.map(([x, y]): Place => [x, y - 20]);
  assert.equal(drawnChart([...joined, line(fitted, BLUE)], SIZE)?.series.length, 2);
});

test("an error bar goes with the mark it passes through", () => {
  const bars = PLACES.map(([x, y]) =>
    line(
      [
        [x, y - 15],
        [x, y + 10],
      ],
      BLUE,
    ),
  );
  const [series] =
    drawnChart([...FRAME, ...bars, ...PLACES.map((at) => mark(at))], SIZE)?.series ?? [];
  assert.deepEqual(series?.points[1], {
    at: [200.25, 150.5],
    low: 160.5,
    high: 135.5,
    made: "drawn",
  });
});

test("black lines are told apart by their strokes, also in the legend; a mark of the axis is no sample of it", () => {
  const other = PLACES.map(([x, y]): Place => [x, y + 30]);
  const drawn = drawnChart(
    [
      ...FRAME,
      line([
        [90, 80],
        [97, 80],
      ]),
      line(PLACES),
      line(other, BLACK, "4 2"),
      line([
        [110, 60],
        [135, 60],
      ]),
      line(
        [
          [110, 80],
          [135, 80],
        ],
        BLACK,
        "4 2",
      ),
    ],
    SIZE,
    [word("solid", 142, 60), word("dashed", 142, 80)],
  );
  assert.equal(drawn?.kind, "lines");
  assert.deepEqual(
    drawn?.series.map(({ name, points }) => [name, points[0]?.at]),
    [
      ["solid", [120, 100]],
      ["dashed", [120, 130]],
    ],
  );
});

test("a curve drawn in pieces is one, and two of one name are told apart", () => {
  const pieces = PLACES.slice(1).map((to, i) => line([PLACES[i] as Place, to]));
  const drawn = drawnChart(
    [
      ...FRAME,
      ...pieces,
      line(PLACES.map(([x, y]): Place => [x, y + 30])),
      line([
        [110, 60],
        [135, 60],
      ]),
    ],
    SIZE,
    [word("run", 142, 60)],
  );
  assert.deepEqual(
    drawn?.series.map(({ name, points }) => [name, points.length]),
    [
      ["run", 5],
      ["run (2)", 5],
    ],
  );
});

test("bars are read at the end that is not on their common height", () => {
  const tall = [50, 120, 80];
  const drawn = drawnChart(
    [...FRAME, ...tall.map((h, i) => box(150 + i * 100, 380 - h, 40, h, { fill: BLUE }))],
    SIZE,
  );
  assert.equal(drawn?.kind, "bars");
  assert.deepEqual(
    drawn?.series[0]?.points.map(({ at }) => at),
    [
      [170, 330],
      [270, 260],
      [370, 300],
    ],
  );
});

test("bars side by side with nothing between them are a histogram, each with its sides", () => {
  const heights = [40, 90, 150, 60, 20];
  const drawn = drawnChart(
    [...FRAME, ...heights.map((h, i) => box(150 + i * 40, 380 - h, 40, h, { fill: BLUE }))],
    SIZE,
  );
  assert.equal(drawn?.kind, "histogram");
  assert.deepEqual(
    drawn?.series[0]?.points.map(({ sides }) => sides),
    heights.map((_, i) => [150 + i * 40, 190 + i * 40]),
  );
});

test("nothing is taken from a drawing without a frame, or from one that only has short strokes", () => {
  assert.equal(
    drawnChart(
      PLACES.map((at) => mark(at)),
      SIZE,
    ),
    undefined,
  );
  const mesh = Array.from({ length: 30 }, (_, i) =>
    line(
      [
        [100 + i * 5, 100],
        [130 + i * 5, 130],
        [160 + i * 5, 120],
      ],
      [i * 8, 0, 0],
    ),
  );
  assert.equal(drawnChart([...FRAME, ...mesh], SIZE), undefined);
});

test("the charts of a figure with several, each with the numbers at its left and below it, in the order they are read", () => {
  const frame = (x: number, y: number) => box(x, y, 200, 120, { stroke: BLACK });
  const four = [frame(400, 220), frame(80, 220), frame(400, 41), frame(80, 40)];
  const legend = box(200, 60, 60, 30, { stroke: BLACK });
  const parts = drawnPanels([...four, legend], SIZE);
  assert.equal(parts.length, 4);
  const [first, second, third] = parts;
  assert.deepEqual([first?.left, first?.top], [0, 0]);
  // Most of the 120 pixels between two charts is of the one at the right.
  assert.equal(Math.round(first?.right ?? 0), 298);
  assert.equal(first?.right, second?.left);
  assert.equal(second?.right, 660);
  // And most of what is between two rows is of the one above.
  assert.ok((first?.bottom ?? 0) > 195 && (first?.bottom ?? 0) < 215);
  assert.equal(third?.bottom, 440);
  assert.deepEqual(drawnPanels(FRAME, SIZE), []);
});

test("boxes one over another in the same places are stacked bars, each piece with both ends and its name", () => {
  const ORANGE = [213, 94, 0] as const;
  const bars = [
    [90, 60],
    [140, 0],
    [40, 110],
  ];
  const drawn = drawnChart(
    [
      ...FRAME,
      ...bars.flatMap(([a = 0, b = 0], i) => [
        box(150 + i * 120, 380 - a, 60, a, { fill: BLUE }),
        ...(b === 0 ? [] : [box(150 + i * 120, 380 - a - b, 60, b, { fill: ORANGE })]),
      ]),
    ],
    SIZE,
  );
  assert.equal(drawn?.kind, "stacked");
  assert.deepEqual(
    drawn?.series.map(({ points }) => points.map(({ at, foot }) => [at[0], at[1], foot])),
    [
      [
        [180, 290, 380],
        [300, 240, 380],
        [420, 340, 380],
      ],
      [
        [180, 230, 290],
        [420, 230, 340],
      ],
    ],
  );
  // Bars side by side are not.
  const beside = drawnChart(
    [
      ...FRAME,
      ...bars.flatMap(([a = 0, b = 0], i) => [
        box(150 + i * 120, 380 - a, 40, a, { fill: BLUE }),
        box(190 + i * 120, 380 - b - 5, 40, b + 5, { fill: ORANGE }),
      ]),
    ],
    SIZE,
  );
  assert.equal(beside?.kind, "bars");
});
