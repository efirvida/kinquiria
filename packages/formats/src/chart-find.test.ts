import assert from "node:assert/strict";
import { test } from "node:test";
import { inkIn, likeColour, mainColours, pickedColour } from "./chart-colours.js";
import { type Chart, type Place, readChart, valuesOf } from "./chart-data.js";
import {
  type Colour,
  type FoundPoint,
  findBand,
  findBars,
  findErrorBar,
  findIntervals,
  findLine,
  findMarks,
  findPieces,
  type Pixels,
} from "./chart-find.js";
import { axisLine } from "./chart-frame.js";
import { chartPicture } from "./chart-picture.test.helper.js";

const BLUE: Colour = [0, 114, 178];
const ORANGE: Colour = [213, 94, 0];
const INK: Colour = [30, 30, 30];
const area = { left: 92, top: 42, right: 616, bottom: 378 };

const off = (found: FoundPoint | undefined, [x, y]: Place) =>
  found ? Math.hypot(found.at[0] - x, found.at[1] - y) : Number.POSITIVE_INFINITY;

/** Life against stress on a logarithmic axis: what the authors had. */
const LIFE = [
  2240, 4050, 7330, 13300, 24000, 43500, 78700, 143000, 258000, 467000, 845000, 1530000,
];
const stress = (n: number, i: number) => 790 * n ** -0.098 + 9 * Math.sin(i * 2.3);
const place = (n: number, s: number): Place => [
  90 + (Math.log10(n) - 3) * 132,
  380 - (s - 100) * 0.85,
];
const chart = (points: readonly FoundPoint[]): Chart => ({
  kind: "points",
  x: {
    label: "",
    scale: "log10",
    known: [
      { at: [90, 380], value: "10³" },
      { at: [618, 380], value: "10⁷" },
    ],
  },
  y: {
    label: "",
    scale: "linear",
    known: [
      { at: [90, 380], value: "100" },
      { at: [90, 40], value: "500" },
    ],
  },
  series: [{ name: "T1", axis: "y", points: points.map((point) => ({ ...point, made: "found" })) }],
});

test("marks with a line of their own colour through them: every one, within its uncertainty, on a logarithmic axis", () => {
  const p = chartPicture();
  p.line(
    LIFE.map((n) => place(n, 790 * n ** -0.098)),
    2,
    BLUE,
  );
  p.line(
    LIFE.map((n) => place(n, 760 * n ** -0.112)),
    2,
    ORANGE,
  );
  LIFE.forEach((n, i) => {
    p.disc(place(n, stress(n, i)), 5, BLUE);
    p.ring(place(n, 760 * n ** -0.112), 5, ORANGE);
  });
  const blue = findMarks(p.pixels, area, BLUE);
  assert.equal(blue.points.length, LIFE.length);
  const read = readChart(chart(blue.points));
  assert.ok("straight" in read);
  valuesOf(chart(blue.points), read).forEach((value, i) => {
    const [n = 0, s = 0] = [LIFE[i], stress(LIFE[i] ?? 0, i)];
    assert.ok(
      Math.abs(Number(value.x) - n) <= (value.xUncertainty ?? 0),
      `x ${i}: ${value.x} for ${n}`,
    );
    assert.ok(
      Math.abs(Number(value.y) - s) <= (value.yUncertainty ?? 0),
      `y ${i}: ${value.y} for ${s}`,
    );
  });
  const orange = findMarks(p.pixels, area, ORANGE);
  assert.equal(orange.points.length, LIFE.length);
  LIFE.forEach((n, i) => {
    assert.ok(off(orange.points[i], place(n, 760 * n ** -0.112)) < 1.1, `hollow ${i}`);
  });
});

test("two marks on each other are not given as one point: their place is said", () => {
  const p = chartPicture();
  for (const x of [150, 250, 350, 450]) p.disc([x, 200], 5, BLUE);
  p.disc([357, 203], 5, BLUE);
  const found = findMarks(p.pixels, area, BLUE);
  assert.equal(found.points.length, 3);
  assert.equal(found.unsure.length, 1);
  assert.ok(Math.abs((found.unsure[0]?.[0] ?? 0) - 353.5) < 1.5);
});

