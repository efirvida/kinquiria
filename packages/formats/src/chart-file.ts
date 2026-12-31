/**
 * `<name>.chart.json` (ADR-0082 decision 9): the picture of a chart, where it is from, its axes and the points read on it. It is a
 * file of the project like any other: it is opened, saved, renamed and undone by the document host.
 */
import {
  type AxisProblem,
  type Chart,
  type ChartAxis,
  type ChartKind,
  type ChartPart,
  type ChartPoint,
  type ChartScale,
  type ChartSeries,
  chartCsv,
  chartPaperCsv,
  type Place,
  readChart,
  thirdOf,
} from "./chart-data.js";
import type { Area, Colour } from "./chart-find.js";
import { CHART_KINDS, CHART_SCALES, type ChartReading } from "./chart-reading.js";
import { asRead } from "./chart-side.js";
import { type ChartTrace, FIT_FORMS, type FitForm } from "./chart-trace.js";
import {
  inProject,
  isFields,
  isNumber,
  maybe,
  numbers,
  type PrintedSource,
  sourceProblem,
  words,
} from "./printed-source.js";
import { unitApart } from "./table-beside.js";

export const CHART_SUFFIX = ".chart.json";
export const isChartFile = (path: string): boolean => path.toLowerCase().endsWith(CHART_SUFFIX);
/** The table of a chart, beside it. */
export const chartTablePath = (path: string): string =>
  `${path.slice(0, -CHART_SUFFIX.length)}.csv`;

export type ChartSource = PrintedSource;
export interface ChartFileSeries extends ChartSeries {
  /** The colour it is drawn in, when it was picked. */
  readonly colour?: Colour;
  /** The line that a person drew over it; its points say `traced`. */
  readonly trace?: ChartTrace;
}
export interface ChartFigure {
  readonly picture: ChartFile["picture"];
  /** Its box on its page, in points. */
  readonly box?: ChartSource["box"];
  /** The charts that its drawing has, in pixels of its picture. */
  readonly panels?: readonly Area[];
  /** The one that was chosen. */
  readonly part?: Area;
}
export interface ChartFile extends Chart {
  readonly version: 1;
  readonly source: ChartSource;
  readonly picture: { readonly path: string; readonly width: number; readonly height: number };
  /** The whole figure, when this chart is one of several in it, or may be (`part` is then still to be chosen). */
  readonly figure?: ChartFigure;
  /** The part of the picture that the points are looked for in. */
  readonly area?: Area;
  readonly series: readonly ChartFileSeries[];
  /** The points have error bars, which are looked for with them. */
  readonly errorBars?: boolean;
  /** What a model said the chart shows, and what a person did with it. */
  readonly reading?: ChartReading & {
    readonly by: string;
    readonly state: "waiting" | "used" | "refused";
  };
  /** What the table had when it was last written: another one was changed by hand. */
  readonly table?: string;
}

const MADE: readonly ChartPoint["made"][] = ["hand", "found", "drawn", "tightened"];

function axisProblem(value: unknown, at: string): string | undefined {
  if (!isFields(value)) return `${at}: expected an axis`;
  if (!words(value.label)) return `${at}.label: expected text`;
  if (!CHART_SCALES.includes(value.scale as ChartScale)) return `${at}.scale: unknown scale`;
  if (!Array.isArray(value.known)) return `${at}.known: expected a list`;
  const bad = value.known.findIndex(
    (known) =>
      !isFields(known) ||
      !maybe(known.at, (at) => numbers(at, 2)) ||
      !words(known.value) ||
      !maybe(known.spread, isNumber),
  );
  return bad < 0 ? undefined : `${at}.known[${bad}]: expected a place and its value`;
}

const scaleProblem = (value: unknown) =>
  axisProblem(value, "c") ??
  (isFields(value) &&
  maybe(value.seen, (seen) => Array.isArray(seen) && seen.every((one) => numbers(one, 5)))
    ? undefined
    : "c.seen: expected places and their colours");

const places = (value: unknown, least: number) =>
  Array.isArray(value) && value.length >= least && value.every((one) => numbers(one, 2));
