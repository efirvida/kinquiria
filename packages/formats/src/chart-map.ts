/**
 * Maps of colour (ADR-0082 decision 4): the value of a place is the one its colour has on the scale that is printed beside the map.
 * A colour that is not on the scale has no value, and one that two parts of the scale share says so in its uncertainty. Pure.
 */
import { seen } from "./chart-colours.js";
import type { ChartAxis, ColourAt, Place, ReadAxis } from "./chart-data.js";
import type { Area, Colour, Pixels } from "./chart-find.js";

/** A colour farther than this from every one of the scale is not on it: the paper, a letter, a cell without data. */
const OFF_SCALE = 0.05;
/** Two colours nearer than this are one: the rounding of a picture, and what a compressed one adds. */
const ONE = 0.015;
const EQUAL = 0.001;
/** Between two neighbours of the scale a jump of this size, to a colour that is none, is its end. */
const JUMP = 0.08;
const GREY = 0.04;

type Look = readonly [number, number, number];
const far = (a: Look, b: Look) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const middleOf = (values: number[]): number =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const pixel = ({ width, data }: Pixels, x: number, y: number): Colour => {
  const i = (y * width + x) * 4;
  return [data[i] ?? 255, data[i + 1] ?? 255, data[i + 2] ?? 255];
};
/** The colour of most of a part of the picture: a number printed on it does not change it. */
function colourOf(pixels: Pixels, { left, top, right, bottom }: Area): Colour {
  const all: [number[], number[], number[]] = [[], [], []];
  for (let y = Math.max(0, Math.floor(top)); y < Math.min(pixels.height, bottom); y++)
    for (let x = Math.max(0, Math.floor(left)); x < Math.min(pixels.width, right); x++)
      pixel(pixels, x, y).forEach((part, k) => {
        all[k]?.push(part);
      });
  return [middleOf(all[0]), middleOf(all[1]), middleOf(all[2])];
}
/** The colour at a place, from the pixels around it. */
export const colourAt = (pixels: Pixels, [x, y]: Place): Colour => {
  const [a, b] = [Math.floor(x), Math.floor(y)];
  return colourOf(pixels, { left: a - 1, top: b - 1, right: a + 2, bottom: b + 2 });
};

/** Which way the scale goes, from where its values are: 0 across, 1 down. */
export function scaleWay({ known }: ChartAxis): 0 | 1 {
  const at = known.flatMap((one) => (one.at ? [one.at] : []));
  const wide = (way: 0 | 1) =>
    Math.max(...at.map((one) => one[way])) - Math.min(...at.map((one) => one[way]));
  return at.length > 1 && wide(0) > wide(1) ? 0 : 1;
}

/** The colours of the bar of the scale, from one of its ends to the other: also beyond the values that are known. */
export function scaleColours(pixels: Pixels, scale: ChartAxis): ColourAt[] {
  const way = scaleWay(scale);
  const at = scale.known.flatMap((one) => (one.at ? [one.at] : []));
  if (at.length < 2) return [];
  const beside = at.reduce((sum, one) => sum + one[way === 0 ? 1 : 0], 0) / at.length;
  const alongs = at.map((one) => Math.floor(one[way]));
  const place = (along: number): Place =>
    way === 0 ? [along + 0.5, beside] : [beside, along + 0.5];
  const whole = way === 0 ? pixels.width : pixels.height;
  const one = (along: number) => colourAt(pixels, place(along));
  const paper = (colour: Colour) => colour.every((part) => part >= 250);
  const [first, last] = [Math.min(...alongs), Math.max(...alongs)];
  // A value can be marked on the outline of the bar: its colours begin a little inside.
  const inside = Math.min(4, Math.floor((last - first) / 10));
  const colours = new Map<number, Colour>();
  for (let along = first + inside; along <= last - inside; along++) colours.set(along, one(along));
  for (const [start, step] of [
    [first + inside, -1],
    [last - inside, 1],
  ] as const) {
    let before = seen(...one(start));
    const added: number[] = [];
    for (let along = start + step; along >= 0 && along < whole; along += step) {
      const colour = one(along);
      const look = seen(...colour);
      if (far(look, before) > JUMP && Math.hypot(look[1], look[2]) < GREY) break;
      colours.set(along, colour);
      added.push(along);
      before = look;
    }
    // A scale that ends in white goes on into the paper without a jump.
    while (added.length > 1 && paper(colours.get(added.at(-2) ?? -1) ?? [0, 0, 0]))
      colours.delete(added.pop() ?? -1);
  }
  return [...colours]
    .sort(([a], [b]) => a - b)
    .map(([along, colour]) => [...place(along), ...colour] as const);
}

export interface ReadScale {
  /** The value a colour has on the scale, and what is not known of it; nothing when it is not on it. */
  value(colour: Colour): { readonly value: number; readonly uncertainty: number } | undefined;
}