test("a line is followed through one of another colour, dashes are no gap, and what is hidden is not filled in", () => {
  const p = chartPicture();
  const curve = (x: number) => 210 + 90 * Math.sin(x / 70);
  const places = Array.from({ length: 261 }, (_, i): Place => [95 + i * 2, curve(95 + i * 2)]);
  p.line(places, 2.4, BLUE);
  p.line(
    [
      [100, 100],
      [600, 320],
    ],
    2.4,
    ORANGE,
  );
  const whole = findLine(p.pixels, area, BLUE, 10);
  assert.equal(whole.unsure.length, 0);
  assert.ok(whole.points.length > 45);
  for (const point of whole.points) {
    const [x, y] = point.at;
    assert.ok(Math.abs(y - curve(x)) < 1.2 + (point.spread ?? 0), `${x}: ${y} for ${curve(x)}`);
  }
  p.box(300, 60, 345, 370, [255, 255, 255]);
  const hidden = findLine(p.pixels, area, BLUE, 10);
  assert.equal(hidden.unsure.length, 1);
  assert.ok(hidden.points.every((point) => point.at[0] <= 301 || point.at[0] >= 344));
  const dashes = chartPicture();
  for (let x = 100; x < 600; x += 14)
    dashes.line(
      [
        [x, 200 + x / 10],
        [x + 8, 200 + (x + 8) / 10],
      ],
      2,
      INK,
    );
  const dashed = findLine(dashes.pixels, area, INK, 10);
  assert.equal(dashed.unsure.length, 0);
  assert.ok(dashed.points.length > 20);
  for (const { at } of dashed.points) assert.ok(Math.abs(at[1] - 200 - at[0] / 10) < 1);
});

test("two lines of one colour: the one that is followed does not jump to the other", () => {
  const p = chartPicture();
  p.line(
    [
      [95, 100],
      [610, 160],
    ],
    2,
    INK,
  );
  p.line(
    [
      [200, 300],
      [610, 340],
    ],
    2,
    INK,
  );
  for (const { at } of findLine(p.pixels, area, INK).points) assert.ok(at[1] < 165, String(at));
});

test("bars apart, bars that touch (a histogram), and their error bars", () => {
  const p = chartPicture();
  const tops = [120, 180, 90];
  tops.forEach((top, i) => {
    p.box(140 + i * 150, top, 190 + i * 150, 380, BLUE);
    p.box(164 + i * 150, top - 14, 166 + i * 150, top + 14, INK);
    p.box(160 + i * 150, top - 15, 170 + i * 150, top - 13.5, INK);
  });
  const apart = findBars(p.pixels, area, BLUE).points;
  assert.equal(apart.length, 3);
  tops.forEach((top, i) => {
    assert.ok(off(apart[i], [165 + i * 150, top]) < 1.1, `${apart[i]?.at} for ${top}`);
    const ends = findErrorBar(p.pixels, area, INK, apart[i]?.at ?? [0, 0], 1);
    assert.ok(
      ends && Math.abs(ends.high - (top - 15)) < 1.6 && Math.abs(ends.low - (top + 14)) < 1.6,
      JSON.stringify(ends),
    );
  });
  const touching = chartPicture();
  const steps = [300, 240, 130, 150, 260];
  steps.forEach((top, i) => {
    touching.box(120 + i * 60, top, 180 + i * 60, 380, ORANGE);
  });
  const histogram = findBars(touching.pixels, area, ORANGE).points;
  assert.equal(histogram.length, steps.length);
  steps.forEach((top, i) => {
    assert.ok(off(histogram[i], [150 + i * 60, top]) < 1.6, `${histogram[i]?.at} for ${top}`);
  });
});