const isTrace = (value: unknown) =>
  isFields(value) &&
  places(value.knots, 2) &&
  typeof value.smooth === "boolean" &&
  ["along", "corners", "function"].includes(value.as as string) &&
  isNumber(value.count) &&
  maybe(value.tight, (tight) => places(tight, 2)) &&
  maybe(value.unseen, (unseen) => Array.isArray(unseen) && unseen.every(isNumber)) &&
  maybe(value.form, (form) => FIT_FORMS.includes(form as FitForm));

function seriesProblem(value: unknown, at: string): string | undefined {
  if (!isFields(value)) return `${at}: expected a series`;
  if (!words(value.name)) return `${at}.name: expected text`;
  if (value.axis !== "y" && value.axis !== "y2") return `${at}.axis: expected y or y2`;
  if (!maybe(value.colour, (colour) => numbers(colour, 3)))
    return `${at}.colour: expected three numbers`;
  if (!Array.isArray(value.points)) return `${at}.points: expected a list`;
  const bad = value.points.findIndex(
    (point) =>
      !isFields(point) ||
      !numbers(point.at, 2) ||
      !MADE.includes(point.made as ChartPoint["made"]) ||
      ![point.spread, point.low, point.high, point.foot].every((one) => maybe(one, isNumber)) ||
      !maybe(point.bar, (bar) => numbers(bar, 2)) ||
      !maybe(point.sides, (sides) => numbers(sides, 2)) ||
      !maybe(point.quartiles, (ends) => numbers(ends, 2)) ||
      !maybe(point.colour, (colour) => numbers(colour, 3)) ||
      !maybe(point.unseen, (unseen) => unseen === true) ||
      !maybe(point.traced, (traced) => traced === true) ||
      !maybe(point.hard, (hard) => typeof hard === "boolean"),
  );
  if (!maybe(value.trace, isTrace)) return `${at}.trace: expected a line that was drawn`;
  return bad < 0 ? undefined : `${at}.points[${bad}]: expected a point`;
}

function isReading(value: unknown): boolean {
  if (!isFields(value) || !Array.isArray(value.series)) return false;
  return (
    maybe(value.kind, (kind) => CHART_KINDS.includes(kind as ChartKind)) &&
    [value.shows, value.by, ...value.series].every(words) &&
    ["waiting", "used", "refused"].includes(value.state as string) &&
    [value.x, value.y, ...(value.c === undefined ? [] : [value.c])].every(
      (axis) =>
        isFields(axis) &&
        CHART_SCALES.includes(axis.scale as ChartScale) &&
        [axis.label, axis.from, axis.to].every(words),
    )
  );
}

const isArea = (one: unknown) =>
  isFields(one) && [one.left, one.top, one.right, one.bottom].every(isNumber);

function pictureProblem(picture: unknown): string | undefined {
  if (!isFields(picture) || !inProject(picture.path))
    return "picture.path: expected a path inside the project";
  return [picture.width, picture.height].every((one) => isNumber(one) && one > 0)
    ? undefined
    : "picture: expected a size";
}

const isFigure = (value: unknown) =>
  isFields(value) &&
  pictureProblem(value.picture) === undefined &&
  maybe(value.box, (box) => numbers(box, 4)) &&
  maybe(value.panels, (panels) => Array.isArray(panels) && panels.every(isArea)) &&
  maybe(value.part, isArea);

/** What is wrong with a chart file, the first thing first. Keys that are not known are left alone. */
export function validateChart(value: unknown): string[] {
  const problem = (): string | undefined => {
    if (!isFields(value)) return "expected an object";
    if (value.version !== 1) return "version: this application knows version 1";
    if (!CHART_KINDS.includes(value.kind as ChartKind)) return "kind: unknown kind of chart";
    const { source, picture, series, area } = value;
    const wrong = sourceProblem(source);
    if (wrong !== undefined) return wrong;
    const seen = pictureProblem(picture);
    if (seen !== undefined) return seen;
    if (!maybe(area, isArea)) return "area: expected four numbers";
    if (!maybe(value.centre, (centre) => numbers(centre, 2))) return "centre: expected a place";
    if (!maybe(value.figure, isFigure)) return "figure: expected a picture and its parts";
    if (!maybe(value.errorBars, (one) => typeof one === "boolean"))
      return "errorBars: expected yes or no";
    if (!maybe(value.lying, (one) => typeof one === "boolean")) return "lying: expected yes or no";
    if (!maybe(value.reading, isReading)) return "reading: expected what a model said";
    if (!maybe(value.table, words)) return "table: expected text";
    if (
      !maybe(
        value.corners,
        (corners) =>
          Array.isArray(corners) && corners.length === 4 && corners.every((one) => numbers(one, 2)),
      )
    )
      return "corners: expected four places";
    if (!Array.isArray(series)) return "series: expected a list";
    return (
      axisProblem(value.x, "x") ??
      axisProblem(value.y, "y") ??
      (value.y2 === undefined ? undefined : axisProblem(value.y2, "y2")) ??
      (value.c === undefined ? undefined : scaleProblem(value.c)) ??
      series.map((one, i) => seriesProblem(one, `series[${i}]`)).find((one) => one !== undefined)
    );
  };
  const first = problem();
  return first === undefined ? [] : [first];
}

