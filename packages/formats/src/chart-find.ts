/**
 * Finds what is drawn in one colour on the picture of a chart (ADR-0082): marks, a line or bars. It says where something could
 * not be told apart; it never fills a gap.
 */
import type { Place } from "./chart-data.js";

/** The pixels of a picture, four bytes each: what a canvas gives. */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray | Uint8Array;
}
export type Colour = readonly [red: number, green: number, blue: number];
/** The part of the picture that is looked at. */
export interface Area {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
export interface FoundPoint {
  readonly at: Place;
  readonly spread?: number;
  /** The sides of the bar whose end it is. */
  readonly sides?: readonly [left: number, right: number];
  /** The height of the other end of a piece of a stacked bar. */
  readonly foot?: number;
  /** The two edges of a band. */
  readonly low?: number;
  readonly high?: number;
}
export interface Found {
  readonly points: readonly FoundPoint[];
  /** Places where more than one mark lies on another, or where the line is not seen. */
  readonly unsure: readonly Place[];
}

const linear = Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
/** A colour where equal distances look equal (Oklab). */
export function seen(red: number, green: number, blue: number): readonly [number, number, number] {
  const [r, g, b] = [linear[red] ?? 0, linear[green] ?? 0, linear[blue] ?? 0];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** White, the paper of a chart, as it is seen. */
const PAPER = [1, 0, 0];

/** Colours nearer than this are the same one. The edge of a mark, mixed with the paper, stays out. */
export const SAME_COLOUR = 0.11;

/** Whether a colour is the same as this one, to the eye. */
export function likeColour(colour: Colour, near = SAME_COLOUR): (other: Colour) => boolean {
  const [l, a, b] = seen(...colour);
  return (other) => {
    const [m, c, d] = seen(...other);
    return Math.hypot(m - l, c - a, d - b) <= near;
  };
}

interface Mask {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
  readonly on: Uint8Array;
}

function maskOf(pixels: Pixels, area: Area, colour: Colour, near = SAME_COLOUR): Mask {
  const left = Math.max(0, Math.round(area.left));
  const top = Math.max(0, Math.round(area.top));
  const width = Math.max(0, Math.min(pixels.width, Math.round(area.right)) - left);
  const height = Math.max(0, Math.min(pixels.height, Math.round(area.bottom)) - top);
  const [l, a, b] = seen(...colour);
  const on = new Uint8Array(width * height);
  const known = new Map<number, number>();
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = ((y + top) * pixels.width + x + left) * 4;
      const [red, green, blue] = [
        pixels.data[i] ?? 0,
        pixels.data[i + 1] ?? 0,
        pixels.data[i + 2] ?? 0,
      ];
      const key = (red << 16) | (green << 8) | blue;
      let same = known.get(key);
      if (same === undefined) {
        const other = seen(red, green, blue);
        same = Math.hypot(other[0] - l, other[1] - a, other[2] - b) <= near ? 1 : 0;
        known.set(key, same);
      }
      on[y * width + x] = same;
    }
  return { width, height, left, top, on };
}

interface Blob {
  readonly cells: readonly number[];
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly edge: boolean;
}
/** The pieces that hang together, of cells with `value`; by their corners too when `corners`. */
function blobs(
  { width, height, on }: Pick<Mask, "width" | "height" | "on">,
  value: 0 | 1,
  corners: boolean,
): Blob[] {
  const visited = new Uint8Array(on.length);
  const found: Blob[] = [];
  for (let start = 0; start < on.length; start++) {
    if (visited[start] || on[start] !== value) continue;
    const cells = [start];
    visited[start] = 1;
    let [left, right, top, bottom] = [width, 0, height, 0];
    for (let i = 0; i < cells.length; i++) {
      const cellAt = cells[i] ?? 0;
      const x = cellAt % width;
      const y = (cellAt - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || (!corners && dx !== 0 && dy !== 0)) continue;
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (visited[next] || on[next] !== value) continue;
          visited[next] = 1;
          cells.push(next);
        }
    }
    const edge = left === 0 || top === 0 || right === width - 1 || bottom === height - 1;
    found.push({ cells, left, right, top, bottom, edge });
  }
  return found;
}

