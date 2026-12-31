import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import type { LibraryApp } from "./library-app.ts";

/** The chart of chart-data.js: a logarithmic x from 10³ to 10⁷ and a linear y from 100 to 500, on 660 by 440 pixels. */
export const WIDTH = 660;
export const HEIGHT = 440;
export const px = (cycles: number) => 90 + (Math.log10(cycles) - 3) * 132;
export const py = (stress: number) => 380 - (stress - 100) * 0.85;
const series = (k: number, b: number, seed: number, n: number) =>
  Array.from({ length: n }, (_, i): [number, number] => {
    const l = 3.35 + i * (3.35 / (n - 1));
    return [10 ** l, k * 10 ** (-b * l) + 9 * Math.sin(i * seed)];
  });
export const TOUGHENED = series(790, 0.098, 2.3, 14);
export const BASELINE = series(760, 0.112, 1.7, 12);
export const BLUE = [0, 114, 178] as const;
export const ORANGE = [213, 94, 0] as const;

export const FIT = (cycles: number) => 790 * cycles ** -0.098;

type Ink = readonly [number, number, number];
function png(paint: (dot: (x: number, y: number, ink: Ink) => void) => void): Buffer {
  const row = WIDTH * 3 + 1;
  const raw = Buffer.alloc(row * HEIGHT, 255);
  for (let y = 0; y < HEIGHT; y++) raw[y * row] = 0;
  paint((x, y, ink) => {
    if (x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT) raw.set(ink, y * row + 1 + x * 3);
  });
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(WIDTH, 0);
  head.writeUInt32BE(HEIGHT, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const BLACK: Ink = [26, 26, 26];
/** The frame of a chart: its four lines, two pixels thick. */
const frame = (dot: (x: number, y: number, ink: Ink) => void) => {
  for (let x = 89; x < 619; x++) for (const y of [39, 40, 379, 380]) dot(x, y, BLACK);
  for (let y = 39; y < 381; y++) for (const x of [89, 90, 617, 618]) dot(x, y, BLACK);
};
/** The picture of the chart: its frame, its marks along the axes and a disc for each point. */
export const chartPicture = (lines = false): Buffer =>
  png((dot) => {
    const box = (x0: number, y0: number, x1: number, y1: number, ink: Ink) => {
      for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) dot(x, y, ink);
    };
    frame(dot);
    for (let e = 4; e < 7; e++) box(px(10 ** e) - 1, 373, px(10 ** e) + 1, 380, BLACK);
    for (const v of [200, 300, 400]) box(90, py(v) - 1, 97, py(v) + 1, BLACK);
    // The line of the authors, a power law, that goes through the first series.
    if (lines) for (let x = px(2200); x < px(5.4e6); x += 0.25) dot(Math.round(x), Math.round(py(FIT(10 ** ((x - 90) / 132 + 3)))), BLUE), dot(Math.round(x), Math.round(py(FIT(10 ** ((x - 90) / 132 + 3)))) + 1, BLUE);
    for (const [points, ink] of [[TOUGHENED, BLUE], [BASELINE, ORANGE]] as const)
      for (const [n, s] of points)
        for (let y = -6; y <= 6; y++)
          for (let x = -6; x <= 6; x++)
            if (Math.hypot(Math.round(px(n)) + x + 0.5 - px(n), Math.round(py(s)) + y + 0.5 - py(s)) <= 5) dot(Math.round(px(n)) + x, Math.round(py(s)) + y, ink);
  });

type Known = { at?: [number, number]; value: string };
export const X = { label: "Cycles to failure", scale: "log10", known: [{ at: [90, 380], value: "1000" }, { at: [618, 380], value: "10000000" }] as Known[] };
export const Y = { label: "Stress amplitude (MPa)", scale: "linear", known: [{ at: [90, 380], value: "100" }, { at: [90, 40], value: "500" }] as Known[] };
const points = (list: [number, number][]) => list.map(([n, s]) => ({ at: [px(n), py(s)], made: "found" }));
export const SERIES = (first = TOUGHENED.length, second = BASELINE.length) => [
  { name: "Toughened T1", axis: "y", colour: BLUE, points: points(TOUGHENED.slice(0, first)) },
  { name: "Baseline", axis: "y", colour: ORANGE, points: points(BASELINE.slice(0, second)) },
];
export const CHART_PATH = "data/charts/wang2022-figure-5.chart.json";

/** The bars of chart-data.js: a blue one and an orange one for each environment, from 0 to 200. */
export const BARS = [["Dry", 168, 121], ["Humid", 139, 88], ["Salt", 117, 71]] as const;
export const barTop = (value: number) => 380 - value * 1.6;
export const barsPicture = (): Buffer =>
  png((dot) => {
    BARS.forEach(([, a, b], i) => {
      for (const [left, value, ink] of [[140 + i * 160, a, BLUE], [190 + i * 160, b, ORANGE]] as const)
        for (let y = Math.round(barTop(value)); y < 380; y++) for (let x = left; x < left + 46; x++) dot(x, y, ink);
    });
    for (let x = 89; x < 619; x++) dot(x, 380, BLACK);
  });
/** The same on their side (chart-data.html #kind-lying): the names are down, and the values across. */
export const lyingEnd = (value: number) => 90 + value * 2.64;
export const lyingTop = (i: number) => 62 + i * 106;
export const lyingPicture = (): Buffer =>
  png((dot) => {
    BARS.forEach(([, a, b], i) => {
      for (const [top, value, ink] of [[lyingTop(i), a, BLUE], [lyingTop(i) + 42, b, ORANGE]] as const)
        for (let x = 90; x < Math.round(lyingEnd(value)); x++) for (let y = top; y < top + 38; y++) dot(x, y, ink);
    });
    for (let y = 40; y < 381; y++) dot(90, y, BLACK);
  });
const LYING_X = { label: "Mean life (kcycles)", scale: "linear", known: [{ at: [90, 380], value: "0" }, { at: [618, 380], value: "200" }] };
/** Three batches (chart-data.html #data-boxes): lower whisker, quartile, median, quartile and upper whisker. */
export const BOXES = [["A", 40, 72, 96, 118, 160], ["B", 58, 90, 112, 141, 178], ["C", 22, 48, 63, 88, 120]] as const;
export const boxTop = (value: number) => 380 - value * 1.6;
export const boxMiddle = (i: number) => 188 + i * 160;
/** `blind`: the batch whose median is not drawn. */
export const boxesPicture = (blind?: number): Buffer =>
  png((dot) => {
    const across = (y: number, x: number, half: number) => {
      for (let i = x - half; i <= x + half; i++) dot(i, Math.round(y), BLACK);
    };
    const up = (x: number, a: number, b: number) => {
      for (let y = Math.round(boxTop(b)); y <= Math.round(boxTop(a)); y++) dot(x, y, BLACK);
    };
    BOXES.forEach(([, low, q1, median, q3, high], i) => {
      const x = boxMiddle(i);
      for (const value of [low, high]) across(boxTop(value), x, 18);
      for (const value of i === blind ? [q1, q3] : [q1, median, q3]) across(boxTop(value), x, 36);
      up(x, low, q1);
      up(x, q3, high);
      for (const side of [x - 36, x + 36]) up(side, q1, q3);
    });
    for (let x = 89; x < 619; x++) dot(x, 380, BLACK);
  });
export const BOX_AXES = {
  kind: "boxes",
  x: { label: "Batch", scale: "category", known: BOXES.map(([value], i) => ({ at: [boxMiddle(i), 380], value })) },
  y: { label: "Life (kcycles)", scale: "linear", known: [{ at: [90, 380], value: "0" }, { at: [90, 60], value: "200" }] },
  series: [{ name: "Life", axis: "y", points: [] }],
};
/** The boxes on their side: a batch every 100 pixels down, and the values across. */
export const lyingBoxMiddle = (i: number) => 90 + i * 100;
export const lyingBoxesPicture = (): Buffer =>
  png((dot) => {
    const down = (value: number, y: number, half: number) => {
      for (let i = y - half; i <= y + half; i++) dot(Math.round(lyingEnd(value)), i, BLACK);
    };
    const across = (y: number, a: number, b: number) => {
      for (let x = Math.round(lyingEnd(a)); x <= Math.round(lyingEnd(b)); x++) dot(x, y, BLACK);
    };
    BOXES.forEach(([, low, q1, median, q3, high], i) => {
      const y = lyingBoxMiddle(i);
      for (const value of [low, high]) down(value, y, 18);
      for (const value of [q1, median, q3]) down(value, y, 36);
      across(y, low, q1);
      across(y, q3, high);
      for (const side of [y - 36, y + 36]) across(side, q1, q3);
    });
  });
export const LYING_BOX_AXES = {
  ...BOX_AXES,
  lying: true,
  x: LYING_X,
  y: { label: "Batch", scale: "category", known: BOXES.map(([value], i) => ({ at: [90, lyingBoxMiddle(i)], value })) },
};
/** The same, with its boxes read. */
export const BOX_PLOT = {
  ...BOX_AXES,
  series: [{
    name: "Life",
    axis: "y",
    points: BOXES.map(([, low, q1, median, q3, high], i) => ({
      at: [boxMiddle(i), boxTop(median)],
      made: "tightened",
      sides: [boxMiddle(i) - 36, boxMiddle(i) + 36],
      quartiles: [boxTop(q3), boxTop(q1)],
      low: boxTop(low),
      high: boxTop(high),
    })),
  }],
};
/** How the specimens failed in each environment (chart-data.html #data-stacked): a piece for each way, one over another. */
export const STACK = [["Dry", 52, 30], ["Humid", 41, 38], ["Salt", 28, 55]] as const;
export const pieceTop = (value: number) => 380 - value * 3.2;
export const stackedPicture = (): Buffer =>
  png((dot) => {
    STACK.forEach(([, a, b], i) => {
      for (const [from, to, ink] of [[0, a, BLUE], [a, a + b, ORANGE]] as const)
        for (let y = Math.round(pieceTop(to)); y < Math.round(pieceTop(from)); y++) for (let x = boxMiddle(i) - 36; x < boxMiddle(i) + 36; x++) dot(x, y, ink);
    });
    for (let x = 89; x < 619; x++) dot(x, 380, BLACK);
  });
export const STACKED_AXES = {
  kind: "stacked",
  x: { label: "Environment", scale: "category", known: STACK.map(([value], i) => ({ at: [boxMiddle(i), 380], value })) },
  y: { label: "Specimens (%)", scale: "linear", known: [{ at: [90, 380], value: "0" }, { at: [90, 60], value: "100" }] },
  series: [{ name: "Fibre", axis: "y", colour: BLUE, points: [] }, { name: "Resin", axis: "y", colour: ORANGE, points: [] }],
};
/** The same, with its pieces read. */
export const STACKED = {
  ...STACKED_AXES,
  series: STACKED_AXES.series.map((one, k) => ({
    ...one,
    points: STACK.map(([, a, b], i) => ({ at: [boxMiddle(i), pieceTop(k === 0 ? a : a + b)], foot: pieceTop(k === 0 ? 0 : a), made: "found", sides: [boxMiddle(i) - 36, boxMiddle(i) + 36] })),
  })),
};
/** The life at each frequency and temperature (chart-data.html #data-map): five columns and four rows, from 0 to 200. */
export const LIFE = [[182, 141, 96, 60, 22], [160, 118, 80, 41, 15], [121, 90, 52, 30, 9], [75, 48, 33, 12, 4]] as const;
const RAMP = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]] as const;
const shade = (part: number): [number, number, number] => {
  const at = Math.min(0.9999, Math.max(0, part)) * 4;
  const [a, b] = [RAMP[Math.floor(at)]!, RAMP[Math.floor(at) + 1]!];
  return [0, 1, 2].map((k) => Math.round(a[k]! + (b[k]! - a[k]!) * (at % 1))) as [number, number, number];
};
export const mapPicture = (): Buffer =>
  png((dot) => {
    LIFE.forEach((row, j) => row.forEach((value, i) => {
      for (let y = 40 + j * 80; y < 120 + j * 80; y++) for (let x = 90 + i * 80; x < 170 + i * 80; x++) dot(x, y, shade(value / 200));
    }));
    for (let y = 40; y < 360; y++) for (let x = 530; x < 550; x++) dot(x, y, shade(1 - (y + 0.5 - 40) / 320));
  });
