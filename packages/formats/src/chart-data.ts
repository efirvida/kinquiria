/**
 * The data behind a chart (ADR-0082): places on a picture turned into values by the axes, with what is not known of them.
 * Pure: the same picture and the same marks give the same CSV.
 */
import type { Colour } from "./chart-find.js";
import { type ReadScale, readScale, scaleWay } from "./chart-map.js";
import { aboutCentre, readAngles } from "./chart-polar.js";
import { asRead, lies } from "./chart-side.js";
import { readTernary } from "./chart-ternary.js";
import { csvCell } from "./csv.js";

/** A place on the picture, in its pixels, from its top left corner. */
export type Place = readonly [x: number, y: number];

export type ChartScale = "linear" | "log10" | "log2" | "ln" | "date" | "category";

/** A place of an axis whose value is known, as it was typed; without a place until it is put on the picture. */
export interface KnownValue {
  readonly at?: Place;
  readonly value: string;
  /** How far, in pixels, the place can be from the true one, when it was not chosen by a person. */
  readonly spread?: number;
}
export interface ChartAxis {
  readonly label: string;
  readonly scale: ChartScale;
  readonly known: readonly KnownValue[];
}

export type ChartKind =
  "points" | "lines" | "bars" | "stacked" | "histogram" | "boxes" | "polar" | "ternary" | "map";
/** A colour that was seen at a place of the picture. */
export type ColourAt = readonly [x: number, y: number, red: number, green: number, blue: number];
/** The scale of a map of colour: its values are placed on its bar, and its colours are kept with it. */
export interface ColourScale extends ChartAxis {
  readonly seen?: readonly ColourAt[];
}
/** A histogram is drawn as bars; what is read of it is also where each one begins and ends. In stacked bars each piece is one. */
export const hasBars = (kind: ChartKind): boolean =>
  kind === "bars" || kind === "stacked" || kind === "histogram";

export interface ChartPoint {
  readonly at: Place;
  /** How it was made. A point that was found and then moved by a person is `hand`; `tightened` is on ink that was
   * looked for beside what a person drew. */
  readonly made: "hand" | "found" | "drawn" | "tightened";
  /** The bar that a person drew, whose end it is: half its width, and the height of its base. */
  readonly bar?: Place;
  /** The two sides of the bar whose end it is, across the picture, when they are seen. */
  readonly sides?: readonly [left: number, right: number];
  /** The height of the other end of a piece of a stacked bar. */
  readonly foot?: number;
  /** It is the median of a box: the heights of the two ends of the box. */
  readonly quartiles?: readonly [upper: number, lower: number];
  /** The median is not seen in the box: until a person puts it, the point is only the middle of the box and has no value. */
  readonly unseen?: true;
  /** The colour that a map has there, which the scale turns into a value. */
  readonly colour?: Colour;
  /** It is on the line that a person drew over the series, and changes with it (`chart-trace.ts`). */
  readonly traced?: true;
  /** A person said that it is hard to read. */
  readonly hard?: boolean;
  /** How far, in pixels, the drawing lets it be moved: half of a steep line's height in its column. */
  readonly spread?: number;
  /** The ends of the error bar its authors drew, as heights on the picture. */
  readonly low?: number;
  readonly high?: number;
}
export interface ChartSeries {
  readonly name: string;
  /** The vertical axis it is read with. */
  readonly axis: "y" | "y2";
  readonly points: readonly ChartPoint[];
}
export interface Chart {
  readonly kind: ChartKind;
  readonly x: ChartAxis;
  readonly y: ChartAxis;
  readonly y2?: ChartAxis;
  /** The scale of a map of colour, or the third component of a ternary chart. */
  readonly c?: ColourScale;
  /** The centre of a polar chart: `x` are its angles and `y` the distances from it. */
  readonly centre?: Place;
  /** The corners of the chart on a turned or skewed picture: top left, top right, bottom right, bottom left. */
  readonly corners?: readonly [Place, Place, Place, Place];
  /** Its bars or boxes lie on their side: their values are along `x`, and what each one is of along `y`. */
  readonly lying?: boolean;
  readonly series: readonly ChartSeries[];
}