/** Reads a chart file, or says what is wrong with it. */
export function parseChart(text: string): ChartFile | { readonly problem: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { problem: "not valid JSON" };
  }
  const [problem] = validateChart(value);
  return problem === undefined ? (value as ChartFile) : { problem };
}

/** A place with the hundredths of a pixel, which is more than can be seen. */
const short = ([x, y]: Place): Place => [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
const shortAxis = (axis: ChartAxis): ChartAxis => ({
  ...axis,
  known: axis.known.map((known) => ({ ...known, ...(known.at ? { at: short(known.at) } : {}) })),
});

/** The text of a chart file. The same chart is always the same text. */
export function serializeChart(chart: ChartFile): string {
  const whole: ChartFile = {
    ...chart,
    ...(chart.centre && { centre: short(chart.centre) }),
    x: shortAxis(chart.x),
    y: shortAxis(chart.y),
    ...(chart.y2 ? { y2: shortAxis(chart.y2) } : {}),
    ...(chart.c ? { c: { ...chart.c, ...shortAxis(chart.c) } } : {}),
    series: chart.series.map((series) => ({
      ...series,
      points: series.points.map((point) => ({
        ...point,
        at: short(point.at),
        ...(point.sides && { sides: short(point.sides) }),
        ...(point.quartiles && { quartiles: short(point.quartiles) }),
      })),
      ...(series.trace === undefined
        ? {}
        : {
            trace: {
              ...series.trace,
              knots: series.trace.knots.map(short),
              ...(series.trace.tight && { tight: series.trace.tight.map(short) }),
            },
          }),
    })),
  };
  // Pairs of numbers stay on one line, so that a change of a point is a change of a line.
  return `${JSON.stringify(whole, null, 2).replace(/\[\s+(-?[\d.e+-]+(?:,\s+-?[\d.e+-]+)*)\s+\]/g, (_, inside: string) => `[${inside.replace(/\s+/g, " ")}]`)}\n`;
}

/** The figure a chart is of: the one it says, or its own picture. */
export const figureOf = ({ figure, picture, source: { box } }: ChartFile): ChartFigure =>
  figure ?? { picture, ...(box === undefined ? {} : { box }) };

/** What each row of the table says of where it was read. */
export const chartOrigin = ({ source }: Pick<ChartFile, "source">): string =>
  [source.name, source.work, source.doi ? `doi:${source.doi}` : ""]
    .filter((part) => part !== "")
    .join(", ");

/** What the columns of its table are, which have the names of every chart: what the person called its axes. */
export function chartColumns(
  chart: ChartFile,
): { readonly name: string; readonly what?: string; readonly unit?: string }[] {
  const { x, y, y2 } = asRead(chart);
  const c = thirdOf(chart);
  return [
    { name: "x", ...unitApart(x.label) },
    // With a second vertical axis the column has values of both.
    ...(y2 === undefined ? [{ name: "y", ...unitApart(y.label) }] : []),
    ...(c === undefined ? [] : [{ name: "z", ...unitApart(c.label) }]),
  ].filter((one) => one.what !== undefined || one.unit !== undefined);
}

/** The table of a chart file, as data and as a paper prints it, or the axis that cannot be read. */
export function chartTable(
  chart: ChartFile,
):
  | { readonly csv: string; readonly paper: string }
  | { readonly axis: ChartPart; readonly problem: AxisProblem } {
  const read = readChart(chart);
  return "problem" in read
    ? read
    : { csv: chartCsv(chart, read, chartOrigin(chart)), paper: chartPaperCsv(chart, read) };
}