export const MAP_AXES = {
  kind: "map",
  x: { label: "Frequency (Hz)", scale: "linear", known: [{ at: [130, 360], value: "5" }, { at: [450, 360], value: "25" }] },
  y: { label: "Temperature (°C)", scale: "linear", known: [{ at: [90, 320], value: "20" }, { at: [90, 80], value: "80" }] },
  c: {
    label: "Life (kcycles)",
    scale: "linear",
    known: [{ at: [540, 280], value: "50" }, { at: [540, 120], value: "150" }],
    seen: Array.from({ length: 320 }, (_, i) => [540, 40.5 + i, ...shade(1 - (i + 0.5) / 320)]),
  },
  series: [{ name: "Life", axis: "y", points: [] }],
};
/** The same, with its cells read. */
export const MAP = {
  ...MAP_AXES,
  series: [{ name: "Life", axis: "y", points: LIFE.flatMap((row, j) => row.map((value, i) => ({ at: [130 + i * 80, 80 + j * 80], colour: shade(value / 200), made: "found" }))) }],
};
/** A PDF of one page that is the scan of a chart: a picture with grain on a paper that is not white, and no text. */
export function scannedPdf(picture: Buffer): Buffer {
  const at = picture.indexOf("IDAT");
  const raw = inflateSync(picture.subarray(at + 4, at + 4 + picture.readUInt32BE(at - 4)));
  let seed = 7;
  for (let i = 0; i < raw.length; i++) {
    if (i % (WIDTH * 3 + 1) === 0) continue;
    seed = (seed * 48271) % 2147483647;
    raw[i] = Math.max(0, Math.min(255, raw[i]! * 0.93 + (seed % 25) - 12));
  }
  const pixels = deflateSync(raw);
  const draw = "q 495 0 0 330 50 400 cm /I Do Q";
  const objects: Buffer[] = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>",
    `<</Length ${draw.length}>>stream\n${draw}\nendstream`,
    Buffer.concat([
      Buffer.from(`<</Type/XObject/Subtype/Image/Width ${WIDTH}/Height ${HEIGHT}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode/DecodeParms<</Predictor 15/Colors 3/Columns ${WIDTH}>>/Length ${pixels.length}>>stream\n`),
      pixels,
      Buffer.from("\nendstream"),
    ]),
  ].map((one) => Buffer.from(one));
  let pdf = Buffer.from("%PDF-1.4\n");
  const places = objects.map((object, i) => {
    const place = pdf.length;
    pdf = Buffer.concat([pdf, Buffer.from(`${i + 1} 0 obj\n`), object, Buffer.from("\nendobj\n")]);
    return `${String(place).padStart(10, "0")} 00000 n \n`;
  });
  return Buffer.concat([pdf, Buffer.from(`xref\n0 6\n0000000000 65535 f \n${places.join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${pdf.length}\n%%EOF`)]);
}
/** The gain in each direction (chart-data.html #data-polar): zero up and with the clock. */
export const POLAR_CENTRE: [number, number] = [330, 210];
export const polarAt = (degrees: number, r: number): [number, number] => [330 + Math.sin((degrees * Math.PI) / 180) * r * 17, 210 - Math.cos((degrees * Math.PI) / 180) * r * 17];
export const GAIN = Array.from({ length: 12 }, (_, i) => [i * 30, 6 + 3 * Math.cos((i * Math.PI) / 3)] as const);
export const polarPicture = (): Buffer =>
  png((dot) => {
    for (const r of [2.5, 5, 7.5, 10]) for (let i = 0; i < 1440; i++) dot(...(polarAt(i / 4, r).map(Math.floor) as [number, number]), BLACK);
    for (const [angle, r] of GAIN) {
      const [cx, cy] = polarAt(angle, r);
      for (let y = Math.floor(cy) - 6; y <= cy + 6; y++) for (let x = Math.floor(cx) - 6; x <= cx + 6; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= 5) dot(x, y, BLUE);
    }
  });