/* ---------- What is typed ---------- */

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const plain = (text: string) =>
  text
    .trim()
    .replace(/[−–]/g, "-")
    .replace(/[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (power) => {
      const sign = power.startsWith("⁻") ? "-" : "";
      return `^${sign}${[...power]
        .map((c) => SUPERSCRIPT.indexOf(c))
        .filter((n) => n >= 0)
        .join("")}`;
    })
    .replace(/\s+/g, "");

/** A number as people and papers write it: 1,000; 0,5; 10³; 2×10^-3; 1e6; −4. Not a number: undefined. */
export function chartNumber(text: string): number | undefined {
  let source = plain(text);
  if (source === "") return undefined;
  const power = /^([+-]?[\d.,]+)(?:[×x*·])?10\^([+-]?\d+)$/.exec(source);
  if (power?.[1] !== undefined && /[×x*·]/.test(source)) {
    const times = chartNumber(power[1]);
    return times === undefined ? undefined : Number(`${times}e${power[2]}`);
  }
  const raised = /^([+-]?\d+(?:\.\d+)?)\^([+-]?\d+)$/.exec(source);
  if (raised) {
    // 10^-3 through its text, so that it is 0.001 and not the nearest product.
    return raised[1] === "10" ? Number(`1e${raised[2]}`) : Number(raised[1]) ** Number(raised[2]);
  }
  if (/^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(source)) source = source.replaceAll(",", "");
  else if (/^[+-]?\d*,\d+$/.test(source)) source = source.replace(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(source)) return undefined;
  const value = Number(source);
  return Number.isFinite(value) ? value : undefined;
}

const DAY = 86_400_000;
/** A date as year, year and month, or day, in milliseconds. */
export function chartDate(text: string): number | undefined {
  const parts = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(plain(text));
  if (!parts) return undefined;
  const [year, month, day] = [Number(parts[1]), Number(parts[2] ?? 1), Number(parts[3] ?? 1)];
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCFullYear(year);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() : undefined;
}

/* ---------- Axes ---------- */

/** What an axis cannot be read for. */
export type AxisProblem =
  /** Fewer known values than it needs. */
  | "few"
  /** A value that is not of its scale: words on a linear axis, zero on a logarithmic one. */
  | "value"
  /** Two known values on the same place, or the same value twice. */
  | "same"
  /** The colours of a scale do not change where its values are: they are not on its bar. */
  | "colours"
  /** The known angles do not agree with a turn, in degrees or in radians. */
  | "turn"
  /** The known angles are on one line through the centre, so which way they turn is not known. */
  | "opposite"
  /** The three components of a ternary chart are not parts of the same whole. */
  | "whole";

export interface ReadAxis {
  /** The value at a place along the axis; the name, on an axis of categories. */
  value(along: number): number | string;
  /** What a number of pixels is worth at a place. Nothing on an axis of categories. */
  uncertainty(along: number, pixels: number): number | undefined;
  /** The place of a value. */
  place(value: number | string): number | undefined;
  /** How far each known value lies, in pixels, from where the others put it. Two always agree. */
  readonly off: readonly number[];
  /** Which known value agrees least with the others. Of three, any could be the wrong one: the last that was added is said. */
  readonly worst: number;
  /** How far, in pixels, the line of the axis passes from the known value it misses most. */
  readonly residual: number;
  /** How well, in pixels, its known values are placed: that of the worst of them. */
  readonly placing: number;
}

const forward: Record<Exclude<ChartScale, "category">, (value: number) => number> = {
  linear: (v) => v,
  log10: Math.log10,
  log2: Math.log2,
  ln: Math.log,
  date: (v) => v,
};
const back: typeof forward = {
  linear: (v) => v,
  log10: (v) => 10 ** v,
  log2: (v) => 2 ** v,
  ln: Math.exp,
  date: (v) => v,
};

/** A straight line of places against values, the nearest to all of them. */
function line(points: readonly (readonly [value: number, along: number])[]) {
  const n = points.length;
  const middle = points.reduce((sum, [v]) => sum + v, 0) / n;
  const height = points.reduce((sum, [, a]) => sum + a, 0) / n;
  const spread = points.reduce((sum, [v]) => sum + (v - middle) ** 2, 0);
  const slope = points.reduce((sum, [v, a]) => sum + (v - middle) * (a - height), 0) / spread;
  return { slope, at: (value: number) => height + slope * (value - middle), middle, height };
}

/** Reads an axis from its known values. `direction` says which part of a place counts: 0 across, 1 down. */
export function readAxis(
  axis: ChartAxis,
  direction: 0 | 1,
  straight: (place: Place) => Place = (place) => place,
): ReadAxis | AxisProblem {
  const placed = axis.known.filter((known) => known.at !== undefined);
  const alongs = placed.map((known) => straight(known.at ?? [0, 0])[direction]);
  if (axis.scale === "category") {
    if (placed.length === 0) return "few";
    if (placed.some((known) => known.value.trim() === "")) return "value";
    const names = placed.map((known) => known.value.trim());
    if (new Set(names).size < names.length) return "same";
    return {
      value: (along) => {
        let nearest = 0;
        alongs.forEach((place, i) => {
          if (Math.abs(place - along) < Math.abs((alongs[nearest] ?? 0) - along)) nearest = i;
        });
        return names[nearest] ?? "";
      },
      uncertainty: () => undefined,
      place: (value) => alongs[names.indexOf(String(value))],
      off: axis.known.map(() => 0),
      worst: 0,
      residual: 0,
      placing: 0,
    };
  }
  if (placed.length < 2) return "few";
  const { scale } = axis;
  const values: number[] = [];
  for (const known of placed) {
    const value = scale === "date" ? chartDate(known.value) : chartNumber(known.value);
    if (value === undefined) return "value";
    const turned = forward[scale](value);
    if (!Number.isFinite(turned)) return "value";
    values.push(turned);
  }
  if (new Set(values).size < 2 || new Set(alongs).size < 2) return "same";
  const pairs = values.map((value, i) => [value, alongs[i] ?? 0] as const);
  const fit = line(pairs);
  if (fit.slope === 0) return "same";
  // Each against the line of the others, because one wrong value among three pulls the line towards itself.
  const off = pairs.map(([value, along], i) => {
    const others = pairs.filter((_, j) => j !== i);
    if (others.length < 2 || new Set(others.map(([v]) => v)).size < 2) return 0;
    return Math.abs(line(others).at(value) - along);
  });
  const offOf = (known: KnownValue) => off[placed.indexOf(known)] ?? 0;
  const residual = Math.max(...pairs.map(([value, along]) => Math.abs(fit.at(value) - along)));
  // Each miss against how much its own value holds the line: a value at an end pulls it more than one in the middle.
  const middle = values.reduce((sum, v) => sum + v, 0) / values.length;
  const wide = values.reduce((sum, v) => sum + (v - middle) ** 2, 0);
  let worst = 0;
  let most = 0;
  pairs.forEach(([value, along], i) => {
    const free = 1 - 1 / pairs.length - (value - middle) ** 2 / wide;
    const miss = free > 1e-9 ? Math.abs(fit.at(value) - along) / Math.sqrt(free) : 0;
    if (miss >= most * (1 - 1e-6)) {
      worst = i;
      most = Math.max(most, miss);
    }
  });
  const turned = (along: number) => fit.middle + (along - fit.height) / fit.slope;
  return {
    value: (along) => back[scale](turned(along)),
    uncertainty: (along, pixels) => {
      const half = Math.abs(pixels / fit.slope);
      const here = turned(along);
      // On a logarithmic axis the two sides differ: the greater of them is said.
      return back[scale](here + half) - back[scale](here);
    },
    place: (value) =>
      typeof value === "number" && Number.isFinite(forward[scale](value))
        ? fit.at(forward[scale](value))
        : undefined,
    off: axis.known.map(offOf),
    worst: axis.known.indexOf(placed[worst] as KnownValue),
    residual,
    placing: Math.max(...placed.map((known) => known.spread ?? CHOOSING.hand)),
  };
}

/* ---------- A turned or skewed picture ---------- */

/** Solves a square system; undefined when it has no single answer. */
export function solve(rows: number[][]): number[] | undefined {
  const n = rows.length;
  for (let column = 0; column < n; column++) {
    let best = column;
    for (let row = column + 1; row < n; row++)
      if (Math.abs(rows[row]?.[column] ?? 0) > Math.abs(rows[best]?.[column] ?? 0)) best = row;
    const pivot = rows[best];
    const swapped = rows[column];
    if (!pivot || !swapped || Math.abs(pivot[column] ?? 0) < 1e-12) return undefined;
    rows[best] = swapped;
    rows[column] = pivot;
    for (let row = 0; row < n; row++) {
      const target = rows[row];
      if (row === column || !target) continue;
      const times = (target[column] ?? 0) / (pivot[column] ?? 1);
      for (let k = column; k <= n; k++) target[k] = (target[k] ?? 0) - times * (pivot[k] ?? 0);
    }
  }
  return rows.map((row, i) => (row[n] ?? 0) / (row[i] ?? 1));
}

/**
 * Turns the places of a skewed picture into those of a straight one, where the corners make a rectangle with the mean of the
 * lengths of their sides. Undefined when three of the corners lie on a line.
 */
export function straightener(
  corners: readonly [Place, Place, Place, Place],
): ((place: Place) => Place) | undefined {
  const [a, b, c, d] = corners;
  const length = (p: Place, q: Place) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const width = (length(a, b) + length(d, c)) / 2;
  const height = (length(a, d) + length(b, c)) / 2;
  const target: Place[] = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  const area = (p: Place, q: Place, r: Place) =>
    Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]));
  if ([area(a, b, c), area(b, c, d), area(c, d, a), area(d, a, b)].some((size) => size < 1))
    return undefined;
  const rows = corners.flatMap(([x, y], i) => {
    const [u, v] = target[i] ?? [0, 0];
    return [
      [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
      [0, 0, 0, x, y, 1, -v * x, -v * y, v],
    ];
  });
  const h = solve(rows);
  if (!h) return undefined;
  const [h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0, h5 = 0, h6 = 0, h7 = 0] = h;
  return ([x, y]) => {
    const w = h6 * x + h7 * y + 1;
    return [(h0 * x + h1 * y + h2) / w, (h3 * x + h4 * y + h5) / w];
  };
}

