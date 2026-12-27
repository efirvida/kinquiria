/**
 * Polar charts (ADR-0082 decision 4): a place is an angle about the centre and a distance from it. Which way the angles turn, where
 * they begin and whether they are degrees or radians comes from the known values. Pure.
 */
import type { AxisProblem, ChartAxis, Place, ReadAxis } from "./chart-data.js";
import { chartNumber } from "./chart-data.js";
import type { Pixels } from "./chart-find.js";

const TURN = 2 * Math.PI;
/** The known angles agree with a turn when they are nearer than this to it, in radians. */
const AGREE = 0.12;
/** Two angles nearer than this to the same line through the centre do not say which way they turn. */
const LINE = 0.09;

/** A place as its angle, against the clock from the right, and its distance from the centre. */
export const aboutCentre =
  ([cx, cy]: Place) =>
  ([x, y]: Place): Place => [Math.atan2(cy - y, x - cx), Math.hypot(x - cx, y - cy)];

/** The difference between two angles, from -half to half a turn. */
const between = (a: number, b: number, turn = TURN) => a - b - turn * Math.round((a - b) / turn);

export interface ReadAngles extends ReadAxis {
  /** What a pixel is of an angle, at a distance from the centre: far from it an angle is seen better. */
  grain(distance: number): number;
}

/** Reads the angles of a polar chart from its known values: numbers of a turn, or names around it. */
export function readAngles(
  axis: ChartAxis,
  centre: Place,
  /** How well a value is placed by hand, in pixels. */
  chosen: number,
): ReadAngles | AxisProblem {
  const about = aboutCentre(centre);
  const placed = axis.known.flatMap((known) =>
    known.at ? [{ known, at: about(known.at), value: known.value.trim() }] : [],
  );
  const far = placed.reduce((sum, { at }) => sum + at[1], 0) / Math.max(1, placed.length);
  const grain = (distance: number) => 1 / Math.max(1, Math.min(distance, far));
  const placing = Math.max(chosen, ...placed.map(({ known }) => known.spread ?? chosen));
  if (axis.scale === "category") {
    if (placed.length === 0) return "few";
    if (placed.some(({ value }) => value === "")) return "value";
    if (new Set(placed.map(({ value }) => value)).size < placed.length) return "same";
    return {
      value: (angle) =>
        placed.reduce((best, one) =>
          Math.abs(between(one.at[0], angle)) < Math.abs(between(best.at[0], angle)) ? one : best,
        ).value,
      uncertainty: () => undefined,
      place: (value) => placed.find((one) => one.value === value)?.at[0],
      off: axis.known.map(() => 0),
      worst: 0,
      residual: 0,
      placing: 0,
      grain,
    };
  }
  if (placed.length < 2) return "few";
  const values = placed.map(({ value }) => chartNumber(value));
  if (values.some((value) => value === undefined)) return "value";
  const pairs = placed.map(({ at }, i) => ({ angle: at[0], value: values[i] ?? 0 }));
  const [first] = pairs;
  if (first === undefined || pairs.every(({ value }) => value === first.value)) return "same";
  const tried = [360, TURN].flatMap((turn) =>
    ([1, -1] as const).map((way) => {
      const unit = (way * turn) / TURN;
      // Where the angles begin: the middle of what each known value says.
      const starts = pairs.map(({ angle, value }) => between(value - unit * angle, 0, turn));
      const begin =
        (starts[0] ?? 0) +
        starts.reduce((sum, one) => sum + between(one, starts[0] ?? 0, turn), 0) / starts.length;
      const off = starts.map((one) => Math.abs(between(one, begin, turn) / unit));
      return { turn, unit, begin, off, most: Math.max(...off) };
    }),
  );
  const [best, next] = tried.toSorted((a, b) => a.most - b.most);
  if (best === undefined || best.most > AGREE) return "turn";
  // A half turn is the same one way and the other.
  if (next && next.turn === best.turn && next.most - best.most < LINE) return "opposite";
  const { turn, unit, begin } = best;
  const below = values.some((value) => (value ?? 0) < 0);
  const byKnown = (known: ChartAxis["known"][number]) => {
    const i = placed.findIndex((one) => one.known === known);
    return i < 0 ? 0 : (best.off[i] ?? 0) * (placed[i]?.at[1] ?? 0);
  };
  const off = axis.known.map(byKnown);
  return {
    value: (angle) => {
      const value = begin + unit * angle;
      // The line where the angles begin is read as their beginning, and not as nearly a turn.
      const least = below ? -turn / 2 : -turn * 1e-6;
      return value - turn * Math.floor((value - least) / turn);
    },
    uncertainty: (_, angle) => Math.abs(unit * angle),
    place: (value) => (typeof value === "number" ? (value - begin) / unit : undefined),
    off,
    worst: off.indexOf(Math.max(...off)),
    residual: Math.max(...off),
    placing,
    grain,
  };
}

/** Degrees of the picture of a turn: a pixel of it for each. */
const ACROSS = 1440;
/**
 * The chart unrolled: its angles across, from the right against the clock, and the distance from its centre down. A line around the
 * centre goes there from left to right, and is followed as in any chart. `back` puts a place of it on the chart again.
 */
export function unrolled(
  { width, height, data }: Pixels,
  [cx, cy]: Place,
  reach: number,
): { readonly pixels: Pixels; back(place: Place): Place } {
  const down = Math.max(1, Math.ceil(reach));
  const out = new Uint8ClampedArray(ACROSS * down * 4).fill(255);
  const back = ([x, y]: Place): Place => {
    const angle = (x / ACROSS) * TURN;
    return [cx + Math.cos(angle) * y, cy - Math.sin(angle) * y];
  };
  for (let y = 0; y < down; y++)
    for (let x = 0; x < ACROSS; x++) {
      const [px, py] = back([x + 0.5, y + 0.5]).map(Math.floor);
      if (px === undefined || py === undefined || px < 0 || py < 0 || px >= width || py >= height)
        continue;
      const from = (py * width + px) * 4;
      out.set(data.subarray(from, from + 4), (y * ACROSS + x) * 4);
    }
  return { pixels: { width: ACROSS, height: down, data: out }, back };
}