export const POLAR_AXES = {
  kind: "polar",
  centre: POLAR_CENTRE,
  x: { label: "Direction (°)", scale: "linear", known: [{ at: polarAt(0, 10), value: "0" }, { at: polarAt(90, 10), value: "90" }] },
  y: { label: "Gain", scale: "linear", known: [{ at: POLAR_CENTRE, value: "0" }, { at: polarAt(45, 10), value: "10" }] },
  series: [{ name: "Antenna", axis: "y", colour: BLUE, points: [] }],
};
/** The same, with its marks read. */
export const POLAR = { ...POLAR_AXES, series: [{ name: "Antenna", axis: "y", colour: BLUE, points: GAIN.map(([angle, r]) => ({ at: polarAt(angle, r), made: "found" })) }] };
/** Soils by their sand, silt and clay (chart-data.html #data-ternary). */
export const TRIANGLE: [number, number][] = [[150, 370], [510, 370], [330, 58]];
export const SOILS = [[70, 20], [55, 30], [40, 40], [40, 20], [25, 55], [20, 35], [15, 20], [10, 70]] as const;
export const ternaryAt = (a: number, b: number) => [0, 1].map((k) => [a, b, 100 - a - b].reduce((sum, part, i) => sum + (part / 100) * TRIANGLE[i]![k]!, 0)) as [number, number];
export const ternaryPicture = (): Buffer =>
  png((dot) => {
    TRIANGLE.forEach(([x, y], i) => {
      const [to, down] = TRIANGLE[(i + 1) % 3]!;
      for (let k = 0; k <= 800; k++) dot(Math.floor(x + ((to - x) * k) / 800), Math.floor(y + ((down - y) * k) / 800), BLACK);
    });
    for (const [a, b] of SOILS) {
      const [cx, cy] = ternaryAt(a, b);
      for (let y = Math.floor(cy) - 6; y <= cy + 6; y++) for (let x = Math.floor(cx) - 6; x <= cx + 6; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= 5) dot(x, y, BLUE);
    }
  });
