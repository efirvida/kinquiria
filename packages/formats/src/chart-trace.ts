import { likeColour } from "./chart-colours.js";
import {
  type ChartPoint,
  type ChartScale,
  type ChartSeries,
  type Place,
  pointValue,
  type ReadChart,
  solve,
} from "./chart-data.js";
import type { Area, Colour, Pixels } from "./chart-find.js";

/**
 * What a person draws over a chart, and what comes of it (ADR-0082, amendment of 2026-12-25): the line through the places they
 * chose, the same line moved to the ink beside it, points along it, a function that describes it, and the measure of two places.
 */

export const FIT_FORMS = ["power", "linear", "exponential", "logarithmic", "polynomial"] as const;
export type FitForm = (typeof FIT_FORMS)[number];

export interface ChartTrace {
  /** Where the person put it. */
  readonly knots: readonly Place[];
  /** A curve through them, and not straight from one to the next. */
  readonly smooth: boolean;
  /** What it gives: points along it, its corners, or points along it and the function that describes it. */
  readonly as: "along" | "corners" | "function";
  /** How many points along it. */
  readonly count: number;
  readonly form?: FitForm;
  /** The same line on the ink beside it. */
  readonly tight?: readonly Place[];
  /** The places of `tight` where no ink was told apart: they follow what the person drew. */
  readonly unseen?: readonly number[];
}

/* ---------- The line ---------- */

/** How far apart, in pixels, the places of a line are. */
const STEP = 2;
const far = (a: Place, b: Place) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** The curve through all the places (centripetal Catmull–Rom: it makes no loops between them), or straight from one to the next. */
export function curveOf({ knots, smooth }: Pick<ChartTrace, "knots" | "smooth">): readonly Place[] {
  const own = knots.filter((at, i) => i === 0 || far(knots[i - 1] as Place, at) > 0.01);
  const [first, last] = [own[0], own.at(-1)];
  if (first === undefined || last === undefined || own.length < 2) return own;
  const second = own[1] as Place;
  const before = own.at(-2) as Place;
  // The ends go on as they come: a place beyond each, in the mirror.
  const all: Place[] = [
    [2 * first[0] - second[0], 2 * first[1] - second[1]],
    ...own,
    [2 * last[0] - before[0], 2 * last[1] - before[1]],
  ];
  const line: Place[] = [first];
  for (let i = 1; i < all.length - 2; i++) {
    const [a, b, c, d] = [all[i - 1], all[i], all[i + 1], all[i + 2]] as [
      Place,
      Place,
      Place,
      Place,
    ];
    const steps = Math.max(1, Math.ceil(far(b, c) / STEP));
    const [t1, t2, t3] = [far(a, b), far(b, c), far(c, d)].map(Math.sqrt) as [
      number,
      number,
      number,
    ];
    for (let k = 1; k <= steps; k++) {
      const part = k / steps;
      if (!smooth || own.length === 2) {
        line.push([b[0] + (c[0] - b[0]) * part, b[1] + (c[1] - b[1]) * part]);
        continue;
      }
      const t = t1 + part * t2;
      const mix = (p: Place, q: Place, from: number, to: number): Place => {
        const w = (t - from) / (to - from);
        return [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w];
      };
      const [ab, bc, cd] = [
        mix(a, b, 0, t1),
        mix(b, c, t1, t1 + t2),
        mix(c, d, t1 + t2, t1 + t2 + t3),
      ];
      line.push(mix(mix(ab, bc, 0, t1 + t2), mix(bc, cd, t1, t1 + t2 + t3), t1, t1 + t2));
    }
  }
  return line;
}

