/** What a chart of a table takes and draws (ADR-0072 decisions 11 to 17), apart from how it looks (`CsvChart.tsx`). */
import type { ChartData } from "../../ui/chart-export.ts";
import { isMissing, isNumber, type Rows } from "./sheet.ts";
import type { View } from "./view.ts";

export const KINDS = ["points", "line", "bars", "histogram", "heat", "surface"] as const;
export type Kind = (typeof KINDS)[number];
export type Role = "x" | "y" | "z" | "colour" | "size";
/** The columns chosen for a chart, as places in the file. */
export type Choice = { readonly kind: Kind } & { readonly [role in Role]?: number };

/** The roles of each kind, in the order the panel asks for them, and whether each is needed. */
export const ROLES: Readonly<Record<Kind, Readonly<Partial<Record<Role, boolean>>>>> = {
  points: { x: true, y: true, z: false, colour: false, size: false },
  line: { x: true, y: true, colour: false },
  bars: { x: true, y: true, colour: false },
  histogram: { x: true, colour: false },
  heat: { x: true, y: true, colour: true },
  surface: { x: true, y: true, z: true },
};
export const rolesOf = (kind: Kind): readonly Role[] => Object.keys(ROLES[kind]) as Role[];

/** Above this many points a chart of points or lines draws a sample. */
export const MOST_POINTS = 5000;
/** The colours there are for the values of a column. */
export const MOST_GROUPS = 8;
/** The values of a column that bars and heat maps give a place. */
export const MOST_PLACES = 24;

/** The roles that only a column of numbers can fill. */
export function needsNumbers(kind: Kind, role: Role): boolean {
  if (role === "z" || role === "size") return true;
  if (role === "y") return kind !== "heat";
  if (role === "x") return kind !== "bars" && kind !== "heat";
  return kind === "heat";
}

/** What a chart asks of a column: how its values are read, and how many different ones there are (up to a few more than fit). */
export interface Column {
  readonly name: string;
  /** Most of its values are numbers; the few that are not are left out of a chart, and counted. */
  readonly numbers: boolean;
  /** Its different values, in order; `undefined` when there are more than have a place. */
  readonly values: readonly string[] | undefined;
  /** Some of its values are on more than one row: it says what a row belongs to, not which row it is. */
  readonly repeats: boolean;
}

const order = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const inOrder = (values: Iterable<string>): string[] => [...values].sort(order.compare);

export function columnsOf(names: readonly string[], rows: Rows): Column[] {
  return names.map((name, col) => {
    const values = new Set<string>();
    let there = 0;
    let numbers = 0;
    for (const row of rows) {
      const value = (row?.[col] ?? "").trim();
      if (isMissing(value)) continue;
      there++;
      if (isNumber(value)) numbers++;
      if (values.size <= MOST_PLACES) values.add(value);
    }
    return {
      name,
      numbers: there > 0 && numbers * 2 > there,
      values: values.size <= MOST_PLACES ? inOrder(values) : undefined,
      repeats: values.size < there,
    };
  });
}

/**
 * The first chart of a kind: the first columns that vary and can fill what it needs, in the order that a spreadsheet takes them (the
 * first goes across); what finds none is left to choose.
 */
export function firstChoice(kind: Kind, columns: readonly Column[]): Choice {
  const varies = ({ values }: Column) => values === undefined || values.length > 1;
  const places = (test: (column: Column) => boolean) =>
    columns.flatMap((column, at) => (varies(column) && test(column) ? [at] : []));
  const numbers = places((column) => column.numbers);
  const words = places(
    (column) => !column.numbers && column.repeats && column.values !== undefined,
  );
  const groups = words.filter((at) => (columns[at]?.values?.length ?? 0) <= MOST_GROUPS);
  const pick = (chosen: Partial<Record<Role, number | undefined>>): Choice =>
    ({
      kind,
      ...Object.fromEntries(Object.entries(chosen).filter(([, col]) => col !== undefined)),
    }) as Choice;
  switch (kind) {
    case "points":
      return pick({ x: numbers[0], y: numbers[1], colour: groups[0] });
    case "line":
      return pick({ x: numbers[0], y: numbers[1] });
    case "bars":
      return pick({ x: words[0], y: numbers[1] ?? numbers[0] });
    case "histogram":
      return pick({ x: numbers[0] });
    case "heat":
      return pick({ x: words[0], y: words[1], colour: numbers[1] ?? numbers[0] });
    case "surface":
      return pick({ x: numbers[0], y: numbers[1], z: numbers[2] });
  }
}