const component = (label: string, at: [number, number]) => ({ label, scale: "linear", known: [{ at, value: "100" }] });
export const TERNARY_AXES = { kind: "ternary", x: component("Sand (%)", TRIANGLE[0]!), y: component("Silt (%)", TRIANGLE[1]!), c: component("Clay (%)", TRIANGLE[2]!), series: [{ name: "Soils", axis: "y", colour: BLUE, points: [] }] };
export const TERNARY = { ...TERNARY_AXES, series: [{ name: "Soils", axis: "y", colour: BLUE, points: SOILS.map(([a, b]) => ({ at: ternaryAt(a, b), made: "found" })) }] };
/** A mean with its band (chart-data.html #find-band). */
export const bandLine = (x: number) => 230 + 60 * Math.sin(x / 90);
export const bandHalf = (x: number) => 15 + x / 30;
export const BAND = [128, 184, 216] as [number, number, number];
export const bandPicture = (): Buffer =>
  png((dot) => {
    frame(dot);
    for (let x = 120; x < 580; x++) {
      for (let y = Math.round(bandLine(x) - bandHalf(x)); y < Math.round(bandLine(x) + bandHalf(x)); y++) dot(x, y, BAND);
      for (let y = Math.round(bandLine(x)) - 1; y < Math.round(bandLine(x)) + 1; y++) dot(x, y, BLUE);
    }
  });
