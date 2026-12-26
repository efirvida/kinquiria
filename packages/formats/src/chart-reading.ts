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
  readonly series: readonly string[];
}

export const CHART_KINDS: readonly ChartKind[] = ["points", "lines", "bars", "histogram", "boxes"];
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

const line = (value: unknown): string =>
  typeof value === "string" || typeof value === "number"
    ? String(value).replace(/\s+/g, " ").trim().slice(0, LONGEST)
    : "";
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

function axisOf(value: unknown): ReadingAxis {
  const { label, scale, from, to } = fields(value);
  const known = CHART_SCALES.find((one) => one === scale) ?? "linear";
  /** An end that the scale cannot have is not one. */
  const end = (one: unknown): string => {
    const text = line(one);
    if (known === "category") return "";
    const number = known === "date" ? chartDate(text) : chartNumber(text);
    const possible = number !== undefined && (known === "linear" || known === "date" || number > 0);
    return possible ? text : "";
  };
  const [first, last] = [end(from), end(to)];
  return { label: line(label), scale: known, from: first, to: last === first ? "" : last };
}

/** Reads the answer of a model. Undefined: it says nothing of a chart. */
export function parseReading(answer: string): ChartReading | undefined {
  let value: Record<string, unknown>;
  try {
    value = fields(JSON.parse(/\{[\s\S]*\}/.exec(answer)?.[0] ?? ""));
  } catch {
    return undefined;
  }
  if (!["x", "y"].every((name) => typeof value[name] === "object" && value[name] !== null))
    return undefined;
  const kind = CHART_KINDS.find((one) => one === value.kind);
  const names = (Array.isArray(value.series) ? value.series : []).map(line);
  return {
    ...(kind === undefined ? {} : { kind }),
    shows: line(value.shows),
    x: axisOf(value.x),
    y: axisOf(value.y),
    series: [...new Set(names.filter((name) => name !== ""))].slice(0, MOST_SERIES),
  };
}