/** How far each cell is from the nearest one that is off, in cells (3-4 chamfer). Outside the area counts as off. */
function depth({ width, height, on }: Mask): Float32Array {
  const far = new Float32Array(on.length);
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : (far[y * width + x] ?? 0);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (on[y * width + x])
        far[y * width + x] = Math.min(
          at(x - 1, y) + 3,
          at(x, y - 1) + 3,
          at(x - 1, y - 1) + 4,
          at(x + 1, y - 1) + 4,
        );
  for (let y = height - 1; y >= 0; y--)
    for (let x = width - 1; x >= 0; x--)
      if (on[y * width + x])
        far[y * width + x] = Math.min(
          at(x, y),
          at(x + 1, y) + 3,
          at(x, y + 1) + 3,
          at(x + 1, y + 1) + 4,
          at(x - 1, y + 1) + 4,
        );
  return far.map((value) => value / 3);
}

const median = (values: readonly number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Marks bigger than this part of the area's smaller side are not marks. */
const BIGGEST_MARK = 0.12;

/**
 * The centres of the marks of one colour. A line of the same colour through them is left out, because the marks are thicker than
 * it; a hollow mark is filled first.
 */
export function findMarks(pixels: Pixels, area: Area, colour: Colour): Found {
  const mask = maskOf(pixels, area, colour);
  const { width, height, on } = mask;
  const biggest = Math.max(8, BIGGEST_MARK * Math.min(width, height));
  for (const hole of blobs(mask, 0, false))
    if (!hole.edge && hole.right - hole.left < biggest && hole.bottom - hole.top < biggest)
      for (const at of hole.cells) on[at] = 1;
  const far = depth(mask);
  const pieces = blobs(mask, 1, true).filter((piece) => piece.cells.length >= 4);
  if (pieces.length === 0) return { points: [], unsure: [] };
  // The thickness of a mark: the middle one of the pieces, each by its thickest place. A line's piece has marks on it.
  const thickest = pieces.map((piece) => Math.max(...piece.cells.map((at) => far[at] ?? 0)));
  const mark = median(thickest.filter((value) => value >= Math.max(...thickest) * 0.5));
  if (mark < 1.4) return { points: [], unsure: [] };
  // What is left when everything thinner than most of a mark is taken away, grown again to its size.
  const core = new Uint8Array(on.length);
  far.forEach((value, at) => {
    if (value >= mark * 0.62) core[at] = 1;
  });
  const reach = mark * 0.62;
  const found: { at: Place; size: number; long: number }[] = [];
  for (const seed of blobs({ width, height, on: core }, 1, true)) {
    let [sumX, sumY, size] = [0, 0, 0];
    let [left, right, top, bottom] = [width, 0, height, 0];
    const taken = new Set<number>();
    const step = Math.ceil(reach);
    for (const at of seed.cells) {
      const x = at % width;
      const y = (at - x) / width;
      for (let dy = -step; dy <= step; dy++)
        for (let dx = -step; dx <= step; dx++) {
          const [nx, ny] = [x + dx, y + dy];
          if (dx * dx + dy * dy > reach * reach || nx < 0 || ny < 0 || nx >= width || ny >= height)
            continue;
          const next = ny * width + nx;
          if (!on[next] || taken.has(next)) continue;
          taken.add(next);
          sumX += nx;
          sumY += ny;
          size++;
          left = Math.min(left, nx);
          right = Math.max(right, nx);
          top = Math.min(top, ny);
          bottom = Math.max(bottom, ny);
        }
    }
    found.push({
      at: [mask.left + sumX / size + 0.5, mask.top + sumY / size + 0.5],
      size,
      long: Math.max(right - left, bottom - top) + 1,
    });
  }
  const usual = median(found.map((one) => one.size));
  const length = median(found.map((one) => one.long));
  const marks = found.filter((one) => one.size > usual * 0.4 && one.long < biggest * 2);
  return {
    points: marks
      .filter((one) => one.size <= usual * 1.5 || one.long <= length * 1.25)
      .sort((a, b) => a.at[0] - b.at[0])
      .map(({ at }) => ({ at })),
    unsure: marks
      .filter((one) => one.size > usual * 1.5 && one.long > length * 1.25)
      .map(({ at }) => at),
  };
}

/** A line that is not seen for more than this part of the width is said to have a gap; less is a dash. */
const GAP = 0.04;

/**
 * Follows the line of one colour from left to right, and gives a point every `every` pixels where it is seen. In a column where
 * it is steep, the point is the middle of what it covers and its spread says how much that is.
 */
export function findLine(pixels: Pixels, area: Area, colour: Colour, every = 8): Found {
  const mask = maskOf(pixels, area, colour);
  const { width, height, on } = mask;
  const runs: { top: number; bottom: number }[][] = [];
  for (let x = 0; x < width; x++) {
    const column: { top: number; bottom: number }[] = [];
    for (let y = 0; y < height; y++) {
      if (!on[y * width + x]) continue;
      const last = column.at(-1);
      if (last && y - last.bottom <= 1) last.bottom = y;
      else column.push({ top: y, bottom: y });
    }
    runs.push(column);
  }
  const heights = runs.flatMap((column) => column.map((run) => run.bottom - run.top + 1));
  if (heights.length === 0) return { points: [], unsure: [] };
  const thick = median(heights);
  // Where to start: the first column that has only one run, so that a crossing does not decide.
  const traced = new Map<number, { middle: number; spread: number }>();
  const follow = (from: number, step: 1 | -1) => {
    let last: { x: number; middle: number; slope: number } | undefined;
    for (let x = from; x >= 0 && x < width; x += step) {
      const column = runs[x] ?? [];
      if (column.length === 0) continue;
      const middle = (run: { top: number; bottom: number }) => (run.top + run.bottom) / 2;
      const steps: number = last ? Math.abs(x - last.x) : 0;
      const expected: number | undefined =
        last && last.middle + last.slope * Math.min(steps, thick * 3);
      const run =
        expected === undefined
          ? column[0]
          : column.reduce((best, one) =>
              Math.abs(middle(one) - expected) < Math.abs(middle(best) - expected) ? one : best,
            );
      if (!run) continue;
      // A jump the line cannot have made in these columns is another line of the same colour.
      if (
        expected !== undefined &&
        steps < width * GAP &&
        Math.max(run.top - expected, expected - run.bottom) >
          Math.max(4, thick * 2) * Math.max(1, steps)
      )
        continue;
      const here = middle(run);
      traced.set(x, { middle: here, spread: Math.max(0, (run.bottom - run.top + 1 - thick) / 2) });
      const slope: number = last ? (here - last.middle) / Math.max(1, steps) : 0;
      last = { x, middle: here, slope: last ? last.slope * 0.7 + slope * 0.3 : 0 };
    }
  };
  const single = runs.findIndex((column) => column.length === 1);
  const start = single < 0 ? runs.findIndex((column) => column.length > 0) : single;
  follow(start, 1);
  follow(start, -1);
  const columns = [...traced.keys()].sort((a, b) => a - b);
  const [first = 0, final = 0] = [columns[0], columns.at(-1)];
  const points: FoundPoint[] = [];
  const add = (x: number) => {
    const here = traced.get(x);
    if (!here) return;
    points.push({
      at: [mask.left + x + 0.5, mask.top + here.middle + 0.5],
      ...(here.spread > 0.5 ? { spread: here.spread } : {}),
    });
  };
  for (let x = first; x < final; x += Math.max(1, Math.round(every))) add(x);
  add(final);
  const unsure: Place[] = [];
  columns.forEach((x, i) => {
    const before = columns[i - 1];
    if (before === undefined || x - before <= width * GAP) return;
    const height = ((traced.get(before)?.middle ?? 0) + (traced.get(x)?.middle ?? 0)) / 2;
    unsure.push([mask.left + (before + x) / 2, mask.top + height]);
  });
  return { points, unsure };
}

/** A band is one flat colour, so what is only near it (a line of the grid over the paper) is not of it. */
const BAND_COLOUR = 0.05;

/**
 * The band of one colour around a line, from left to right: its two edges, with a point between them, on the line that goes inside it
 * when there is one. Where another colour begins at an edge the band can go on under it, and the place is said.
 */
export function findBand(pixels: Pixels, area: Area, colour: Colour, every = 8): Found {
  const { width, height, left, top, on } = maskOf(pixels, area, colour, BAND_COLOUR);
  const own = seen(...colour);
  const away = (x: number, y: number, from: readonly number[]) => {
    const i = ((y + top) * pixels.width + x + left) * 4;
    const [red = 255, green = 255, blue = 255] = pixels.data.subarray(i, i + 3);
    return Math.hypot(...seen(red, green, blue).map((part, k) => part - (from[k] ?? 0)));
  };
  const isPaper = (x: number, y: number) => away(x, y, PAPER) <= BAND_COLOUR;
  /** Something else is drawn there: not the paper, the band, or the soft edge from one to the other. */
  const isOther = (x: number, y: number) =>
    y >= 0 && y < height && away(x, y, own) > SAME_COLOUR && away(x, y, PAPER) > SAME_COLOUR;
  /** The part of a column that is the band: the longest that the paper does not cut. */
  const bandAt = (x: number) => {
    let best = { from: 0, to: 0, count: 0 };
    let run = best;
    for (let y = 0; y < height; y++) {
      if (on[y * width + x])
        run = run.count ? { ...run, to: y, count: run.count + 1 } : { from: y, to: y, count: 1 };
      else if (run.count === 0 || isPaper(x, y)) run = { from: 0, to: 0, count: 0 };
      if (run.count > best.count) best = run;
    }
    return best.count < 3 ? undefined : best;
  };
  const columns = Array.from({ length: width }, (_, x) => ({ x, band: bandAt(x) })).flatMap(
    ({ x, band }) => (band ? [{ x, ...band }] : []),
  );
  const points: FoundPoint[] = [];
  const unsure: Place[] = [];
  const step = Math.max(1, Math.round(every));
  let next = columns[1]?.x ?? 0;
  const end = columns.at(-2)?.x;
  for (const { x, from, to } of columns) {
    if (x < next && x !== end) continue;
    if (end === undefined || x > end) break;
    next = x + step;
    // The line inside it is the thickest thing there: one of the grid is thinner.
    let line = { from: 0, long: 0 };
    let long = 0;
    for (let y = from; y <= to; y++) {
      long = isOther(x, y) ? long + 1 : 0;
      if (long > line.long) line = { from: y - long + 1, long };
    }
    const [high, low] = [top + from, top + to + 1];
    const place: Place = [
      left + x + 0.5,
      line.long === 0 ? (high + low) / 2 : top + line.from + line.long / 2,
    ];
    points.push({ at: place, high, low });
    if ([from - 3, to + 3].some((y) => isOther(x, y))) unsure.push(place);
  }
  // Where it is not seen for long there is a gap, as in a line.
  columns.forEach(({ x, from, to }, i) => {
    const before = columns[i - 1]?.x;
    if (before !== undefined && x - before > width * GAP)
      unsure.push([left + (before + x) / 2, top + (from + to) / 2]);
  });
  return { points, unsure };
}

type Bar = Area;

/** The upright bars of one colour. Bars that touch are told apart by their height. */
function barsIn(pixels: Pixels, area: Area, colour: Colour): Bar[] {
  const mask = maskOf(pixels, area, colour);
  const { width, height, on } = mask;
  const least = Math.max(3, width * 0.006);
  const bars: Bar[] = [];
  for (const piece of blobs(mask, 1, false)) {
    if (piece.right - piece.left + 1 < least) continue;
    const tops: number[] = [];
    const feet: number[] = [];
    for (let x = piece.left; x <= piece.right; x++) {
      let top = height;
      let foot = 0;
      let count = 0;
      for (let y = piece.top; y <= piece.bottom; y++)
        if (on[y * width + x]) {
          top = Math.min(top, y);
          foot = y + 1;
          count++;
        }
      // Most of the column is of the colour: a bar, and not a line that passes.
      tops.push(count > (piece.bottom - top) * 0.5 ? top : height);
      feet.push(foot);
    }
    const flat: { from: number; to: number; top: number }[] = [];
    let from = 0;
    for (let i = 1; i <= tops.length; i++) {
      const here = tops[i];
      const before = tops[i - 1] ?? 0;
      if (here !== undefined && Math.abs(here - before) <= 1) continue;
      const top = median(tops.slice(from, i));
      if (top < height && i - from >= 2) {
        const thin = flat.at(-1);
        const half = flat.at(-2);
        // An error bar drawn over the bar cuts its top in two: the halves are at one height, with something thin and lower between.
        if (
          thin &&
          half &&
          Math.abs(half.top - top) <= 1.5 &&
          thin.top > top &&
          from - half.to <= Math.max(4, (i - half.from) * 0.25)
        ) {
          flat.pop();
          half.to = i;
        } else flat.push({ from, to: i, top });
      }
      from = i;
    }
    for (const bar of flat)
      if (bar.to - bar.from >= least)
        bars.push({
          left: mask.left + piece.left + bar.from,
          right: mask.left + piece.left + bar.to,
          top: mask.top + bar.top,
          bottom: mask.top + median(feet.slice(bar.from, bar.to)),
        });
  }
  return bars.sort((a, b) => a.left + a.right - b.left - b.right);
}
const asPoint = ({ left, right, top }: Bar): FoundPoint => ({
  at: [(left + right) / 2, top],
  sides: [left, right],
});

/** The tops of the upright bars of one colour, in the middle of each. */
export const findBars = (pixels: Pixels, area: Area, colour: Colour): Found => ({
  points: barsIn(pixels, area, colour).map(asPoint),
  unsure: [],
});

/** An outline or the line of an axis is not thicker than this, in pixels. */
const OUTLINE = 5;
/** Darker than this, of 255 in each part, is the ink of an outline. */
const INK = 110;

/**
 * The pieces of one colour of stacked bars, with both ends of each. Where an outline or the line of the axis is drawn over an end,
 * the end is in the middle of it: the piece on the other side ends at the same place, and nothing is lost between them.
 */
export function findPieces(pixels: Pixels, area: Area, colour: Colour): Found {
  const like = likeColour(colour);
  const at = (x: number, y: number): Colour => {
    const i = (y * pixels.width + x) * 4;
    return [pixels.data[i] ?? 255, pixels.data[i + 1] ?? 255, pixels.data[i + 2] ?? 255];
  };
  /** From an end outwards: over what is left of the piece and past the outline, if there is one. */
  const edge = (x: number, from: number, step: 1 | -1): number => {
    const inside = (row: number) => row >= 0 && row < pixels.height;
    let row = step === 1 ? from : from - 1;
    // The area that is looked in ends a little before the axis, and the piece does not.
    for (let i = 0; i < OUTLINE && inside(row) && like(at(x, row)); i++) row += step;
    const last = row;
    const dark = (y: number) => inside(y) && Math.max(...at(x, y)) < INK;
    // Between the piece and its outline there can be one row that is a mixture of both.
    if (!dark(row) && dark(row + step)) row += step;
    const first = row;
    while (dark(row) && Math.abs(row - first) <= OUTLINE) row += step;
    const thick = Math.abs(row - first);
    const end = thick === 0 || thick > OUTLINE ? last : first + (step * thick) / 2;
    return step === 1 ? end : end + 1;
  };
  const ends = ({ left, right }: Bar, from: number, step: 1 | -1) =>
    median(
      [0.2, 0.35, 0.65, 0.8].map((part) =>
        edge(Math.floor(left + (right - left) * part), from, step),
      ),
    );
  return {
    points: barsIn(pixels, area, colour).map((bar) => ({
      ...asPoint({ ...bar, top: ends(bar, Math.round(bar.top), -1) }),
      foot: ends(bar, Math.round(bar.bottom), 1),
    })),
    unsure: [],
  };
}

/** How far from a whole number of intervals a bar can be wide and still be that many side by side. */
const WHOLE = 0.12;
/** Two bars are side by side when what is between them, their outline, is less than this part of one. */
const BESIDE = 0.25;

const wholeTimes = (width: number, one: number): number | undefined => {
  const times = Math.round(width / one);
  return times >= 1 && Math.abs(width / one - times) <= WHOLE * times ? times : undefined;
};
/** The width of one interval: of the narrowest that nearly all the bars are a whole number of times, what the bars say of it. */
function intervalWidth(widths: readonly number[]): number {
  const times = (one: number) => widths.map((width) => wholeTimes(width, one));
  const narrowest = widths
    .toSorted((a, b) => a - b)
    .find((one) => times(one).filter((n) => n !== undefined).length >= widths.length * 0.8);
  if (narrowest === undefined) return median(widths);
  return median(
    times(narrowest).flatMap((n, i) => (n === undefined ? [] : [(widths[i] ?? 0) / n])),
  );
}

/**
 * The bars of a histogram. They have one width, so one as wide as several is several of one height side by side: it is cut, and
 * its place is said to be looked at. Between two bars that touch there is one side, in the middle of their outline. The first and the
 * last often stand on the frame, where the area that is looked in ends before them: they are as wide as the others.
 */
export function findIntervals(pixels: Pixels, area: Area, colour: Colour): Found {
  const bars = barsIn(pixels, area, colour).map((bar) => ({ ...bar }));
  const wide = intervalWidth(bars.map(({ left, right }) => right - left));
  const unsure: Place[] = [];
  const cut = bars.flatMap((bar) => {
    const times = wholeTimes(bar.right - bar.left, wide);
    if (times === undefined) return [bar];
    if (bar.left <= area.left + 1) bar.left = Math.min(bar.left, bar.right - times * wide);
    if (bar.right >= area.right - 1) bar.right = Math.max(bar.right, bar.left + times * wide);
    if (times === 1) return [bar];
    const width = bar.right - bar.left;
    unsure.push([(bar.left + bar.right) / 2, bar.top]);
    return Array.from({ length: times }, (_, i) => ({
      ...bar,
      left: bar.left + (width * i) / times,
      right: bar.left + (width * (i + 1)) / times,
    }));
  });
  cut.forEach((bar, i) => {
    const next = cut[i + 1];
    if (next === undefined || Math.abs(next.left - bar.right) > wide * BESIDE) return;
    bar.right = next.left = (bar.right + next.left) / 2;
  });
  return {
    points: cut.map(asPoint),
    unsure,
  };
}

/** The ends of the error bar that goes through a point, drawn in `colour`; undefined when there is none. */
export function findErrorBar(
  pixels: Pixels,
  area: Area,
  colour: Colour,
  [px, py]: Place,
  /** The half of the mark, which is not an error bar. */
  half: number,
): { readonly high: number; readonly low: number } | undefined {
  const mask = maskOf(pixels, area, colour, SAME_COLOUR * 1.6);
  const x = Math.floor(px) - mask.left;
  const y = Math.floor(py) - mask.top;
  const near = (row: number) =>
    [x - 1, x, x + 1].some((c) => c >= 0 && c < mask.width && mask.on[row * mask.width + c]);
  const end = (step: 1 | -1) => {
    let [last, gap] = [y, 0];
    for (let row = y; row >= 0 && row < mask.height && gap <= Math.max(2, half); row += step) {
      if (near(row)) {
        last = row;
        gap = 0;
      } else gap++;
    }
    return last;
  };
  const [high, low] = [end(-1), end(1)];
  if (y - high <= half + 1 && low - y <= half + 1) return undefined;
  return { high: mask.top + high + 0.5, low: mask.top + low + 0.5 };
}

/** The colours that are not of the paper nor of the ink, most used first: what a series may be drawn in. */
export function mainColours(pixels: Pixels, area: Area, most = 6): Colour[] {
  const [left, top] = [Math.max(0, Math.round(area.left)), Math.max(0, Math.round(area.top))];
  const [right, bottom] = [
    Math.min(pixels.width, area.right),
    Math.min(pixels.height, area.bottom),
  ];
  const keyAt = (x: number, y: number) => {
    const i = (y * pixels.width + x) * 4;
    return (
      ((pixels.data[i] ?? 0) << 16) | ((pixels.data[i + 1] ?? 0) << 8) | (pixels.data[i + 2] ?? 0)
    );
  };
  const counts = new Map<number, { all: number; solid: number }>();
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const key = keyAt(x, y);
      const count = counts.get(key) ?? { all: 0, solid: 0 };
      count.all++;
      if (x > left && y > top && keyAt(x - 1, y) === key && keyAt(x, y - 1) === key) count.solid++;
      counts.set(key, count);
    }
  const paper = 0xffffff;
  const chosen: { colour: Colour; look: readonly [number, number, number] }[] = [];
  const same = (a: readonly number[], b: readonly number[]) =>
    Math.hypot(...a.map((value, i) => value - (b[i] ?? 0))) < SAME_COLOUR;
  for (const [key, count] of [...counts].sort((a, b) => b[1].all - a[1].all)) {
    if (count.all < 6 || key === paper) continue;
    const colour: Colour = [key >> 16, (key >> 8) & 255, key & 255];
    const look = seen(...colour);
    if (Math.hypot(look[1], look[2]) < 0.04 || chosen.some((one) => same(one.look, look))) continue;
    // The soft edge of a mark is its colour mixed with the paper. A light series is not: it has whole places of one colour.
    const edge = chosen.some((one) => {
      const [r, g, b] = one.colour;
      const part = (765 - colour[0] - colour[1] - colour[2]) / Math.max(1, 765 - r - g - b);
      const mixed = [r, g, b].map((c, i) => 255 - (255 - c) * part - (colour[i] ?? 0));
      return part < 1 && Math.hypot(...mixed) < 12;
    });
    if (edge && count.solid < 12) continue;
    chosen.push({ colour, look });
    if (chosen.length === most) break;
  }
  return chosen.map((one) => one.colour);
}