/* ---------- Values ---------- */

/** Half a pixel for the grid of the picture, and one for how well a place is chosen: declared, not measured (M3). */
const GRID = 0.5;
const CHOOSING = { hand: 1, found: 1, drawn: 0, tightened: 1 } as const;

export interface ChartValue {
  readonly series: string;
  readonly x: number | string;
  readonly y: number | string;
  readonly xUncertainty: number | undefined;
  readonly yUncertainty: number | undefined;
  readonly yLow: number | undefined;
  readonly yHigh: number | undefined;
  /** The interval that a bar of a histogram counts. */
  readonly xLow?: number;
  /** The quartiles of a box; its whiskers are `yLow` and `yHigh`. */
  readonly q1?: number;
  readonly q3?: number;
  readonly xHigh?: number;
  /** Between which values a piece of a stacked bar lies: `y` is what it measures from one to the other. */
  /** What the colour of a map says; nothing when its colour is not on the scale. */
  readonly z?: number | "";
  readonly zUncertainty?: number;
  readonly yFrom?: number;
  readonly yTo?: number;
  readonly hard: boolean;
}
export interface ReadChart {
  readonly x: ReadAxis;
  readonly y: ReadAxis;
  readonly y2?: ReadAxis;
  readonly c?: ReadScale;
  /** The place on the straight picture: along `x`, and along `y`. */
  straight(place: Place): Place;
  /** The bars lie: along `x` is down the picture. */
  readonly lying?: true;
  /** What there is of the third component of a ternary chart at a place, from 0 to 1. */
  readonly third?: ReadAxis;
  /** What a pixel is along `x` at a place, where it is not the same everywhere: around a centre. */
  grain?(place: Place): number;
}
/** What of a chart can be read, by name: the axes, its scale, its centre. */
export type ChartPart = "x" | "y" | "y2" | "c" | "corners" | "centre";
type Axes = Pick<Chart, "x" | "y"> &
  Partial<Pick<Chart, "kind" | "y2" | "c" | "corners" | "centre" | "lying">>;