/** A longer description is a sentence, and not what an axis is called. */
const LONGEST_TITLE = 40;
/** What a column is called in a chart: what was said of it when that is short, else its name; with its unit. */
export function titleOf(name: string, said: { what?: string; unit?: string } | undefined): string {
  const { what = "", unit } = said ?? {};
  const title = what !== "" && what.length <= LONGEST_TITLE ? what : name;
  return unit === undefined || title.includes(unit) ? title : `${title} (${unit})`;
}

/** The choice of a view that still fits the table, or the first one. */
export function choiceOf(view: View, columns: readonly Column[]): Choice {
  const { chart } = view;
  const fits =
    chart !== undefined &&
    rolesOf(chart.kind).every((role) => {
      const col = chart[role];
      if (col === undefined) return true;
      const column = columns[col];
      return column !== undefined && (column.numbers || !needsNumbers(chart.kind, role));
    });
  return fits ? chart : firstChoice("points", columns);
}

/** One row of the table, read as the chart reads it. */
export interface Datum {
  readonly row: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: number;
  /** The colour's number, when it is a scale. */
  readonly shade: number;
  /** The place of its group; 0 without groups. */
  readonly group: number;
}

export interface Drawn {
  readonly data: readonly Datum[];
  /** The groups the colour makes; empty when it makes none. */
  readonly groups: readonly string[];
  /** The colour is a scale of numbers. */
  readonly shaded: boolean;
  /** The colour's column has more values than there are colours, so nothing is drawn by colour. */
  readonly tooMany: boolean;
  /** The rows the table shows, and of them how many are left out, and why. */
  readonly shown: number;
  readonly missing: number;
  readonly notNumbers: number;
  /** The rows shown that have not arrived yet. */
  readonly waiting: number;
}

/** The rows that can be drawn, out of the ones the table shows; nothing is filled in (decision 15). */
export function drawnOf(
  choice: Choice,
  columns: readonly Column[],
  rows: Rows,
  shown: readonly number[],
): Drawn {
  const { kind } = choice;
  const colour = choice.colour === undefined ? undefined : columns[choice.colour];
  const shaded = colour?.numbers === true && (kind === "heat" || kind === "points");
  const grouped = colour !== undefined && !shaded;
  const tooMany = grouped && (colour.values === undefined || colour.values.length > MOST_GROUPS);
  const groups = grouped && !tooMany ? (colour.values ?? []) : [];
  const used = rolesOf(kind).filter(
    (role) => choice[role] !== undefined && !(role === "colour" && tooMany),
  );
  const data: Datum[] = [];
  let missing = 0;
  let notNumbers = 0;
  let waiting = 0;
  for (const at of shown) {
    const row = rows[at];
    if (row === undefined) {
      waiting++;
      continue;
    }
    const cell = (role: Role) => (row[choice[role] ?? -1] ?? "").trim();
    if (used.some((role) => isMissing(cell(role)))) {
      missing++;
      continue;
    }
    if (
      used.some(
        (role) =>
          (needsNumbers(kind, role) || (role === "colour" && shaded)) && !isNumber(cell(role)),
      )
    ) {
      notNumbers++;
      continue;
    }
    const number = (role: Role) => (isNumber(cell(role)) ? Number(cell(role)) : 0);
    data.push({
      row,
      x: number("x"),
      y: number("y"),
      z: number("z"),
      size: number("size"),
      shade: shaded ? number("colour") : 0,
      group: groups.length === 0 ? 0 : groups.indexOf(cell("colour")),
    });
  }
  return { data, groups, shaded, tooMany, shown: shown.length, missing, notNumbers, waiting };
}

/** An even sample of `data` when there are more points than a chart draws. */
export function sampleOf<T>(data: readonly T[], most = MOST_POINTS): readonly T[] {
  if (data.length <= most) return data;
  return Array.from({ length: most }, (_, at) => data[Math.floor((at * data.length) / most)] as T);
}