test("the bars of a histogram: those of one height side by side are told apart, and an outline is one side", () => {
  const steps = [300, 240, 130, 130, 260, 260, 260, 340];
  for (const outline of [0, 1.5]) {
    const p = chartPicture();
    steps.forEach((top, i) => {
      p.box(120 + i * 50, top, 170 + i * 50, 380, ORANGE);
    });
    if (outline > 0)
      for (let i = 0; i <= steps.length; i++) {
        const top = Math.min(steps[i - 1] ?? 380, steps[i] ?? 380);
        p.box(120 + i * 50 - outline / 2, top, 120 + i * 50 + outline / 2, 380, INK);
      }
    const { points, unsure } = findIntervals(p.pixels, area, ORANGE);
    assert.equal(points.length, steps.length, `outline ${outline}`);
    points.forEach(({ at, sides }, i) => {
      assert.ok(Math.abs(at[1] - (steps[i] ?? 0)) < 1.6, `height of ${i}`);
      assert.ok(
        sides && Math.abs(sides[0] - 120 - i * 50) < 1.6 && Math.abs(sides[1] - 170 - i * 50) < 1.6,
        `${sides} for ${i}`,
      );
    });
    // Where one was cut in several, it is said to be looked at; an outline leaves nothing to cut.
    assert.equal(unsure.length, outline > 0 ? 0 : 2);
  }
});

test("the first and the last bar of a histogram, cut by the frame, are as wide as the others", () => {
  const p = chartPicture();
  const steps = [300, 200, 120, 240];
  steps.forEach((top, i) => {
    p.box(100 + i * 60, top, 160 + i * 60, 380, BLUE);
  });
  const { points } = findIntervals(p.pixels, { ...area, left: 103, right: 337 }, BLUE);
  assert.ok(Math.abs((points[0]?.sides?.[0] ?? 0) - 100) < 1);
  assert.ok(Math.abs((points[3]?.sides?.[1] ?? 0) - 340) < 1);
});

test("bars of different widths are left as they are", () => {
  const p = chartPicture();
  const boxes = [
    [120, 160, 200],
    [200, 255, 140],
    [300, 371, 260],
  ] as const;
  for (const [left, right, top] of boxes) p.box(left, top, right, 380, BLUE);
  assert.equal(findIntervals(p.pixels, area, BLUE).points.length, 3);
});

test("a point without error bars has none, and the colours of the series are proposed without the ink", () => {
  const p = chartPicture();
  p.line(
    [
      [90, 380],
      [618, 380],
    ],
    1.5,
    INK,
  );
  p.disc([200, 200], 5, BLUE);
  p.disc([300, 220], 5, ORANGE);
  p.disc([340, 220], 5, ORANGE);
  assert.equal(findErrorBar(p.pixels, area, BLUE, [200, 200], 5), undefined);
  assert.deepEqual(mainColours(p.pixels, area), [ORANGE, BLUE]);
  assert.deepEqual(findMarks(p.pixels, area, [0, 158, 115]).points, []);
});

test("the pieces of stacked bars: both ends of each, also under an outline, an axis or a number", () => {
  const GREEN: Colour = [0, 158, 115];
  // From the axis up: what each colour measures in each bar. The second bar has no green.
  const bars = [
    [90, 60, 45],
    [140, 70, 0],
    [40.5, 110.25, 80],
  ];
  const colours = [BLUE, ORANGE, GREEN];
  for (const outline of [0, 1.5]) {
    const p = chartPicture();
    bars.forEach((sizes, i) => {
      let foot = 380;
      sizes.forEach((size, k) => {
        if (size === 0) return;
        const [left, top] = [140 + i * 150, foot - size];
        p.box(left, top, left + 50, foot, colours[k] ?? INK);
        if (outline > 0)
          for (const y of [top, foot])
            p.line(
              [
                [left, y],
                [left + 50, y],
              ],
              outline,
              INK,
            );
        // A number that is printed on the piece.
        p.box(left + 20, foot - size / 2 - 4, left + 30, foot - size / 2 + 4, INK);
        foot = top;
      });
    });
    p.line(
      [
        [90, 380],
        [618, 380],
      ],
      1.5,
      INK,
    );
    colours.forEach((colour, k) => {
      const wanted = bars.flatMap((sizes, i) =>
        (sizes[k] ?? 0) === 0 ? [] : [{ i, size: sizes[k] ?? 0 }],
      );
      const { points } = findPieces(p.pixels, area, colour);
      assert.equal(points.length, wanted.length, `${k} ${outline}`);
      wanted.forEach(({ i, size }, n) => {
        const point = points[n];
        const foot = 380 - (bars[i] ?? []).slice(0, k).reduce((sum, one) => sum + one, 0);
        assert.ok(
          off(point, [165 + i * 150, foot - size]) < 1.1,
          `${point?.at} for ${foot - size}`,
        );
        assert.ok(Math.abs((point?.foot ?? 0) - foot) < 1.1, `${point?.foot} for ${foot}`);
      });
    });
  }
});