const ternaryOf = ({ x, y, c }: Axes) =>
  readTernary([x, y, c ?? { label: "", scale: "linear", known: [] }], CHOOSING.hand);

/** The third number that a chart of this kind has at each point: what a colour is worth, or a third component. */
export const thirdOf = ({ kind, c }: Pick<Chart, "kind" | "c">): ColourScale | undefined =>
  kind === "map" || kind === "ternary" ? c : undefined;

/** Each part of a chart by itself: how it is read, or why it cannot be. */
export function readAxes(chart: Axes): Partial<Record<ChartPart, ReadAxis | AxisProblem>> {
  if (chart.kind === "polar") {
    if (chart.centre === undefined) return { x: "few", y: "few", centre: "few" };
    return {
      x: readAngles(chart.x, chart.centre, CHOOSING.hand),
      y: readAxis(chart.y, 1, aboutCentre(chart.centre)),
    };
  }
  if (chart.kind === "ternary") {
    const read = ternaryOf(chart);
    // What is wrong with one is said of it, and nothing of the others, which wait for it.
    const [x, y, c] = "axes" in read ? read.axes : read;
    return { ...(x && { x }), ...(y && { y }), ...(c && { c }) };
  }
  const straight = chart.corners ? straightener(chart.corners) : undefined;
  const axes = {
    ...(chart.corners && !straight ? { corners: "same" as const } : {}),
    x: readAxis(chart.x, 0, straight),
    y: readAxis(chart.y, 1, straight),
  };
  if (chart.kind !== "map")
    return chart.y2 ? { ...axes, y2: readAxis(chart.y2, 1, straight) } : axes;
  const scale = chart.c ?? { label: "", scale: "linear" as const, known: [] };
  const way = scaleWay(scale);
  const axis = readAxis(scale, way);
  return {
    ...axes,
    c: typeof axis === "string" || readScale(axis, way, scale.seen ?? []) ? axis : "colours",
  };
}