/** The least and the greatest, for lists too long to spread into a call. */
export function extent(values: readonly number[]): readonly [number, number] {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (value < low) low = value;
    if (value > high) high = value;
  }
  return values.length === 0 ? [0, 0] : [low, high];
}

/** The mean of some rows, and how many they are. */
export interface Mean {
  readonly mean: number;
  readonly n: number;
}
const meanOf = (values: readonly number[]): Mean | undefined =>
  values.length === 0
    ? undefined
    : { mean: values.reduce((sum, value) => sum + value, 0) / values.length, n: values.length };

/** The means of `value` for each place of two keys; a pair that no row has is `undefined`, never zero. */
function means(
  data: readonly Datum[],
  first: readonly string[],
  second: readonly string[],
  keyOf: (datum: Datum) => readonly [string, string],
  value: (datum: Datum) => number,
): (Mean | undefined)[][] {
  const found = new Map<string, number[]>();
  for (const datum of data) {
    const key = JSON.stringify(keyOf(datum));
    const values = found.get(key);
    if (values) values.push(value(datum));
    else found.set(key, [value(datum)]);
  }
  return first.map((a) => second.map((b) => meanOf(found.get(JSON.stringify([a, b])) ?? [])));
}

/** The different values a column has in the rows drawn, in order, and how many of them have no place. */
function placesOf(data: readonly Datum[], col: number) {
  const all = inOrder(new Set(data.map(({ row }) => (row[col] ?? "").trim())));
  return { places: all.slice(0, MOST_PLACES), over: Math.max(0, all.length - MOST_PLACES) };
}

/** Bars: the mean of Y for each value of X, by group. */
export function barsOf({ data, groups }: Drawn, x: number) {
  const { places, over } = placesOf(data, x);
  const names = groups.length > 0 ? groups : [""];
  const cells = means(
    data,
    places,
    names,
    (datum) => [(datum.row[x] ?? "").trim(), groups[datum.group] ?? ""],
    (datum) => datum.y,
  );
  return { places, over, cells };
}

/** Heat map: the mean of the colour for each pair of X and Y; `cells` by Y, then X. */
export function heatOf({ data }: Drawn, x: number, y: number) {
  const across = placesOf(data, x);
  const down = placesOf(data, y);
  const cells = means(
    data,
    down.places,
    across.places,
    ({ row }) => [(row[y] ?? "").trim(), (row[x] ?? "").trim()],
    (datum) => datum.shade,
  );
  const many = cells.flat().filter((cell) => cell !== undefined && cell.n > 1).length;
  return { across, down, cells, many };
}

/** Histogram: ⌈log₂ n⌉ + 1 bins of the same width (the rule of Sturges), and the rows of each group in each. */
export function binsOf({ data, groups }: Drawn) {
  const [low, high] = extent(data.map(({ x }) => x));
  // Rows that all have one value make one bin.
  const count = high === low ? 1 : Math.ceil(Math.log2(data.length)) + 1;
  const width = (high - low) / count || 1;
  const bins = Array.from({ length: count }, () => Array(Math.max(1, groups.length)).fill(0));
  for (const { x, group } of data) {
    const bin = bins[Math.min(count - 1, Math.floor((x - low) / width))];
    if (bin) bin[group]++;
  }
  return { low, width, bins: bins as number[][] };
}

/** A surface needs one row for each pair of X and Y; `heights` by X, then Y, only when it has them. */
export function surfaceOf({ data }: Drawn) {
  const ascending = (values: Iterable<number>) => [...new Set(values)].sort((a, b) => a - b);
  const xs = ascending(data.map(({ x }) => x));
  const ys = ascending(data.map(({ y }) => y));
  const at = new Map(data.map(({ x, y, z }) => [`${x} ${y}`, z]));
  const whole =
    xs.length > 1 &&
    ys.length > 1 &&
    data.length === xs.length * ys.length &&
    at.size === data.length &&
    data.length <= MOST_POINTS;
  const heights = whole ? xs.map((x) => ys.map((y) => at.get(`${x} ${y}`) ?? 0)) : undefined;
  return { xs, ys, heights };
}