/** The direction of the line at one of its places, looked at a little before and after. */
function direction(line: readonly Place[], i: number): Place {
  const [a, b] = [line[Math.max(0, i - 3)], line[Math.min(line.length - 1, i + 3)]] as [
    Place,
    Place,
  ];
  const long = far(a, b) || 1;
  return [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
}

/* ---------- Tightened to the ink ---------- */

export interface Tightened {
  readonly line: readonly Place[];
  /** The places of the line in stretches without ink that are too long to be the space between two dashes. */
  readonly unseen: readonly number[];
  readonly colour: Colour;
  /** How far, in pixels, it was moved where ink was seen, on average. */
  readonly moved: number;
}

/** A stretch without ink that is longer than this, in pixels, is said. */
const DASH = 14;
const median = (all: readonly number[]) => [...all].sort((a, b) => a - b)[all.length >> 1] ?? 0;

/**
 * Moves a line to the ink of one colour beside it, looking across it as far as `reach`. Of the ways through that ink the one is
 * taken that bends least, so that another line that crosses does not lead away. Where there is none, or a mark lies over it, the
 * line goes on as it was drawn, from where the ink left it.
 */
function tightenTo(
  pixels: Pixels,
  area: Area,
  line: readonly Place[],
  reach: number,
  colour: Colour,
): Tightened | undefined {
  const same = likeColour(colour);
  const width = 2 * reach + 1;
  const across = line.map((_, i): Place => {
    const [x, y] = direction(line, i);
    return [-y, x];
  });
  const on = line.map(([x, y], i) => {
    const [nx, ny] = across[i] as Place;
    return Array.from({ length: width }, (_, k) => {
      const [px, py] = [Math.floor(x + nx * (k - reach)), Math.floor(y + ny * (k - reach))];
      if (px < area.left || px >= area.right || py < area.top || py >= area.bottom) return false;
      const at = (py * pixels.width + px) * 4;
      return same([pixels.data[at] ?? 255, pixels.data[at + 1] ?? 255, pixels.data[at + 2] ?? 255]);
    });
  });
  // The cheapest way from one end to the other: off the ink costs, and so does going aside.
  let cost = Array.from({ length: width }, () => 0);
  const came = on.map((row) => {
    const next: number[] = [];
    const from: number[] = [];
    for (let k = 0; k < width; k++) {
      let best = Number.POSITIVE_INFINITY;
      let at = k;
      for (let j = Math.max(0, k - 2); j <= Math.min(width - 1, k + 2); j++) {
        const total = (cost[j] ?? 0) + 0.2 * Math.abs(j - k);
        if (total < best) {
          best = total;
          at = j;
        }
      }
      next.push(best + (row[k] ? 0 : 1) + 0.004 * Math.abs(k - reach));
      from.push(at);
    }
    cost = next;
    return from;
  });
  let k = cost.indexOf(Math.min(...cost));
  const way: number[] = [];
  for (let i = line.length - 1; i >= 0; i--) {
    way[i] = k;
    k = came[i]?.[k] ?? k;
  }
  const runs = way.map((at, i) => {
    const row = on[i] ?? [];
    if (!row[at]) return undefined;
    let [low, high] = [at, at];
    while (row[low - 1]) low--;
    while (row[high + 1]) high++;
    return { middle: (low + high) / 2 - reach, thick: high - low + 1 };
  });
  const thick = median(runs.flatMap((run) => run?.thick ?? []));
  // Much thicker than the line is a mark over it, or another line that joins it: its middle is not that of the line.
  const seen = runs.map((run) =>
    run && run.thick <= Math.max(thick * 1.6, thick + 2) ? run.middle : undefined,
  );
  const here = seen.flatMap((middle, i) => (middle === undefined ? [] : [i]));
  if (here.length < line.length * 0.3) return undefined;
  let after = 0;
  const offsets = seen.map((middle, i) => {
    if (middle !== undefined) return middle;
    while ((here[after] ?? line.length) < i) after++;
    const [before, next] = [here[after - 1], here[after]];
    const [a, b] = [before, next].map((one) => (one === undefined ? undefined : seen[one]));
    if (a === undefined || before === undefined) return b ?? 0;
    if (b === undefined || next === undefined) return a;
    return a + ((b - a) * (i - before)) / (next - before);
  });
  // The middle of a run is in halves of a pixel: a few beside it give the rest.
  const smooth = offsets.map((_, i) => {
    const reaches = Math.min(2, i, offsets.length - 1 - i);
    const near = offsets.slice(i - reaches, i + reaches + 1);
    return near.reduce((sum, one) => sum + one, 0) / near.length;
  });
  const moved = line.map(([x, y], i): Place => {
    const [nx, ny] = across[i] as Place;
    return [x + nx * (smooth[i] ?? 0), y + ny * (smooth[i] ?? 0)];
  });
  const unseen: number[] = [];
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] !== undefined) continue;
    const from = i;
    while (i + 1 < seen.length && seen[i + 1] === undefined) i++;
    const ends = [moved[from], moved[i]] as [Place, Place];
    if (far(...ends) <= DASH) continue;
    for (let j = from; j <= i; j++) unseen.push(j);
  }
  return {
    line: moved,
    unseen,
    colour,
    moved: here.reduce((sum, i) => sum + Math.abs(seen[i] ?? 0), 0) / here.length,
  };
}