test("a band: its two edges, with a point on the line inside it, and what is under another colour is said", () => {
  const BAND: Colour = [160, 205, 230];
  const line = (x: number) => 220 + 60 * Math.sin(x / 90);
  const half = (x: number) => 15 + x / 30;
  const p = chartPicture();
  for (let x = 120; x < 580; x++) p.box(x, line(x) - half(x), x + 1, line(x) + half(x), BAND);
  // A grid over all of it, in a grey that is near the colour of the band.
  for (let y = 90; y < 380; y += 45) p.box(90, y, 618, y + 1, [176, 176, 176]);
  const alone = findBand(p.pixels, area, BAND, 20);
  p.line(
    Array.from({ length: 47 }, (_, i): Place => [120 + i * 10, line(120 + i * 10) + 4]),
    2,
    BLUE,
  );
  const within = findBand(p.pixels, area, BAND, 20);
  for (const [found, off] of [
    [alone, 0],
    [within, 4],
  ] as const) {
    assert.ok(found.points.length >= 23);
    assert.equal(found.unsure.length, 0);
    for (const { at, high, low } of found.points) {
      assert.ok(Math.abs((high ?? 0) - (line(at[0]) - half(at[0]))) < 1.6, `high at ${at[0]}`);
      assert.ok(Math.abs((low ?? 0) - (line(at[0]) + half(at[0]))) < 1.6, `low at ${at[0]}`);
      assert.ok(Math.abs(at[1] - line(at[0]) - off) < 1.6, `${at[1]} at ${at[0]}`);
    }
  }
  p.box(300, 100, 340, 200, ORANGE);
  assert.ok(findBand(p.pixels, area, BAND, 10).unsure.length >= 3);
  p.box(400, 45, 440, 375, ORANGE);
  assert.ok(findBand(p.pixels, area, BAND, 10).unsure.some(([x]) => Math.abs(x - 420) < 2));
});

/** The same picture as a scan gives it: a paper that is not white, and grain. */
function scanned({ width, height, data }: Pixels, grain: number): Pixels {
  let seed = 7;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < out.length; i += 4) {
    const all = (random() + random()) * grain;
    for (const [k, part] of [0.94, 0.93, 0.88].entries())
      out[i + k] = (data[i + k] ?? 0) * part + all + (random() * grain) / 3;
  }
  return { width, height, data: out };
}

test("a scan: its series is the first colour that is offered, and the marks and bars in black ink are found", () => {
  const p = chartPicture();
  for (let i = 0; i < 8; i++) p.disc([130 + i * 60, 300 - i * 25], 5, BLUE);
  const marks = scanned(p.pixels, 40);
  const [first] = mainColours(marks, area);
  assert.ok(first && Math.hypot(...first.map((v, i) => v - (BLUE[i] ?? 0))) < 30, `${first}`);
  const { points } = findMarks(marks, area, first);
  assert.equal(points.length, 8);
  points.forEach(({ at }, i) => {
    assert.ok(Math.hypot(at[0] - 130 - i * 60, at[1] - 300 + i * 25) < 1, `${at}`);
  });
  const bars = chartPicture();
  for (let i = 0; i < 6; i++) bars.box(130 + i * 75, 300 - i * 30, 170 + i * 75, 380, [0, 0, 0]);
  const found = findBars(scanned(bars.pixels, 40), area, [4, 3, 6]).points;
  assert.equal(found.length, 6);
  found.forEach(({ at }, i) => {
    assert.ok(Math.abs(at[1] - 300 + i * 30) < 1.6, `${at}`);
  });
});

