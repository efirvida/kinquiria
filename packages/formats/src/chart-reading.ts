/**
 * What a model says a chart shows (ADR-0082 decision 1): its kind, what its axes read and what its series are called. It never has a
 * value of a point, and it waits until a person takes it.
 */

import { type ChartKind, type ChartScale, chartDate, chartNumber } from "./chart-data.js";

export interface ReadingAxis {
  readonly label: string;
  readonly scale: ChartScale;
  /** The first and the last number printed on it, as they are printed. */
  readonly from: string;
  readonly to: string;
}
export interface ChartReading {
  /** Absent: a kind that cannot be read here, which `shows` names. */
  readonly kind?: ChartKind;
  readonly shows: string;
  readonly x: ReadingAxis;
  readonly y: ReadingAxis;
  /** The scale of a map of colour. */
  readonly c?: ReadingAxis;
  readonly series: readonly string[];
}

export const CHART_KINDS: readonly ChartKind[] = [
  "points",
  "lines",
  "bars",
  "stacked",
  "histogram",
  "boxes",
  "polar",
  "ternary",
  "map",
];
export const CHART_SCALES: readonly ChartScale[] = [
  "linear",
  "log10",
  "log2",
  "ln",
  "date",
  "category",
];
const LONGEST = 200;
const MOST_SERIES = 40;

const line = (value: string): string => value.replace(/\s+/g, " ").trim().slice(0, LONGEST);

function axisOf({ label, scale: known, from, to }: ReadingAxis): ReadingAxis {
  /** An end that the scale cannot have is not one. */
  const end = (one: string): string => {
    const text = line(one);
    if (known === "category") return "";
    const number = known === "date" ? chartDate(text) : chartNumber(text);
    const possible = number !== undefined && (known === "linear" || known === "date" || number > 0);
    return possible ? text : "";
  };
  const [first, last] = [end(from), end(to)];
  return { label: line(label), scale: known, from: first, to: last === first ? "" : last };
}

/** What a model said of a chart, without what its scales cannot have. */
export function chartReading(
  said: Omit<ChartReading, "kind"> & { readonly kind: ChartKind | "other" },
): ChartReading {
  return {
    ...(said.kind === "other" ? {} : { kind: said.kind }),
    shows: line(said.shows),
    x: axisOf(said.x),
    y: axisOf(said.y),
    ...((said.kind === "map" || said.kind === "ternary") &&
      said.c !== undefined && { c: axisOf(said.c) }),
    series: [...new Set(said.series.map(line).filter((name) => name !== ""))].slice(0, MOST_SERIES),
  };
}