/**
 * The line that a person drew, on the ink beside it: of the first colours that fit, the one that is seen along most of it and
 * nearest to it. Undefined when none is beside it.
 */
export function tighten(
  pixels: Pixels,
  area: Area,
  trace: Pick<ChartTrace, "knots" | "smooth">,
  colours: readonly Colour[],
  reach = Math.max(10, Math.round((area.right - area.left) * 0.03)),
): Tightened | undefined {
  const line = curveOf(trace);
  if (line.length < 4) return undefined;
  const rank = ({ unseen, moved }: Tightened) =>
    unseen.length / line.length + (0.5 * moved) / reach;
  return colours
    .flatMap((colour) => tightenTo(pixels, area, line, reach, colour) ?? [])
    .sort((a, b) => rank(a) - rank(b))[0];
}

/** How far, in pixels, the ink led a line away from the drawing, on average, and between which places the drawing was kept. */
export function tightenedBy(
  trace: ChartTrace,
): { moved: number; kept: [Place, Place][] } | undefined {
  const { tight } = trace;
  if (tight === undefined) return undefined;
  const line = curveOf(trace);
  const unseen = new Set(trace.unseen);
  let [sum, count] = [0, 0];
  const kept: [Place, Place][] = [];
  tight.forEach((at, i) => {
    if (!unseen.has(i)) {
      sum += far(at, line[i] ?? at);
      count++;
      return;
    }
    const last = kept.at(-1);
    if (last !== undefined && unseen.has(i - 1)) last[1] = at;
    else kept.push([at, at]);
  });
  return { moved: count === 0 ? 0 : sum / count, kept };
}

/* ---------- Points ---------- */

/** How well, in pixels, a line is drawn between the places a person chose. Declared, not measured. */
const DRAWING = 2;
/** The same height on a steep line is a greater part of it; beyond this it says nothing more. */
const STEEPEST = 20;

