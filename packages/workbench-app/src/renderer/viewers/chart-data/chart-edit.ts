import type {
  Area,
  Chart,
  ChartAxis,
  ChartFile,
  ChartFileSeries,
  ChartPoint,
  ChartTrace,
  Colour,
  FitForm,
  Found,
  FoundBox,
  KnownValue,
  Pixels,
  Place,
  ReadingAxis,
} from "@kinquiria/formats";
import { axisLine, canLie, colourAt, lies, scaleColours, tracePoints } from "@kinquiria/formats";

/** What a person does to the data of a chart, as changes of its file. Pure. */

export type AxisName = "x" | "y" | "y2" | "c";
/** What is placed on the picture: a known value of an axis, or the centre of a polar chart. */
export interface Placing {
  readonly axis: AxisName | "centre";
  readonly index: number;
}
/** The axes a chart has: a map of colour has its scale and a ternary chart its third component, and not a second vertical one. */
export const axisNames = (chart: ChartFile): readonly AxisName[] =>
  chart.kind === "map" || chart.kind === "ternary"
    ? ["x", "y", "c"]
    : chart.y2 && chart.kind !== "polar"
      ? ["x", "y", "y2"]
      : ["x", "y"];
/** One point: its series and its place in it. */
export interface PointAt {
  readonly series: number;
  readonly point: number;
}

export const EMPTY_AXIS: ChartAxis = { label: "", scale: "linear", known: [] };

/** The letter of an axis on the picture and in the list: x1, y2, z1, c1. */
const LETTER: Record<AxisName, string> = { x: "x", y: "y", y2: "z", c: "c" };
export const knownName = (axis: AxisName, scale: ChartAxis["scale"], index: number): string =>
  scale === "category" ? String(index + 1) : `${LETTER[axis]}${index + 1}`;

/** How many known values an axis needs: two, or one name on an axis of names, or the corner of a component. */
export const leastKnown = (kind: ChartFile["kind"], { scale }: ChartAxis): number =>
  scale === "category" || kind === "ternary" ? 1 : 2;

