import type {
  Area,
  Chart,
  ChartAxis,
  ChartFile,
  ChartFileSeries,
  ChartPoint,
  Colour,
  Found,
  KnownValue,
  Place,
  ReadingAxis,
} from "@kinquiria/formats";

/** What a person does to the data of a chart, as changes of its file. Pure. */

export type AxisName = "x" | "y" | "y2";
/** One point: its series and its place in it. */
export interface PointAt {
  readonly series: number;
  readonly point: number;
}

export const EMPTY_AXIS: ChartAxis = { label: "", scale: "linear", known: [] };

/** The letter of an axis on the picture and in the list: x1, y2, z1. */
const LETTER: Record<AxisName, string> = { x: "x", y: "y", y2: "z" };
export const knownName = (axis: AxisName, scale: ChartAxis["scale"], index: number): string =>
  scale === "category" ? String(index + 1) : `${LETTER[axis]}${index + 1}`;

/** The rows of known values an axis shows: two at least, because two are needed (one name on an axis of names). */
export const knownRows = (axis: ChartAxis): readonly KnownValue[] => {
  const least = axis.scale === "category" ? 1 : 2;
  const missing = Math.max(0, least - axis.known.length);
  return [...axis.known, ...Array.from({ length: missing }, () => ({ value: "" }))];
};

export const changeAxis = (
  chart: ChartFile,
  name: AxisName,
  change: Partial<ChartAxis>,
): ChartFile => ({ ...chart, [name]: { ...(chart[name] ?? EMPTY_AXIS), ...change } });

export function changeKnown(
  chart: ChartFile,
  name: AxisName,
  index: number,
  change: Partial<KnownValue>,
): ChartFile {
  const axis = chart[name] ?? EMPTY_AXIS;
  const known = [...knownRows(axis)];
  while (known.length <= index) known.push({ value: "" });
  // A place that a person chose is as exact as a person's choice, whatever was said of the one before.
  const { spread, ...before } = known[index] ?? { value: "" };
  known[index] = {
    ...before,
    ...(spread === undefined || change.at !== undefined ? {} : { spread }),
    ...change,
  };
  return changeAxis(chart, name, { known });
}

export const removeKnown = (chart: ChartFile, name: AxisName, index: number): ChartFile =>
  changeAxis(chart, name, {
    known: (chart[name] ?? EMPTY_AXIS).known.filter((_, i) => i !== index),
  });

/** The next known value without a place, after the one that was put. */
export function nextToPlace(chart: ChartFile): { axis: AxisName; index: number } | undefined {
  for (const axis of ["x", "y", "y2"] as const) {
    const value = chart[axis];
    if (value === undefined) continue;
    const index = knownRows(value).findIndex((known) => known.at === undefined);
    if (index >= 0) return { axis, index };
  }
  return undefined;
}

export const withoutSecondAxis = (chart: ChartFile): ChartFile => {
  const { y2: _, ...rest } = chart;
  return { ...rest, series: chart.series.map((series) => ({ ...series, axis: "y" })) };
};

export const changeSeries = (
  chart: ChartFile,
  index: number,
  change: Partial<ChartFileSeries>,
): ChartFile => ({
  ...chart,
  series: chart.series.map((series, i) => (i === index ? { ...series, ...change } : series)),
});

export const addSeries = (chart: ChartFile, name: string): ChartFile => ({
  ...chart,
  series: [...chart.series, { name, axis: "y", points: [] }],
});

export const removeSeries = (chart: ChartFile, index: number): ChartFile => ({
  ...chart,
  series: chart.series.filter((_, i) => i !== index),
});

const points = (chart: ChartFile, series: number): readonly ChartPoint[] =>
  chart.series[series]?.points ?? [];

export const addPoint = (chart: ChartFile, series: number, at: Place): ChartFile =>
  changeSeries(chart, series, { points: [...points(chart, series), { at, made: "hand" }] });