/** Reads the scale from its colours. Nothing when they do not change: its values are not on the bar. */
export function readScale(
  axis: ReadAxis,
  way: 0 | 1,
  colours: readonly ColourAt[],
): ReadScale | undefined {
  const looks = colours.map(([x, y, ...colour]) => ({
    along: way === 0 ? x : y,
    look: seen(...colour),
  }));
  const [first] = looks;
  if (first === undefined || !looks.some(({ look }) => far(look, first.look) > JUMP))
    return undefined;
  return {
    value: (colour) => {
      const own = seen(...colour);
      // Between two colours of the scale there are others: the nearest place on the way from one to the next.
      const near = looks.map(({ along, look }, i) => {
        const next = looks[i + 1];
        if (next === undefined) return { along, off: far(own, look) };
        const way = next.look.map((part, k) => part - (look[k] ?? 0));
        const long = way.reduce((sum, part) => sum + part * part, 0);
        const part =
          long === 0
            ? 0
            : Math.max(
                0,
                Math.min(
                  1,
                  way.reduce((sum, one, k) => sum + one * ((own[k] ?? 0) - (look[k] ?? 0)), 0) /
                    long,
                ),
              );
        const there = look.map((one, k) => one + part * (way[k] ?? 0)) as unknown as Look;
        return { along: along + part * (next.along - along), off: far(own, there) };
      });
      const best = near.reduce((a, b, i) => (b.off < (near[a]?.off ?? 9) ? i : a), 0);
      const least = near[best]?.off ?? 9;
      if (least > OFF_SCALE) return undefined;
      const same = near.map(({ off }) => off <= least + ONE);
      // In a band of one colour, its middle.
      let [from, to] = [best, best];
      while ((near[from - 1]?.off ?? 9) <= least + EQUAL) from--;
      while ((near[to + 1]?.off ?? 9) <= least + EQUAL) to++;
      const along = ((near[from]?.along ?? 0) + (near[to]?.along ?? 0)) / 2;
      // Any other part of the scale with the same colour could be the one that is meant.
      const reach = Math.max(
        ...near.flatMap((one, i) => (same[i] ? [Math.abs(one.along - along)] : [])),
      );
      const value = axis.value(along);
      const uncertainty = axis.uncertainty(
        along,
        Math.hypot(reach + 0.5, axis.residual, axis.placing),
      );
      return typeof value === "number" && uncertainty !== undefined
        ? { value, uncertainty }
        : undefined;
    },
  };
}

/* ---------- The map ---------- */

export interface MapGrid {
  readonly area: Area;
  /** How many cells it has; nothing when none are seen, as in a map that changes little by little. */
  readonly columns?: number;
  readonly rows?: number;
}
/** Between two parts of the map that are nearer than this, in pixels, there is only the line that parts its cells. */
const GAP = 8;
const MOST_CELLS = 80;
const FRAME = 6;
/** A side of the cells changes the colour along this part of the map at least; a number on a cell changes less. */
const SIDE = 0.35;

/** Where the map is: the largest part of the picture that has the colours of the scale, without its bar. */
export function findMap(pixels: Pixels, colours: readonly ColourAt[]): MapGrid | undefined {
  const looks = colours
    .filter((_, i) => i % Math.ceil(colours.length / 64) === 0)
    .map(([, , ...colour]) => seen(...colour));
  // On a scale of greys, what is not the paper is the map.
  const grey = looks.every((look) => Math.hypot(look[1], look[2]) < GREY);
  const known = new Map<number, boolean>();
  const on = (x: number, y: number): boolean => {
    const colour = pixel(pixels, x, y);
    const key = (colour[0] << 16) | (colour[1] << 8) | colour[2];
    let is = known.get(key);
    if (is === undefined) {
      const own = seen(...colour);
      // The paper and the ink can be on the scale too: what tells a map is what has a colour.
      is =
        (grey ? colour.some((part) => part < 250) : Math.hypot(own[1], own[2]) > GREY / 2) &&
        looks.some((look) => far(own, look) < OFF_SCALE);
      known.set(key, is);
    }
    return is;
  };
  const { width, height } = pixels;
  const count = (long: number, each: (i: number) => number) =>
    Array.from({ length: long }, (_, i) => each(i));
  const sum = (from: number, to: number, is: (i: number) => boolean) => {
    let all = 0;
    for (let i = from; i < to; i++) if (is(i)) all++;
    return all;
  };
  /** The runs of what has enough of the colours, over the small gaps. */
  const runs = (counts: readonly number[]) => {
    const least = Math.max(4, Math.max(...counts) * 0.2);
    const found: { from: number; to: number; all: number }[] = [];
    counts.forEach((one, i) => {
      if (one < least) return;
      const last = found.at(-1);
      if (last && i - last.to <= GAP) {
        last.to = i + 1;
        last.all += one;
      } else found.push({ from: i, to: i + 1, all: one });
    });
    return found;
  };
  const [middle] = [colours[Math.floor(colours.length / 2)]];
  if (middle === undefined) return undefined;
  const [bx, by] = middle;
  const best = (all: ReturnType<typeof runs>) =>
    all.reduce<(typeof all)[number] | undefined>(
      (a, b) => (a && a.all >= b.all ? a : b),
      undefined,
    );
  const upright = scaleWay({
    label: "",
    scale: "linear",
    known: [colours[0], colours.at(-1)].flatMap((one) =>
      one ? [{ at: [one[0], one[1]] as const, value: "" }] : [],
    ),
  });
  const holds = (at: number) => (run: { from: number; to: number }) =>
    at < run.from || at >= run.to;
  const columnsOf = (top: number, bottom: number) =>
    runs(count(width, (x) => sum(top, bottom, (y) => on(x, y))));
  const rowsOf = (left: number, right: number) =>
    runs(count(height, (y) => sum(left, right, (x) => on(x, y))));
  // The bar is beside the map, or over or under it: the way it goes says which.
  const across = best(
    upright === 1 ? columnsOf(0, height).filter(holds(bx)) : columnsOf(0, height),
  );
  if (across === undefined) return undefined;
  const down = best(
    upright === 0
      ? rowsOf(across.from, across.to).filter(holds(by))
      : rowsOf(across.from, across.to),
  );
  if (down === undefined) return undefined;
  const again = best(columnsOf(down.from, down.to).filter(upright === 1 ? holds(bx) : () => true));
  const area = {
    left: again?.from ?? across.from,
    right: again?.to ?? across.to,
    top: down.from,
    bottom: down.to,
  };
  return { area, ...cellsOf(pixels, area) };
}

