/**
 * `<name>.chart.json` (ADR-0082 decision 9): the picture of a chart, where it is from, its axes and the points read on it. It is a
 * file of the project like any other: it is opened, saved, renamed and undone by the document host.
 */
import {
  type AxisProblem,
  type Chart,
  type ChartAxis,
  type ChartKind,
  type ChartPoint,
  type ChartScale,
  type ChartSeries,
  chartCsv,
  type Place,
  readChart,
} from "./chart-data.js";
import type { Area, Colour } from "./chart-find.js";
import { CHART_KINDS, CHART_SCALES, type ChartReading } from "./chart-reading.js";

export const CHART_SUFFIX = ".chart.json";
export const isChartFile = (path: string): boolean => path.toLowerCase().endsWith(CHART_SUFFIX);
/** The table of a chart, beside it. */
export const chartTablePath = (path: string): string =>
  `${path.slice(0, -CHART_SUFFIX.length)}.csv`;

export interface ChartSource {
  /** What the figure is called: "Figure 5". */
  readonly name: string;
  /** The work it is in, as it is cited: "Wang and Li 2022". Empty for a picture of the project itself. */
  readonly work: string;
  readonly doi?: string;
  /** The PDF or the image, in the project. */
  readonly path?: string;
  /** The library's source, when the PDF is of a library. */
  readonly ref?: string;
  readonly sha256?: string;
  readonly page?: number;
  /** The box of the figure on its page, in points. */
  readonly box?: readonly [x: number, y: number, width: number, height: number];
}
export interface ChartFileSeries extends ChartSeries {
  /** The colour it is drawn in, when it was picked. */
  readonly colour?: Colour;
}
export interface ChartFile extends Chart {
  readonly version: 1;
  readonly source: ChartSource;
  readonly picture: { readonly path: string; readonly width: number; readonly height: number };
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

const MADE: readonly ChartPoint["made"][] = ["hand", "found", "drawn"];

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const numbers = (value: unknown, length: number): boolean =>
  Array.isArray(value) && value.length === length && value.every(isNumber);
const words = (value: unknown): value is string => typeof value === "string";
/** Absent, or as it must be. */
const maybe = (value: unknown, is: (value: unknown) => boolean): boolean =>
  value === undefined || is(value);
/** Inside the project: never absolute, and never up. */
const inProject = (value: unknown): boolean =>
  words(value) &&
  value !== "" &&
  !/^([/\\]|[A-Za-z]:)/.test(value) &&
  !value.split(/[/\\]/).includes("..");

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
      ![point.spread, point.low, point.high].every((one) => maybe(one, isNumber)) ||
      !maybe(point.hard, (hard) => typeof hard === "boolean"),
  );
  return bad < 0 ? undefined : `${at}.points[${bad}]: expected a point`;
}

function isReading(value: unknown): boolean {
  if (!isFields(value) || !Array.isArray(value.series)) return false;
  return (
    maybe(value.kind, (kind) => CHART_KINDS.includes(kind as ChartKind)) &&
    [value.shows, value.by, ...value.series].every(words) &&
    ["waiting", "used", "refused"].includes(value.state as string) &&
    [value.x, value.y].every(
      (axis) =>
        isFields(axis) &&
        CHART_SCALES.includes(axis.scale as ChartScale) &&
        [axis.label, axis.from, axis.to].every(words),
    )
  );
}

/** What is wrong with a chart file, the first thing first. Keys that are not known are left alone. */
export function validateChart(value: unknown): string[] {
  const problem = (): string | undefined => {
    if (!isFields(value)) return "expected an object";
    if (value.version !== 1) return "version: this application knows version 1";
    if (!CHART_KINDS.includes(value.kind as ChartKind)) return "kind: unknown kind of chart";
    const { source, picture, series, area } = value;
    if (!isFields(source) || !words(source.name) || !words(source.work))
      return "source: expected a name and a work";
    if (!maybe(source.path, inProject)) return "source.path: expected a path inside the project";
    if (![source.doi, source.ref, source.sha256].every((one) => maybe(one, words)))
      return "source: expected text";
    if (!maybe(source.page, isNumber) || !maybe(source.box, (box) => numbers(box, 4)))
      return "source: expected a page and a box";
    if (!isFields(picture) || !inProject(picture.path))
      return "picture.path: expected a path inside the project";
    if (
      !isNumber(picture.width) ||
      !isNumber(picture.height) ||
      picture.width <= 0 ||
      picture.height <= 0
    )
      return "picture: expected a size";
    if (
      !maybe(
        area,
        (one) => isFields(one) && [one.left, one.top, one.right, one.bottom].every(isNumber),
      )
    )
      return "area: expected four numbers";
    if (!maybe(value.errorBars, (one) => typeof one === "boolean"))
      return "errorBars: expected yes or no";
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
    x: shortAxis(chart.x),
    y: shortAxis(chart.y),
    ...(chart.y2 ? { y2: shortAxis(chart.y2) } : {}),
    series: chart.series.map((series) => ({
      ...series,
      points: series.points.map((point) => ({ ...point, at: short(point.at) })),
    })),
  };
  // Pairs of numbers stay on one line, so that a change of a point is a change of a line.
  return `${JSON.stringify(whole, null, 2).replace(/\[\s+(-?[\d.e+-]+(?:,\s+-?[\d.e+-]+)*)\s+\]/g, (_, inside: string) => `[${inside.replace(/\s+/g, " ")}]`)}\n`;
}

/** What each row of the table says of where it was read. */
export const chartOrigin = ({ source }: Pick<ChartFile, "source">): string =>
  [source.name, source.work, source.doi ? `doi:${source.doi}` : ""]
    .filter((part) => part !== "")
    .join(", ");

/** The table of a chart file, or the axis that cannot be read. */
export function chartTable(
  chart: ChartFile,
):
  | { readonly csv: string }
  | { readonly axis: "x" | "y" | "y2" | "corners"; readonly problem: AxisProblem } {
  const read = readChart(chart);
  return "problem" in read ? read : { csv: chartCsv(chart, read, chartOrigin(chart)) };
}