/** The points that a line gives. Where it is steep, a place beside the line is far above or below it, and its spread says so. */
export function tracePoints(trace: ChartTrace): ChartPoint[] {
  const line = trace.tight ?? curveOf(trace);
  const unseen = new Set(trace.unseen);
  const point = (i: number, at: Place, exact: boolean): ChartPoint => {
    const [x, y] = direction(line, i);
    const steep = Math.min(STEEPEST, Math.abs(y / (x || 1e-9)));
    // The one pixel of choosing a place is counted already (`CHOOSING`).
    const spread = Math.sqrt(Math.max(0, (exact ? 1 : DRAWING ** 2) * (1 + steep ** 2) - 1));
    const tight = trace.tight !== undefined && !unseen.has(i);
    return {
      at,
      made: tight ? "tightened" : "hand",
      traced: true,
      ...(spread > 0.5 && { spread }),
    };
  };
  if (trace.as === "corners")
    return trace.knots.map((knot) => {
      let nearest = 0;
      line.forEach((at, i) => {
        if (far(at, knot) < far(line[nearest] as Place, knot)) nearest = i;
      });
      return point(nearest, trace.tight ? (line[nearest] as Place) : knot, true);
    });
  const long = [0];
  for (let i = 1; i < line.length; i++)
    long.push((long[i - 1] ?? 0) + far(line[i - 1] as Place, line[i] as Place));
  const whole = long.at(-1) ?? 0;
  const count = Math.max(2, Math.min(400, Math.round(trace.count)));
  let i = 0;
  return Array.from({ length: count }, (_, n) => {
    const along = (whole * n) / (count - 1);
    while (i < line.length - 2 && (long[i + 1] ?? 0) < along) i++;
    const [a, b] = [line[i], line[i + 1]] as [Place, Place];
    const part = Math.min(
      1,
      (along - (long[i] ?? 0)) / Math.max(1e-9, (long[i + 1] ?? 0) - (long[i] ?? 0)),
    );
    return point(
      i,
      [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part],
      trace.tight !== undefined && !unseen.has(i),
    );
  });
}

/* ---------- A function ---------- */

export interface ChartFit {
  readonly form: FitForm;
  /** linear a + b x; power a x^b; exponential a e^(b x); logarithmic a + b ln x; polynomial a + b x + c x², or with d x³. */
  readonly terms: readonly number[];
  readonly from: number;
  readonly to: number;
  /** The farthest it is from the line, up or down. */
  readonly farthest: number;
  /** The greatest value of the line, whatever its sign: `farthest` is to be read against it. */
  readonly size: number;
}

const calculate = (form: FitForm, terms: readonly number[], x: number): number => {
  const [a = 0, b = 0, c = 0, d = 0] = terms;
  if (form === "power") return a * x ** b;
  if (form === "exponential") return a * Math.exp(b * x);
  if (form === "logarithmic") return a + b * Math.log(x);
  return a + b * x + c * x ** 2 + d * x ** 3;
};

/** The terms that are nearest to the values, by least squares over the given columns. */
function nearest(
  columns: readonly (readonly number[])[],
  values: readonly number[],
  weight?: readonly number[],
) {
  const w = (i: number) => weight?.[i] ?? 1;
  return solve(
    columns.map((one) => [
      ...columns.map((other) => one.reduce((sum, v, i) => sum + w(i) * v * (other[i] ?? 0), 0)),
      one.reduce((sum, v, i) => sum + w(i) * v * (values[i] ?? 0), 0),
    ]),
  );
}

/** Written with this many digits, the function would be another one: more are given until it is the same. */
const rounded = (terms: readonly number[], digits: number) =>
  terms.map((term) => Number(term.toPrecision(digits)));

/**
 * The function of one form that is nearest to a line, in the values of the axes and as it is seen: on a logarithmic vertical axis
 * a part of the value counts, and not its amount. A word when that form cannot be: `axis` (dates or names), `sign` (a logarithm of
 * zero or less), `turns` (more than one value for one x).
 */
export function fitTrace(
  read: ReadChart,
  series: Pick<ChartSeries, "name" | "axis">,
  trace: ChartTrace,
  form: FitForm,
  scales: { readonly x: ChartScale; readonly y: ChartScale },
): ChartFit | "axis" | "sign" | "turns" {
  if (form !== "polynomial") return fitOf(read, series, trace, form, scales, 1);
  const square = fitOf(read, series, trace, form, scales, 2);
  if (typeof square === "string") return square;
  // The cube is taken when the square is seen to be another line.
  const cube = fitOf(read, series, trace, form, scales, 3);
  return typeof cube === "object" &&
    cube.farthest < square.farthest / 2 &&
    square.farthest > square.size * 0.005
    ? cube
    : square;
}