/** How many cells the map has each way: where its colours change at once, along whole lines and at equal steps. */
export function cellsOf(
  pixels: Pixels,
  { left, top, right, bottom }: Area,
): Pick<MapGrid, "columns" | "rows"> {
  const steps = (long: number, wide: number, at: (i: number, k: number) => Colour) => {
    const changes = Array.from({ length: Math.max(0, long - 2) }, (_, i) =>
      Array.from({ length: Math.ceil(wide / 2) }, (_, k) =>
        far(seen(...at(i, 2 * k)), seen(...at(i + 2, 2 * k))),
      ),
    );
    // What changes everywhere is the noise of the picture, and not a side of a cell.
    const noise = middleOf(changes.flatMap((line) => line.filter((_, k) => k % 4 === 0)));
    const least = Math.max(0.02, noise * 4);
    const score = changes.map((line) => line.filter((one) => one > least).length / line.length);
    // Near its ends there can be the frame of the chart.
    const sides = score.map((one, i) => (i > FRAME && i < long - FRAME && one > SIDE ? one : 0));
    const all = sides.reduce((sum, one) => sum + one, 0);
    if (all === 0) return undefined;
    for (let n = 2; n <= Math.min(MOST_CELLS, long / 4); n++) {
      const size = long / n;
      const reach = Math.min(3.5, size / 4);
      let near = 0;
      const met = new Set<number>();
      sides.forEach((one, i) => {
        const side = Math.round((i + 1.5) / size);
        if (one === 0 || Math.abs(i + 1.5 - side * size) > reach) return;
        near += one;
        met.add(side);
      });
      // Nearly all the changes are at the sides of so many cells, and most of the sides are seen.
      if (near >= all * 0.8 && met.size >= (n - 1) * 0.6) return n;
    }
    return undefined;
  };
  const [wide, high] = [Math.round(right - left), Math.round(bottom - top)];
  const [x0, y0] = [Math.round(left), Math.round(top)];
  const columns = steps(wide, high, (i, k) => pixel(pixels, x0 + i, y0 + k));
  const rows = steps(high, wide, (i, k) => pixel(pixels, x0 + k, y0 + i));
  return {
    ...(columns === undefined ? {} : { columns }),
    ...(rows === undefined ? {} : { rows }),
  };
}

/** The colour in the middle of each cell of a map, row by row from the top. */
export function mapColours(
  pixels: Pixels,
  { left, top, right, bottom }: Area,
  columns: number,
  rows: number,
): { readonly at: Place; readonly colour: Colour }[] {
  const [wide, high] = [(right - left) / columns, (bottom - top) / rows];
  return Array.from({ length: rows * columns }, (_, i) => {
    const at: Place = [
      left + ((i % columns) + 0.5) * wide,
      top + (Math.floor(i / columns) + 0.5) * high,
    ];
    return {
      at,
      colour: colourOf(pixels, {
        left: at[0] - wide * 0.35,
        right: at[0] + wide * 0.35,
        top: at[1] - high * 0.35,
        bottom: at[1] + high * 0.35,
      }),
    };
  });
}