/** The axes of a chart, or what is wrong with the first that cannot be read. */
export function readChart(chart: Axes): ReadChart | { axis: ChartPart; problem: AxisProblem } {
  const parts = readAxes(chart);
  for (const axis of ["corners", "centre", "x", "y", "y2", "c"] as const) {
    const problem = parts[axis];
    if (typeof problem === "string") return { axis, problem };
  }
  const { x, y, y2, c } = parts as { x: ReadAxis; y: ReadAxis; y2?: ReadAxis; c?: ReadAxis };
  if (chart.kind === "polar" && chart.centre) {
    const straight = aboutCentre(chart.centre);
    const angles = x as ReadAxis & { grain(distance: number): number };
    return { x, y, straight, grain: (place) => angles.grain(straight(place)[1]) };
  }
  if (chart.kind === "ternary") {
    const read = ternaryOf(chart);
    if ("axes" in read) return { x, y, third: read.axes[2], straight: read.straight };
  }
  const straight = (chart.corners && straightener(chart.corners)) || ((place: Place) => place);
  if (lies(chart))
    return {
      x: y,
      y: x,
      straight: (place) => {
        const [across, down] = straight(place);
        return [down, across];
      },
      lying: true,
    };
  const scale = c && chart.c && readScale(c, scaleWay(chart.c), chart.c.seen ?? []);
  return { x, y, ...(y2 && { y2 }), ...(scale && { c: scale }), straight };
}

/** The same place of the picture at another height of what is measured, or at another side of it. */
const atHeight = ({ lying }: ReadChart, [x, y]: Place, height: number): Place =>
  lying ? [height, y] : [x, height];
const atSide = ({ lying }: ReadChart, [x, y]: Place, side: number): Place =>
  lying ? [x, side] : [side, y];

/** The value of one point, with its uncertainty: the grid, the choosing, the axis and the drawing, as independent errors. */
export function pointValue(read: ReadChart, series: ChartSeries, point: ChartPoint): ChartValue {
  const axis = series.axis === "y2" ? (read.y2 ?? read.y) : read.y;
  const [across, down] = read.straight(point.at);
  const grid = point.made === "drawn" ? 0 : GRID;
  const pixels = (of: ReadAxis, spread = 0) =>
    Math.hypot(grid, CHOOSING[point.made], of.residual, of.placing, spread);
  const end = (height: number | undefined) => {
    if (height === undefined) return undefined;
    const value = axis.value(read.straight(atHeight(read, point.at, height))[1]);
    return typeof value === "number" ? value : undefined;
  };
  return {
    series: series.name,
    x: read.x.value(across),
    y: point.unseen ? "" : axis.value(down),
    xUncertainty: read.x.uncertainty(across, pixels(read.x) * (read.grain?.(point.at) ?? 1)),
    yUncertainty: point.unseen ? undefined : axis.uncertainty(down, pixels(axis, point.spread)),
    ...quartilesOf(point.quartiles?.map(end)),
    yLow: end(point.low),
    yHigh: end(point.high),
    hard: point.hard === true,
  };
}