function fitOf(
  read: ReadChart,
  series: Pick<ChartSeries, "name" | "axis">,
  trace: ChartTrace,
  form: FitForm,
  scales: { readonly x: ChartScale; readonly y: ChartScale },
  degree: number,
): ChartFit | "axis" | "sign" | "turns" {
  if ([scales.x, scales.y].some((scale) => scale === "date" || scale === "category")) return "axis";
  const line = trace.tight ?? curveOf(trace);
  const steps = line.slice(1).map((at, i) => at[0] - (line[i] as Place)[0]);
  const back = steps.reduce((sum, step) => sum + Math.max(0, -step), 0);
  const forth = steps.reduce((sum, step) => sum + Math.max(0, step), 0);
  if (Math.min(back, forth) > 3) return "turns";
  const values = line.map((at) => {
    const value = pointValue(read, { ...series, points: [] }, { at, made: "hand" });
    return [Number(value.x), Number(value.y)] as const;
  });
  const [xs, ys] = [values.map(([x]) => x), values.map(([, y]) => y)];
  const relative = scales.y !== "linear";
  const curved = form === "power" || form === "exponential";
  const overLog = form === "power" || form === "logarithmic";
  const side = Math.sign(ys[0] ?? 1) || 1;
  if ((overLog && xs.some((x) => x <= 0)) || (curved && ys.some((y) => y * side <= 0)))
    return "sign";
  // Around the middle and of the size of one, so that nothing is lost in the sums; turned back below.
  const own = overLog ? xs.map(Math.log) : xs;
  const [low, high] = [Math.min(...own), Math.max(...own)];
  const [middle, half] = [(low + high) / 2, (high - low) / 2 || 1];
  const us = own.map((x) => (x - middle) / half);
  const ones = us.map(() => 1);
  let terms: number[] | undefined;
  if (curved) {
    const logs = ys.map((y) => Math.log(y * side));
    terms = nearest([ones, us], logs);
    // On a linear axis the amounts count: a few steps from there.
    for (let turn = 0; terms && !relative && turn < 12; turn++) {
      const [p = 0, q = 0] = terms;
      const now = us.map((u) => Math.exp(p + q * u));
      const change = nearest(
        [now, now.map((f, i) => f * (us[i] ?? 0))],
        ys.map((y, i) => y * side - (now[i] ?? 0)),
      );
      if (!change) break;
      terms = [p + (change[0] ?? 0), q + (change[1] ?? 0)];
    }
    if (terms) {
      const [p = 0, q = 0] = terms;
      terms = [side * Math.exp(p - (q * middle) / half), q / half];
    }
  } else {
    const powers = Array.from({ length: degree + 1 }, (_, n) => us.map((u) => u ** n));
    const found = nearest(
      powers,
      ys,
      relative ? ys.map((y) => 1 / Math.max(1e-300, y * y)) : undefined,
    );
    if (found) {
      // From powers of u = (x − m) / h to powers of x.
      terms = Array.from({ length: degree + 1 }, () => 0);
      found.forEach((term, n) => {
        let choose = 1;
        for (let k = 0; k <= n; k++) {
          terms = terms as number[];
          terms[k] = (terms[k] ?? 0) + (term * choose * (-middle) ** (n - k)) / half ** n;
          choose = (choose * (n - k)) / (k + 1);
        }
      });
    }
  }
  if (!terms?.every(Number.isFinite)) return "sign";
  const farthest = (of: readonly number[]) =>
    Math.max(...values.map(([x, y]) => Math.abs(calculate(form, of, x) - y)));
  const exact = farthest(terms);
  const size = Math.max(...ys.map(Math.abs));
  const room = Math.max(exact * 0.02, size * 1e-4);
  let digits = 3;
  while (digits < 15 && farthest(rounded(terms, digits)) > exact + room) digits++;
  const told = rounded(terms, digits);
  return {
    form,
    terms: told,
    from: Math.min(...xs),
    to: Math.max(...xs),
    farthest: farthest(told),
    size,
  };
}