test("a scan of a band: the paper is what the picture has most, and not white", () => {
  const p = chartPicture();
  const band: Colour = [160, 205, 230];
  for (let y = 90; y < 380; y += 45) p.box(90, y, 618, y + 1, [176, 176, 176]);
  p.box(120, 180, 580, 250, band);
  const { points } = findBand(scanned(p.pixels, 20), area, [150, 191, 202], 20);
  assert.ok(points.length > 20);
  for (const { high, low } of points)
    assert.ok(Math.abs((high ?? 0) - 180) < 1.6 && Math.abs((low ?? 0) - 250) < 1.6);
});

test("hollow marks that touch, and one whose outline is pale at a place, are found one by one", () => {
  const p = chartPicture();
  const row = Array.from({ length: 12 }, (_, i): Place => [150 + i * 12, 80]);
  for (const at of row) p.ring(at, 5, BLUE);
  p.ring([400, 200], 5, BLUE);
  p.box(404, 198, 406, 202, [90, 160, 205]);
  const { points, unsure } = findMarks(p.pixels, area, BLUE);
  assert.equal(unsure.length, 0);
  assert.equal(points.length, 13);
  row.forEach((at, i) => {
    assert.ok(off(points[i], at) < 1.5, `mark ${i}`);
  });
  assert.ok(off(points[12], [400, 200]) < 1.5);
});

test("to look for the colour of the paper finds nothing, however large it is", () => {
  const p = chartPicture(1400, 900);
  p.disc([200, 200], 5, BLUE);
  const whole = { left: 0, top: 0, right: 1400, bottom: 900 };
  assert.equal(findMarks(p.pixels, whole, [255, 255, 255]).points.length, 0);
});

test("the plot goes as far as the line of its axis, and not only to the values that were marked", () => {
  const p = chartPicture();
  p.box(90, 379, 618, 381, INK);
  p.box(89, 40, 91, 380, INK);
  const across = axisLine(p.pixels, [180, 383], [420, 382], 0);
  assert.ok(across && Math.abs(across[0] - 90) <= 2 && Math.abs(across[1] - 618) <= 2, `${across}`);
  const down = axisLine(p.pixels, [90, 300], [90, 120], 1);
  assert.ok(down && Math.abs(down[0] - 40) <= 2 && Math.abs(down[1] - 381) <= 2, `${down}`);
  assert.equal(axisLine(p.pixels, [180, 200], [420, 200], 0), undefined);
});

test("a press inside a hollow mark takes the colour of its outline; one far from everything, that of the paper", () => {
  const p = chartPicture();
  p.ring([300, 200], 5, BLUE);
  const picked = pickedColour(p.pixels, area, [300.5, 200.5]);
  assert.ok(likeColour(BLUE)(picked), `${picked}`);
  assert.deepEqual(pickedColour(p.pixels, area, [400, 100]), [255, 255, 255]);
});

test("a black series is offered as the ink, and another tone of a colour is not another series", () => {
  const p = chartPicture();
  for (let i = 0; i < 8; i++) {
    p.disc([130 + i * 50, 120], 5, INK);
    p.disc([130 + i * 50, 240], 6, [150, 205, 225]);
    p.disc([130 + i * 50, 240], 5, BLUE);
  }
  assert.deepEqual(mainColours(p.pixels, area), [BLUE]);
  assert.deepEqual(inkIn(p.pixels, area), INK);
});
