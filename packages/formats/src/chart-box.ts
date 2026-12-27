/**
 * Reads one box of a box plot where a person drew it (ADR-0082): its sides, the line of its median and the ends of its whiskers.
 * What is not seen is not given.
 */
import { likeColour } from "./chart-colours.js";
import type { Place } from "./chart-data.js";
import type { Area, Colour, Pixels } from "./chart-find.js";

export interface FoundBox {
  /** The two sides of the box, across the picture. */
  readonly sides: readonly [left: number, right: number];
  /** The heights of its two ends: the upper and the lower quartile. */
  readonly quartiles: readonly [upper: number, lower: number];
  readonly median?: number;
  /** The ends of the whiskers, as heights on the picture. */
  readonly high?: number;
  readonly low?: number;
}

/** How far from what a person drew, in pixels, a side of the box is looked for. */
const REACH = 8;
/** The part of a row or a column that has to be of a line for the line to be there. */
const MOST = 0.85;
/** Only the middle of the box is looked at: a notched box is narrow there, and its corners can be round. */
const MIDDLE = 0.4;
/** A line, and not a second colour of the box. */
const THICKEST = 10;
/** The blank between two dashes of a whisker. */
const DASH = 5;
/** Paler than this against the paper is a grid, and not a whisker. */
const INK = 0.2;

type Test = (at: number) => boolean;
const middle = (from: number, to: number): [number, number] => {
  const [centre, half] = [(from + to) / 2, (Math.abs(to - from) * MIDDLE) / 2];
  return [Math.floor(centre - half), Math.ceil(centre + half)];
};

/** The runs of what passes, each from its first to after its last. */
function runs(passes: Test, from: number, to: number): [number, number][] {
  const all: [number, number][] = [];
  for (let i = from; i < to; i++) {
    if (!passes(i)) continue;
    const last = all.at(-1);
    if (last?.[1] === i) last[1] = i + 1;
    else all.push([i, i + 1]);
  }
  return all;
}

export function findBox(pixels: Pixels, area: Area, from: Place, to: Place): FoundBox | undefined {
  const [left, right] = [Math.min(from[0], to[0]), Math.max(from[0], to[0])];
  const [top, bottom] = [Math.min(from[1], to[1]), Math.max(from[1], to[1])];
  if (right - left < REACH || bottom - top < 4) return undefined;
  const at = (x: number, y: number): Colour => {
    const i =
      (Math.min(pixels.height - 1, Math.max(0, y)) * pixels.width +
        Math.min(pixels.width - 1, Math.max(0, x))) *
      4;
    return [pixels.data[i] ?? 255, pixels.data[i + 1] ?? 255, pixels.data[i + 2] ?? 255];
  };
  const most = (columns: readonly [number, number], rows: readonly [number, number]): Colour => {
    const counts = new Map<string, { colour: Colour; count: number }>();
    for (let y = rows[0]; y < rows[1]; y++)
      for (let x = columns[0]; x < columns[1]; x++) {
        const colour = at(x, y);
        const one = counts.get(colour.join()) ?? { colour, count: 0 };
        one.count++;
        counts.set(colour.join(), one);
      }
    return [...counts.values()].sort((a, b) => b.count - a.count)[0]?.colour ?? [255, 255, 255];
  };
  const columns = middle(left, right);
  const rows = middle(top, bottom);
  const outside = Math.round(left - REACH);
  const isPaper = likeColour(
    most([outside - REACH, outside], [Math.round(top), Math.round(bottom)]),
  );
  const isFill = likeColour(most(columns, [Math.round(top + 2), Math.round(bottom - 2)]));
  const row =
    (is: (colour: Colour) => boolean): Test =>
    (y) => {
      let other = 0;
      for (let x = columns[0]; x < columns[1]; x++) if (!is(at(x, y))) other++;
      return other >= (columns[1] - columns[0]) * MOST;
    };
  const column =
    (is: (colour: Colour) => boolean): Test =>
    (x) => {
      let other = 0;
      for (let y = rows[0]; y < rows[1]; y++) if (!is(at(x, y))) other++;
      return other >= (rows[1] - rows[0]) * MOST;
    };
  /** The side of the box nearest to the one that was drawn: the middle of its line, or where the colour begins. */
  const side = (tests: (is: (colour: Colour) => boolean) => Test, near: number, into: 1 | -1) => {
    const [inked, lined] = [tests(isPaper), tests(isFill)];
    let best: { edge: number; line: number } | undefined;
    for (let i = Math.round(near) - REACH; i <= Math.round(near) + REACH; i++) {
      if (!inked(i) || inked(i - into)) continue;
      let line = 0;
      while (line < THICKEST && inked(i + into * line) && lined(i + into * line)) line++;
      // From the outer edge of its first pixel.
      const edge = into === 1 ? i : i + 1;
      if (best === undefined || Math.abs(edge - near) < Math.abs(best.edge - near))
        best = { edge, line };
    }
    return best && { ...best, at: best.edge + (into * best.line) / 2 };
  };
  const [upper, lower] = [side(row, top, 1), side(row, bottom, -1)];
  const [first, last] = [side(column, left, 1), side(column, right, -1)];
  if (!upper || !lower || !first || !last || upper.at >= lower.at || first.at >= last.at)
    return undefined;

  const lines = runs(row(isFill), upper.edge + upper.line, lower.edge - lower.line).filter(
    ([a, b]) => b - a <= THICKEST,
  );
  // Two lines inside a box can be the median and the mean: which is which is for a person to say.
  const [line] = lines.length === 1 ? lines : [];

  const isPale = likeColour(at(outside, Math.round((top + bottom) / 2)), INK);
  const centre = (first.at + last.at) / 2;
  const arm = Math.max(2, (last.at - first.at) * 0.1);
  const inked = (x: number, y: number) =>
    [-1, 0, 1].some((by) => !isPale(at(Math.floor(x) + by, y)));
  const whisker = (edge: number, step: 1 | -1): number | undefined => {
    const wide = (y: number) => inked(centre - arm, y) && inked(centre + arm, y);
    let end: number | undefined;
    let gap = 0;
    const [min, max] = [
      Math.max(0, area.top - REACH),
      Math.min(pixels.height, area.bottom + REACH),
    ];
    for (let y = step === 1 ? edge : edge - 1; y >= min && y < max && gap <= DASH; y += step) {
      if (!inked(centre, y)) {
        gap++;
        continue;
      }
      gap = 0;
      if (wide(y)) {
        let thick = 1;
        while (thick < THICKEST && wide(y + step * thick)) thick++;
        return (step === 1 ? y : y + 1) + (step * thick) / 2;
      }
      end = step === 1 ? y + 1 : y;
    }
    return end;
  };
  const [high, low] = [whisker(upper.edge, -1), whisker(lower.edge, 1)];
  return {
    sides: [first.at, last.at],
    quartiles: [upper.at, lower.at],
    ...(line && { median: (line[0] + line[1]) / 2 }),
    ...(high !== undefined && { high }),
    ...(low !== undefined && { low }),
  };
}