/** A point that a person moves is made by hand from then on; its error bar stays where its authors drew it. */
export const movePoint = (chart: ChartFile, { series, point }: PointAt, at: Place): ChartFile =>
  changeSeries(chart, series, {
    points: points(chart, series).map((one, i) => {
      if (i !== point) return one;
      const { spread: _, ...rest } = one;
      return { ...rest, at, made: "hand" };
    }),
  });

export const removePoint = (chart: ChartFile, { series, point }: PointAt): ChartFile =>
  changeSeries(chart, series, { points: points(chart, series).filter((_, i) => i !== point) });

export const markHard = (chart: ChartFile, { series, point }: PointAt): ChartFile =>
  changeSeries(chart, series, {
    points: points(chart, series).map((one, i) => {
      if (i !== point) return one;
      const { hard, ...rest } = one;
      return hard ? rest : { ...rest, hard: true };
    }),
  });

export function toSeries(chart: ChartFile, from: PointAt, series: number): ChartFile {
  const moved = points(chart, from.series)[from.point];
  if (moved === undefined || series === from.series) return chart;
  return changeSeries(removePoint(chart, from), series, {
    points: [...points(chart, series), moved],
  });
}

/** What was found takes the place of what was found before; what a person put or moved stays, and is not doubled. */
export function withFound(
  chart: ChartFile,
  series: number,
  found: readonly ChartPoint[],
  colour: Colour,
): ChartFile {
  const own = points(chart, series).filter((point) => point.made === "hand");
  const near = (a: Place, b: Place) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3;
  return changeSeries(chart, series, {
    colour,
    points: [...own, ...found.filter((one) => !own.some((mine) => near(mine.at, one.at)))],
  });
}

export const asFound = (found: Found): ChartPoint[] =>
  found.points.map((point) => ({ ...point, made: "found" }));

/** Inside the lines of the frame, which may be of the colour that is looked for. */
const INSIDE = 3;
/**
 * The part of the picture where the points are: the one that was drawn, else what the known values of the axes enclose, else the
 * whole picture.
 */
export function plotArea(chart: ChartFile): Area {
  if (chart.area) return chart.area;
  const span = (axis: ChartAxis, direction: 0 | 1, whole: number): [number, number] => {
    const at = axis.known.flatMap((known) => (known.at ? [known.at[direction]] : []));
    const [from, to] = [Math.min(...at), Math.max(...at)];
    return axis.scale !== "category" && at.length >= 2 && to - from > whole * 0.2
      ? [from, to]
      : [0, whole];
  };
  const [left, right] = span(chart.x, 0, chart.picture.width);
  const [top, bottom] = span(chart.y, 1, chart.picture.height);
  // The ends of an axis are often inside its line: a mark on the last known value is still looked at.
  return { left: left + INSIDE, right: right - INSIDE, top: top + INSIDE, bottom: bottom - INSIDE };
}

export const countPoints = (chart: Pick<Chart, "series">): number =>
  chart.series.reduce((sum, series) => sum + series.points.length, 0);

/**
 * The chart with what the agent said of it, which a person took. What is on the picture already is not touched: the ends of an axis
 * are values that still have to be placed, and names are given only to series that have no points.
 */
export function takeReading(chart: ChartFile): ChartFile {
  const { reading } = chart;
  if (reading === undefined) return chart;
  const axis = (own: ChartAxis, said: ReadingAxis): ChartAxis => ({
    label: own.label || said.label,
    ...(own.known.length > 0
      ? { scale: own.scale, known: own.known }
      : {
          scale: said.scale,
          known:
            said.from === "" && said.to === "" ? [] : [{ value: said.from }, { value: said.to }],
        }),
  });
  const unnamed = chart.series.every(({ points }) => points.length === 0);
  return {
    ...chart,
    kind: reading.kind ?? chart.kind,
    x: axis(chart.x, reading.x),
    y: axis(chart.y, reading.y),
    series:
      unnamed && reading.series.length > 0
        ? reading.series.map((name, i) => ({
            ...(chart.series[i] ?? { axis: "y" as const, points: [] }),
            name,
          }))
        : chart.series,
    reading: { ...reading, state: "used" },
  };
}