/** Specimens by their life, in intervals of 25 kcycles (chart-data.html #data-histogram): two neighbours have one height. */
export const COUNTS = [2, 5, 11, 17, 17, 9, 4, 1] as const;
const countTop = (count: number) => 380 - count * 17;
export const histogramPicture = (): Buffer =>
  png((dot) => {
    COUNTS.forEach((count, i) => {
      for (let y = countTop(count); y < 380; y++) for (let x = 90 + i * 66; x < 156 + i * 66; x++) dot(x, y, BLUE);
    });
    for (let x = 89; x < 619; x++) dot(x, 380, BLACK);
  });
export const HISTOGRAM_AXES = {
  kind: "histogram",
  x: { label: "Life (kcycles)", scale: "linear", known: [{ at: [90, 380], value: "0" }, { at: [618, 380], value: "200" }] },
  y: { label: "Specimens", scale: "linear", known: [{ at: [90, 380], value: "0" }, { at: [90, 40], value: "20" }] },
  series: [{ name: "Specimens", axis: "y", points: [] }],
};
/** The same, with its bars read. */
export const HISTOGRAM = {
  ...HISTOGRAM_AXES,
  series: [{ name: "Specimens", axis: "y", points: COUNTS.map((count, i) => ({ at: [123 + i * 66, countTop(count)], made: "found", sides: [90 + i * 66, 156 + i * 66] })) }],
};
export const BAR_AXES = {
  kind: "bars",
  x: { label: "Environment", scale: "category", known: BARS.map(([value], i) => ({ at: [188 + i * 160, 380], value })) },
  y: { label: "Mean life (kcycles)", scale: "linear", known: [{ at: [90, 380], value: "0" }, { at: [90, 60], value: "200" }] },
  series: [{ name: "Untreated", axis: "y", points: [] }, { name: "Aged", axis: "y", points: [] }],
};
export const LYING_AXES = {
  ...BAR_AXES,
  lying: true,
  x: LYING_X,
  y: { label: "Environment", scale: "category", known: BARS.map(([value], i) => ({ at: [90, lyingTop(i) + 40], value })) },
};

/** A chart as the project keeps it, with its picture beside it. */
export function writeChart(app: LibraryApp, change: Record<string, unknown> = {}, picture = chartPicture()): void {
  const dir = join(app.fixture.projectDir, "data/charts");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "wang2022-figure-5.png"), picture);
  writeFileSync(
    join(app.fixture.projectDir, CHART_PATH),
    `${JSON.stringify({
      version: 1,
      kind: "points",
      source: { name: "Figure 5", work: "Wang and Li 2022", path: "docs/iso-9664.pdf", page: 7 },
      picture: { path: "data/charts/wang2022-figure-5.png", width: WIDTH, height: HEIGHT },
      x: X,
      y: Y,
      series: SERIES(),
      ...change,
    }, null, 2)}\n`,
  );
}