/** The lower and the upper one, whichever way the axis goes. */
function quartilesOf(ends: readonly (number | undefined)[] = []): Pick<ChartValue, "q1" | "q3"> {
  const [one, other] = ends;
  return one === undefined || other === undefined
    ? {}
    : { q1: Math.min(one, other), q3: Math.max(one, other) };
}

/** Between which values a bar of a histogram counts, from its sides, or from the box that a person drew over it. */
function intervalOf(
  read: ReadChart,
  { at, sides, bar }: ChartPoint,
): Pick<ChartValue, "xLow" | "xHigh"> {
  const middle = read.lying ? at[1] : at[0];
  const [left, right] = sides ?? (bar === undefined ? [] : [middle - bar[0], middle + bar[0]]);
  if (left === undefined || right === undefined) return {};
  const ends = [left, right].map((across) =>
    read.x.value(read.straight(atSide(read, at, across))[0]),
  );
  const [one, other] = ends;
  if (typeof one !== "number" || typeof other !== "number") return {};
  return { xLow: Math.min(one, other), xHigh: Math.max(one, other) };
}

/** The other end of a piece of a stacked bar: where it was found, or where the person began to draw it. */
export const footOf = ({ foot, bar }: ChartPoint): number | undefined => foot ?? bar?.[1];

/**
 * What a piece of a stacked bar measures: from one of its ends to the other, below zero when it hangs from it. Both ends are read on
 * the picture, so both are in its uncertainty. A piece with one end has no value.
 */
function pieceOf(
  read: ReadChart,
  series: ChartSeries,
  point: ChartPoint,
): Pick<ChartValue, "y" | "yUncertainty" | "yFrom" | "yTo"> {
  const foot = footOf(point);
  const nothing = { y: "", yUncertainty: undefined };
  if (foot === undefined) return nothing;
  const ends = [read.lying ? point.at[0] : point.at[1], foot].map((height) =>
    pointValue(read, series, { ...point, at: atHeight(read, point.at, height) }),
  );
  const [one, other] = ends.map(({ y }) => y);
  if (typeof one !== "number" || typeof other !== "number") return nothing;
  const [yFrom, yTo] = [Math.min(one, other), Math.max(one, other)];
  return {
    y: yFrom + yTo < 0 ? yFrom - yTo : yTo - yFrom,
    yUncertainty: Math.hypot(...ends.map(({ yUncertainty }) => yUncertainty ?? 0)),
    yFrom,
    yTo,
  };
}

/** What the colour at a place of a map is worth. */
function colourOf(read: ReadChart, { colour }: ChartPoint): Pick<ChartValue, "z" | "zUncertainty"> {
  const found = colour && read.c?.value(colour);
  return found ? { z: found.value, zUncertainty: found.uncertainty } : { z: "" };
}

/** What there is of the third component: what the other two leave of the whole. */
function restOf(read: ReadChart, { at, made }: ChartPoint): Pick<ChartValue, "z" | "zUncertainty"> {
  if (read.third === undefined) return {};
  const [first, second] = read.straight(at);
  const part = 1 - first - second;
  const pixels = Math.hypot(made === "drawn" ? 0 : GRID, CHOOSING[made], read.third.placing);
  const zUncertainty = read.third.uncertainty(part, pixels);
  return { z: Number(read.third.value(part)), ...(zUncertainty !== undefined && { zUncertainty }) };
}

/** What a chart of this kind says at a point. */
export const chartValue = (
  kind: ChartKind,
  read: ReadChart,
  series: ChartSeries,
  point: ChartPoint,
): ChartValue => ({
  ...pointValue(read, series, point),
  ...(kind === "histogram" ? intervalOf(read, point) : {}),
  ...(kind === "stacked" ? pieceOf(read, series, point) : {}),
  ...(kind === "map" ? colourOf(read, point) : {}),
  ...(kind === "ternary" ? restOf(read, point) : {}),
});