/** The rows of known values an axis shows: as many as it needs at least. */
export const knownRows = (kind: ChartFile["kind"], axis: ChartAxis): readonly KnownValue[] => {
  const least = leastKnown(kind, axis);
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
  const known = [...knownRows(chart.kind, axis)];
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

/**
 * The chart as one of another kind. The known values of a ternary chart are its corners and not places along an axis, so they are not
 * taken for those of another kind, nor the other way.
 */
export function withKind(chart: ChartFile, kind: ChartFile["kind"]): ChartFile {
  if (chart.lying && !canLie(kind)) return withKind(withLying(chart, false), kind);
  const [to, from] = [kind === "ternary", chart.kind === "ternary"];
  if (to === from) return { ...chart, kind };
  const axis = ({ label }: ChartAxis): ChartAxis => ({
    label,
    scale: "linear",
    known: to ? [{ value: WHOLE }] : [],
  });
  return {
    ...chart,
    kind,
    x: axis(chart.x),
    y: axis(chart.y),
    ...((to || chart.c) && { c: axis(chart.c ?? EMPTY_AXIS) }),
  };
}
/** What was read of a bar that stands is not what one that lies has: its place, its sides and its base are others. */
const ofBar = ({ bar, sides, foot, quartiles, low, high }: ChartPoint): boolean =>
  [bar, sides, foot, quartiles, low, high].some((one) => one !== undefined);
/**
 * The bars lie on their side, or stand. The axis of their values has no names, and there is no second one across. The bars that were
 * read the other way are taken away: their values would be wrong, and look right.
 */
export function withLying(chart: ChartFile, lying: boolean): ChartFile {
  const { lying: _, ...rest } = withoutSecondAxis(chart);
  const measured = lying ? "x" : "y";
  const own = rest[measured];
  return {
    ...rest,
    ...(lying && { lying: true }),
    series: rest.series.map((one) => ({ ...one, points: one.points.filter((p) => !ofBar(p)) })),
    ...(own.scale === "category" && { [measured]: { ...own, scale: "linear", known: [] } }),
  };
}
/** What the three components of a ternary chart are together, until the person says another thing. */
const WHOLE = "100";

/** Puts a known value, or the centre, at a place of the picture. */
export const putAt = (chart: ChartFile, { axis, index }: Placing, at: Place): ChartFile =>
  axis === "centre" ? { ...chart, centre: at } : changeKnown(chart, axis, index, { at });

/** The next known value without a place, after the one that was put. */
export function nextToPlace(chart: ChartFile): Placing | undefined {
  if (chart.kind === "polar" && chart.centre === undefined) return { axis: "centre", index: 0 };
  for (const axis of axisNames(chart)) {
    const value = chart[axis] ?? EMPTY_AXIS;
    const index = knownRows(chart.kind, value).findIndex((known) => known.at === undefined);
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
      const { spread: _, unseen: __, colour: ___, sides, ...rest } = one;
      const beside = lies(chart) ? 1 : 0;
      const by = at[beside] - one.at[beside];
      return {
        ...rest,
        at,
        made: "hand",
        ...(sides && { sides: [sides[0] + by, sides[1] + by] as const }),
      };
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

/**
 * A map of colour with its colours: those of the scale where its values are, and that of each point that has none yet. They are kept
 * in the file, so that its values are read without the picture. Other charts are left as they are.
 */
export function withColours(chart: ChartFile, pixels: Pixels): ChartFile {
  if (chart.kind !== "map") return chart;
  const scale = chart.c ?? EMPTY_AXIS;
  return {
    ...chart,
    c: { ...scale, seen: scaleColours(pixels, scale) },
    series: chart.series.map((series) => ({
      ...series,
      points: series.points.map((point) =>
        point.colour ? point : { ...point, colour: colourAt(pixels, point.at) },
      ),
    })),
  };
}

/** What was found takes the place of what was found before; what a person put or moved stays, and is not doubled. */
export function withFound(
  chart: ChartFile,
  series: number,
  found: readonly ChartPoint[],
  colour: Colour,
): ChartFile {
  const own = points(chart, series).filter((point) => point.made === "hand" || point.traced);
  const near = (a: Place, b: Place) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3;
  return changeSeries(chart, series, {
    colour,
    points: [...own, ...found.filter((one) => !own.some((mine) => near(mine.at, one.at)))],
  });
}

export const asFound = (found: Found): ChartPoint[] =>
  found.points.map((point) => ({ ...point, made: "found" }));

/* ---------- What is drawn over the picture ---------- */

/** Puts the line that a person drew on a series, with the points it gives; without one, takes it away with its points. */
export function withTrace(
  chart: ChartFile,
  index: number,
  trace: ChartTrace | undefined,
): ChartFile {
  const { trace: _, ...before } = chart.series[index] ?? { name: "", axis: "y", points: [] };
  const own = before.points.filter((point) => !point.traced);
  const next: ChartFileSeries = trace
    ? { ...before, points: [...own, ...tracePoints(trace)], trace }
    : { ...before, points: own };
  return { ...chart, series: chart.series.map((one, i) => (i === index ? next : one)) };
}

/** The same line with other places: what was tightened was of the places before. */
export function moveKnots(trace: ChartTrace, knots: readonly Place[]): ChartTrace {
  const { tight: _, unseen: __, ...rest } = trace;
  return { ...rest, knots };
}

/** The function that a straight line on these axes is. */
export const formOf = (x: ChartAxis["scale"], y: ChartAxis["scale"]): FitForm =>
  x === "linear"
    ? y === "linear"
      ? "linear"
      : "exponential"
    : y === "linear"
      ? "logarithmic"
      : "power";

/** Half the width, in pixels, of a bar that was drawn as a line. */
const THIN = 4;
/** A bar drawn from its base to its end: the end is what counts. */
export const addBar = (chart: ChartFile, series: number, base: Place, end: Place): ChartFile =>
  changeSeries(chart, series, {
    points: [
      ...points(chart, series),
      {
        at: [(base[0] + end[0]) / 2, end[1]],
        made: "hand",
        bar: [Math.max(THIN, Math.abs(end[0] - base[0]) / 2), base[1]],
      },
    ],
  });

/** A box of a box plot, on the lines that were found where it was drawn, or as it was drawn when there are none. */
export function addBox(
  chart: ChartFile,
  series: number,
  from: Place,
  to: Place,
  found: FoundBox | undefined,
): ChartFile {
  const order = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)] as const;
  const { median, ...box } = found ?? {
    sides: order(from[0], to[0]),
    quartiles: order(from[1], to[1]),
  };
  return changeSeries(chart, series, {
    points: [
      ...points(chart, series),
      {
        ...box,
        at: [
          (box.sides[0] + box.sides[1]) / 2,
          median ?? (box.quartiles[0] + box.quartiles[1]) / 2,
        ],
        made: found ? "tightened" : "hand",
        ...(median === undefined && { unseen: true as const }),
      },
    ],
  });
}

/** An error bar dragged from its point: the same to both sides at first, and then each side by itself. The two whiskers
 * of a box are never the same by themselves. */
export const withErrorBar = (chart: ChartFile, { series, point }: PointAt, to: number): ChartFile =>
  changeSeries(chart, series, {
    points: points(chart, series).map((one, i) => {
      if (i !== point) return one;
      const y = one.at[1];
      const { low, high, quartiles } = one;
      if (quartiles || (low !== undefined && high !== undefined))
        return to < y ? { ...one, high: to } : { ...one, low: to };
      const by = Math.abs(to - y);
      return { ...one, high: y - by, low: y + by };
    }),
  });

/** The colour that there is most of in the middle of a box, whatever it is, but for the paper. */
export function colourIn(pixels: Pixels, [x, y]: Place, [half, base]: Place): Colour | undefined {
  const counts = new Map<number, number>();
  const [top, bottom] = [Math.min(y, base), Math.max(y, base)];
  const inset = (bottom - top) / 4;
  for (let row = Math.round(top + inset); row < bottom - inset; row++)
    for (let column = Math.round(x - half / 2); column < x + half / 2; column++) {
      const i = (row * pixels.width + column) * 4;
      const key =
        ((pixels.data[i] ?? 255) << 16) |
        ((pixels.data[i + 1] ?? 255) << 8) |
        (pixels.data[i + 2] ?? 255);
      if (key !== 0xffffff) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  return most && [most[0] >> 16, (most[0] >> 8) & 255, most[0] & 255];
}

/** The bars that were found, less those that a person drew already, each as wide as the ones drawn. */
export function likeBars(
  drawn: readonly ChartPoint[],
  found: readonly ChartPoint[],
  lying = false,
): ChartPoint[] {
  const beside = lying ? 1 : 0;
  const like = drawn.find(({ bar }) => bar)?.bar;
  return found
    .filter(
      ({ at }) =>
        !drawn.some((one) => one.bar && Math.abs(one.at[beside] - at[beside]) <= one.bar[0]),
    )
    .map((one) => ({ ...one, ...(like && { bar: [like[0], one.foot ?? like[1]] as const }) }));
}

/** An axis drawn from one known value to another: along it is told by the way it goes. */
export function withDrawnAxis(
  chart: ChartFile,
  from: Place,
  to: Place,
  other: Placing["axis"] | undefined,
): { chart: ChartFile; axis: AxisName } {
  const across = Math.abs(to[0] - from[0]) >= Math.abs(to[1] - from[1]);
  const axis = other === "c" ? "c" : across ? "x" : other === "y2" && chart.y2 ? "y2" : "y";
  return {
    axis,
    chart: changeKnown(changeKnown(chart, axis, 0, { at: from }), axis, 1, { at: to }),
  };
}

/** Inside the lines of the frame, which may be of the colour that is looked for. */
const INSIDE = 3;
/** Half of a mark that is on a corner of a ternary chart. */
const CORNER = 8;
/**
 * The part of the picture where the points are: the one that was drawn, else what the lines of the axes enclose, else what their
 * known values do, else the whole picture.
 */
export function plotArea(chart: ChartFile, pixels?: Pixels): Area {
  if (chart.area) return chart.area;
  if (chart.kind === "polar" && chart.centre) {
    const [cx, cy] = chart.centre;
    const known = [...chart.x.known, ...chart.y.known].flatMap(({ at }) =>
      at ? [Math.hypot(at[0] - cx, at[1] - cy)] : [],
    );
    const reach = Math.max(...known, 10) - INSIDE;
    return {
      left: Math.max(0, cx - reach),
      right: Math.min(chart.picture.width, cx + reach),
      top: Math.max(0, cy - reach),
      bottom: Math.min(chart.picture.height, cy + reach),
    };
  }
  if (chart.kind === "ternary") {
    const corners = [chart.x, chart.y, chart.c].flatMap((one) => {
      const at = one?.known[0]?.at;
      return at ? [at] : [];
    });
    // The marks can be on a side or on a corner.
    const [across, down] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
    if (corners.length === 3)
      return {
        left: Math.max(0, Math.min(...across) - CORNER),
        right: Math.min(chart.picture.width, Math.max(...across) + CORNER),
        top: Math.max(0, Math.min(...down) - CORNER),
        bottom: Math.min(chart.picture.height, Math.max(...down) + CORNER),
      };
  }
  const span = (axis: ChartAxis, direction: 0 | 1, whole: number): [number, number] => {
    const places = axis.known
      .flatMap((known) => (known.at ? [known.at] : []))
      .sort((a, b) => a[direction] - b[direction]);
    const [first, last] = [places[0], places.at(-1)];
    if (axis.scale === "category" || first === undefined || last === undefined) return [0, whole];
    const [from, to] = [first[direction], last[direction]];
    if (to - from <= whole * 0.2) return [0, whole];
    // The values that are marked are seldom those of the two ends: the points go as far as the axis does.
    const line = pixels && axisLine(pixels, first, last, direction);
    return line ? [Math.min(from, line[0]), Math.max(to, line[1])] : [from, to];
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
  const kind = reading.kind ?? chart.kind;
  // Names down the side and numbers below: the bars lie.
  const lying = canLie(kind) && reading.y.scale === "category" && reading.x.scale !== "category";
  const said = withKind(chart, kind);
  const own = lying && !lies(said) ? withLying(said, true) : said;
  const unnamed = chart.series.every(({ points }) => points.length === 0);
  return {
    ...own,
    // The first and the last angle around a centre are often the same place, so they are not two known ones.
    x: axis(
      own.x,
      own.kind === "polar" && reading.x.scale !== "category"
        ? { ...reading.x, from: "", to: "" }
        : reading.x,
    ),
    y: axis(own.y, reading.y),
    ...(reading.c && { c: axis(own.c ?? EMPTY_AXIS, reading.c) }),
    series:
      unnamed && reading.series.length > 0
        ? reading.series.map((name, i) => ({
            ...(own.series[i] ?? { axis: "y" as const, points: [] }),
            name,
          }))
        : own.series,
    reading: { ...reading, state: "used" },
  };
}