/** Round values between `low` and `high`, about `count` of them. */
export function ticksOf(low: number, high: number, count = 5): number[] {
  const raw = (high - low) / count || 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((times) => times * power).find((one) => one >= raw) ?? raw;
  const ticks: number[] = [];
  for (let at = Math.ceil(low / step); at * step <= high + step * 1e-6; at++)
    ticks.push(Number((at * step).toPrecision(12)));
  return ticks;
}

/** A number as a chart writes it, short: "9320", "154 k", "1.2 M". */
export function short(value: number, digits = 0): string {
  const size = Math.abs(value);
  const at = (n: number, places: number) => String(Number(n.toFixed(places + digits)));
  if (size >= 1e15 || (size > 0 && size < 1e-4)) return value.toExponential(2);
  if (size >= 1e6) return `${at(value / 1e6, 2)} M`;
  if (size >= 1e4) return `${at(value / 1e3, 0)} k`;
  return size > 0 && size < 1 ? String(Number(value.toPrecision(3 + digits))) : at(value, 2);
}

const TIMES: Readonly<Record<string, number>> = { k: 1e3, M: 1e6 };
/** The marks of an axis, written with as many digits as their places need. */
export function shorts(values: readonly number[]): string[] {
  const gap = Math.abs((values[1] ?? 0) - (values[0] ?? 0));
  const meant = (said: string) => Number.parseFloat(said) * (TIMES[said.slice(-1)] ?? 1);
  for (let digits = 0; digits < 6; digits++) {
    const said = values.map((value) => short(value, digits));
    if (values.every((value, at) => Math.abs(meant(said[at] ?? "") - value) <= gap / 50))
      return said;
  }
  return values.map(String);
}

/**
 * The numbers a chart draws, as a table: the rows with the columns it uses, or what it counted from them. Every row is
 * here, also the ones a sample of the drawing leaves out; a pair with no rows is not.
 */
export function numbersOf(
  choice: Choice,
  columns: readonly Column[],
  drawn: Drawn,
  words: {
    readonly mean: string;
    readonly rows: string;
    readonly from: string;
    readonly to: string;
  },
): ChartData {
  const { kind, x = 0, y = 0, colour } = choice;
  const nameOf = (col: number | undefined) => columns[col ?? -1]?.name ?? "";
  const by = drawn.groups.length > 0 ? [nameOf(colour)] : [];
  const groups = drawn.groups.length > 0 ? drawn.groups : [""];
  const named = (group: number) => (by.length > 0 ? [groups[group] ?? ""] : []);
  if (kind === "histogram") {
    const { low, width, bins } = binsOf(drawn);
    return {
      head: [`${nameOf(x)}, ${words.from}`, words.to, ...by, words.rows],
      rows: bins.flatMap((bin, at) =>
        bin.map((n, group) => [low + at * width, low + (at + 1) * width, ...named(group), n]),
      ),
    };
  }
  if (kind === "bars") {
    const { places, cells } = barsOf(drawn, x);
    return {
      head: [nameOf(x), ...by, `${nameOf(y)}, ${words.mean}`, words.rows],
      rows: cells.flatMap((row, at) =>
        row.flatMap((cell, group) =>
          cell === undefined ? [] : [[places[at] ?? "", ...named(group), cell.mean, cell.n]],
        ),
      ),
    };
  }
  if (kind === "heat") {
    const { across, down, cells } = heatOf(drawn, x, y);
    return {
      head: [nameOf(x), nameOf(y), `${nameOf(colour)}, ${words.mean}`, words.rows],
      rows: cells.flatMap((row, at) =>
        row.flatMap((cell, col) =>
          cell === undefined
            ? []
            : [[across.places[col] ?? "", down.places[at] ?? "", cell.mean, cell.n]],
        ),
      ),
    };
  }
  const used = rolesOf(kind)
    .filter((role) => choice[role] !== undefined && !(role === "colour" && drawn.tooMany))
    .map((role) => choice[role] as number);
  const once = [...new Set(used)];
  return {
    head: once.map(nameOf),
    rows: drawn.data.map(({ row }) => once.map((col) => (row[col] ?? "").trim())),
  };
}