/** Every value, each series from left to right, or from top to bottom when its bars lie. */
export function valuesOf(chart: Chart, read: ReadChart): ChartValue[] {
  return chart.series.flatMap((series) =>
    chart.kind === "polar"
      ? // Around a centre there is no left: they go by their angle.
        series.points
          .map((point) => chartValue(chart.kind, read, series, point))
          .sort((a, b) => (Number(a.x) || 0) - (Number(b.x) || 0))
      : [...series.points]
          .sort((a, b) => read.straight(a.at)[0] - read.straight(b.at)[0])
          .map((point) => chartValue(chart.kind, read, series, point)),
  );
}

/* ---------- The CSV ---------- */

/** A number with the digits its uncertainty lets it have: two of the uncertainty. */
export function written(value: number, uncertainty: number | undefined): string {
  if (uncertainty === undefined || uncertainty <= 0 || !Number.isFinite(uncertainty))
    return String(Number(value.toPrecision(6)));
  const digits = 1 - Math.floor(Math.log10(uncertainty));
  if (digits > 0) return String(Number(value.toFixed(Math.min(20, digits))));
  const unit = 10 ** -digits;
  return String(Math.round(value / unit) * unit);
}

const printed = (value: number | string, uncertainty: number | undefined, scale: ChartScale) => {
  if (typeof value === "string") return value;
  return scale === "date"
    ? new Date(Math.round(value / DAY) * DAY).toISOString().slice(0, 10)
    : written(value, uncertainty);
};
const said = (value: number | string, uncertainty: number | undefined, scale: ChartScale) =>
  csvCell(printed(value, uncertainty, scale));
/** The uncertainty of a date is in days. */
const unsure = (uncertainty: number | undefined, scale: ChartScale) =>
  uncertainty === undefined
    ? ""
    : String(Number((scale === "date" ? uncertainty / DAY : uncertainty).toPrecision(2)));

/**
 * One row for each point, always marked as an estimate by where it is from. `from` names the figure and its source:
 * "Figure 5, doi:10.1016/…".
 */
export function chartCsv(drawn: Chart, read: ReadChart, from: string): string {
  const chart = asRead(drawn);
  const values = valuesOf(chart, read);
  const bars = values.some((value) => value.yLow !== undefined || value.yHigh !== undefined);
  const intervals = values.some((value) => value.xLow !== undefined);
  const boxes = values.some((value) => value.q1 !== undefined);
  const pieces = values.some((value) => value.yFrom !== undefined);
  const c = thirdOf(chart);
  const hard = values.some((value) => value.hard);
  const axes = new Map(chart.series.map((series) => [series.name, series.axis]));
  const head = [
    "series",
    "x",
    "y",
    "x_uncertainty",
    "y_uncertainty",
    ...(intervals ? ["x_low", "x_high"] : []),
    ...(boxes ? ["y_q1", "y_q3"] : []),
    ...(pieces ? ["y_from", "y_to"] : []),
    ...(c ? ["z", "z_uncertainty"] : []),
    ...(bars ? ["y_low", "y_high"] : []),
    ...(hard ? ["hard_to_read"] : []),
    "estimated_from",
  ];
  const rows = values.map((value) => {
    const y = axes.get(value.series) === "y2" && chart.y2 ? chart.y2.scale : chart.y.scale;
    const end = (v: number | undefined) => (v === undefined ? "" : said(v, value.yUncertainty, y));
    const side = (v: number | undefined) =>
      v === undefined ? "" : said(v, value.xUncertainty, chart.x.scale);
    return [
      csvCell(value.series),
      said(value.x, value.xUncertainty, chart.x.scale),
      said(value.y, value.yUncertainty, y),
      unsure(value.xUncertainty, chart.x.scale),
      unsure(value.yUncertainty, y),
      ...(intervals ? [side(value.xLow), side(value.xHigh)] : []),
      ...(boxes ? [end(value.q1), end(value.q3)] : []),
      ...(pieces ? [end(value.yFrom), end(value.yTo)] : []),
      ...(c
        ? [said(value.z ?? "", value.zUncertainty, c.scale), unsure(value.zUncertainty, c.scale)]
        : []),
      ...(bars ? [end(value.yLow), end(value.yHigh)] : []),
      ...(hard ? [value.hard ? "yes" : ""] : []),
      csvCell(from),
    ];
  });
  return `${[head, ...rows].map((row) => row.join(",")).join("\n")}\n`;
}