const latexNumber = (value: number): string => {
  const text =
    Math.abs(value) >= 1e6 || (value !== 0 && Math.abs(value) < 1e-3)
      ? value.toExponential()
      : String(value);
  const [own = "", power] = text.split("e");
  return power === undefined ? own : `${own}\\times 10^{${Number(power)}}`;
};
const plus = (value: number, write: (value: number) => string) =>
  `${value < 0 ? "-" : "+"} ${write(Math.abs(value))}`;

/** The function as LaTeX, of x and y. */
export function fitLatex({ form, terms }: ChartFit): string {
  const [a = 0, b = 0, ...rest] = terms;
  const number = latexNumber;
  if (form === "power") return `y = ${number(a)}\\,x^{${number(b)}}`;
  if (form === "exponential") return `y = ${number(a)}\\,e^{${number(b)}\\,x}`;
  if (form === "logarithmic") return `y = ${number(a)} ${plus(b, number)}\\ln x`;
  return `y = ${number(a)} ${plus(b, number)}\\,x${rest.map((c, i) => ` ${plus(c, number)}\\,x^{${i + 2}}`).join("")}`;
}

/** The function as a line of Python, of `x`; the ones with a logarithm or an exponential use numpy as `np`. */
export function fitPython({ form, terms }: ChartFit): string {
  const [a = 0, b = 0, ...rest] = terms;
  if (form === "power") return `y = ${a} * x ** ${b < 0 ? `(${b})` : b}`;
  if (form === "exponential") return `y = ${a} * np.exp(${b} * x)`;
  if (form === "logarithmic") return `y = ${a} ${plus(b, String)} * np.log(x)`;
  return `y = ${a} ${plus(b, String)} * x${rest.map((c, i) => ` ${plus(c, String)} * x**${i + 2}`).join("")}`;
}

/* ---------- Two places ---------- */

export interface Measured {
  readonly from: ReturnType<typeof pointValue>;
  readonly to: ReturnType<typeof pointValue>;
  /** Of the numbers of an axis; absent on an axis of dates or names. */
  readonly x?: { readonly by: number; readonly unsure: number; readonly times?: number };
  readonly y?: { readonly by: number; readonly unsure: number; readonly times?: number };
  /** For each unit of x, for each tenfold of x, or, with both axes logarithmic, the power of x. */
  readonly slope?: { readonly value: number; readonly of: "unit" | "decade" | "power" };
}

/** What there is between two places of the picture. */
export function measure(
  read: ReadChart,
  series: ChartSeries,
  a: Place,
  b: Place,
  scales: { readonly x: ChartScale; readonly y: ChartScale },
): Measured {
  const [from, to] = [a, b].map((at) => pointValue(read, series, { at, made: "hand" })) as [
    Measured["from"],
    Measured["to"],
  ];
  const isNumber = (scale: ChartScale) => scale !== "date" && scale !== "category";
  const isLog = (scale: ChartScale) => isNumber(scale) && scale !== "linear";
  const between = (key: "x" | "y") => {
    const [p, q] = [Number(from[key]), Number(to[key])];
    const doubt = key === "x" ? "xUncertainty" : "yUncertainty";
    return {
      by: q - p,
      unsure: Math.hypot(from[doubt] ?? 0, to[doubt] ?? 0),
      ...(p !== 0 && q / p > 0 && { times: q / p }),
    };
  };
  const x = isNumber(scales.x) ? between("x") : undefined;
  const y = isNumber(scales.y) ? between("y") : undefined;
  const slope = (): Measured["slope"] => {
    if (!x || !y || x.by === 0) return undefined;
    if (!isLog(scales.x) || x.times === undefined) return { value: y.by / x.by, of: "unit" };
    if (isLog(scales.y) && y.times !== undefined)
      return { value: Math.log(y.times) / Math.log(x.times), of: "power" };
    return { value: y.by / Math.log10(x.times), of: "decade" };
  };
  const steep = slope();
  return { from, to, ...(x && { x }), ...(y && { y }), ...(steep && { slope: steep }) };
}