/** A date's uncertainty is in days, one on a logarithmic axis is a part of the value, the others are an amount. */
const plusMinus = (value: number | string, uncertainty: number | undefined, scale: ChartScale) => {
  const amount = unsure(uncertainty, scale);
  if (amount === "" || typeof value === "string") return "";
  if (scale === "date") return `${amount} d`;
  return scale === "linear"
    ? amount
    : `${Number(((100 * (uncertainty ?? 0)) / Math.abs(value)).toPrecision(2))} %`;
};

/**
 * The table of a chart as a paper prints it: the names of the axes over the columns, and ± beside each value. A column that would say
 * the same of every row (one series, no error bars, a second axis nobody uses) is left out.
 */
export function chartPaperCsv(drawn: Chart, read: ReadChart): string {
  const chart = asRead(drawn);
  const values = valuesOf(chart, read);
  const several = chart.series.filter(({ points }) => points.length > 0).length > 1;
  const second = new Set(
    chart.y2 === undefined ? [] : chart.series.filter((s) => s.axis === "y2").map((s) => s.name),
  );
  const onSecond = ({ series }: ChartValue) => second.has(series);
  const sides = [
    { axis: chart.y, name: "y", has: (value: ChartValue) => !onSecond(value) },
    ...(chart.y2 === undefined ? [] : [{ axis: chart.y2, name: "y2", has: onSecond }]),
  ].flatMap((side) => {
    const own = values.filter(side.has);
    const bars = own.some(({ yLow, yHigh }) => yLow !== undefined || yHigh !== undefined);
    const boxes = own.some(({ q1 }) => q1 !== undefined);
    const pieces = own.some(({ yFrom }) => yFrom !== undefined);
    return own.length === 0 ? [] : [{ ...side, bars, boxes, pieces }];
  });
  const c = thirdOf(chart);
  const unsureX = values.some(({ x }) => typeof x !== "string");
  const intervals = values.some(({ xLow }) => xLow !== undefined);
  const head = [
    ...(several ? ["Series"] : []),
    chart.x.label || "x",
    ...(unsureX ? ["±"] : []),
    ...(intervals ? ["From", "To"] : []),
    ...sides.flatMap(({ axis, name, bars, boxes, pieces }) => [
      axis.label || name,
      "±",
      ...(boxes ? ["Q1", "Q3"] : []),
      ...(pieces ? ["From", "To"] : []),
      ...(bars ? ["From", "To"] : []),
    ]),
    ...(c ? [c.label || "z", "±"] : []),
  ];
  const rows = values.map((value) => [
    ...(several ? [value.series] : []),
    printed(value.x, value.xUncertainty, chart.x.scale),
    ...(unsureX ? [plusMinus(value.x, value.xUncertainty, chart.x.scale)] : []),
    ...(intervals
      ? [value.xLow, value.xHigh].map((side) =>
          side === undefined ? "" : printed(side, value.xUncertainty, chart.x.scale),
        )
      : []),
    ...sides.flatMap(({ axis: { scale }, has, bars, boxes, pieces }) => {
      const columns = 2 * (1 + [boxes, pieces, bars].filter(Boolean).length);
      if (!has(value)) return Array.from({ length: columns }, () => "");
      const end = (one: number | undefined) =>
        one === undefined ? "" : printed(one, value.yUncertainty, scale);
      return [
        printed(value.y, value.yUncertainty, scale),
        plusMinus(value.y, value.yUncertainty, scale),
        ...(boxes ? [end(value.q1), end(value.q3)] : []),
        ...(pieces ? [end(value.yFrom), end(value.yTo)] : []),
        ...(bars ? [end(value.yLow), end(value.yHigh)] : []),
      ];
    }),
    ...(c
      ? [
          printed(value.z ?? "", value.zUncertainty, c.scale),
          plusMinus(value.z ?? "", value.zUncertainty, c.scale),
        ]
      : []),
  ]);
  return `${[head, ...rows].map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}
