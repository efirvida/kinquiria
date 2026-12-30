/**
 * The series of a chart that is a drawing inside the PDF (ADR-0082 decision 5), from its own lines, marks and bars: their places are
 * those the program of the authors wrote, and not those of a pixel. Pure. What cannot be told from a frame, a grid or a letter is
 * left out, and the person finds it by its colour as in any picture.
 */
import type { ChartKind, ChartPoint, Place } from "./chart-data.js";
import type { Area, Colour } from "./chart-find.js";
import { pointBack, turnedArea, turnedPlace } from "./chart-side.js";

/** A path that is drawn, by its corners on the picture. */
export interface DrawnShape {
  readonly points: readonly Place[];
  readonly closed: boolean;
  readonly stroke?: Colour;
  readonly fill?: Colour;
  /** The strokes and gaps of a line that is not solid: in a paper in black and white they tell one series from another. */
  readonly dash?: string;
}
export interface DrawnWord {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly upright?: boolean;
}
export interface DrawnSeries {
  /** What the legend calls it, when it has a sample of it beside a word. */
  readonly name?: string;
  readonly colour: Colour;
  readonly points: readonly ChartPoint[];
}
export interface DrawnChart {
  readonly kind: ChartKind;
  readonly area: Area;
  /** Its bars lie on their side. */
  readonly lying?: true;
  readonly series: readonly DrawnSeries[];
}

/** Two places nearer than this, in pixels, are the same. */
const SAME = 0.6;
/** More series than this is a drawing that was not understood. */
const MOST_SERIES = 12;
/** A line of more corners than this is thinned: each point that is left is still one of its corners. */
const MOST_POINTS = 400;
/** A mark is smaller than this part of the frame; a line is longer than it. */
const SMALL = 0.08;

interface Piece extends DrawnShape {
  readonly box: Area;
  readonly wide: number;
  readonly high: number;
}
const near = (a: number, b: number, by = SAME) => Math.abs(a - b) <= by;
const key = (colour: Colour) => colour.join();
const isWhite = (colour: Colour) => colour.every((part) => part >= 250);
const middle = ({ box }: Piece): Place => [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
/** The colour a shape is seen in. */
const seenIn = ({ fill, stroke }: DrawnShape): Colour | undefined =>
  fill !== undefined && !isWhite(fill) ? fill : stroke !== undefined ? stroke : undefined;

function pieceOf(shape: DrawnShape): Piece {
  const [xs, ys] = [shape.points.map(([x]) => x), shape.points.map(([, y]) => y)];
  const box = {
    left: xs.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY),
    right: xs.reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY),
    top: ys.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY),
    bottom: ys.reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY),
  };
  return { ...shape, box, wide: box.right - box.left, high: box.bottom - box.top };
}

/** Many programs draw a curve as pieces, each from where the one before ended. */
function chained(shapes: readonly DrawnShape[]): DrawnShape[] {
  const whole: (Omit<DrawnShape, "points"> & { readonly points: Place[] })[] = [];
  for (const shape of shapes) {
    const last = whole.at(-1);
    const [end, start] = [last?.points.at(-1), shape.points[0]];
    if (
      last !== undefined &&
      end !== undefined &&
      start !== undefined &&
      !last.closed &&
      !shape.closed &&
      last.fill === undefined &&
      shape.fill === undefined &&
      last.stroke !== undefined &&
      shape.stroke !== undefined &&
      key(last.stroke) === key(shape.stroke) &&
      last.dash === shape.dash &&
      near(end[0], start[0], 0.05) &&
      near(end[1], start[1], 0.05)
    )
      last.points.push(...shape.points.slice(1));
    else whole.push({ ...shape, points: [...shape.points] });
  }
  return whole;
}

/** A box with its sides along the axes. */
const isBox = ({ points, box }: Piece) =>
  points.length >= 4 &&
  points.length <= 5 &&
  points.every(
    ([x, y]) =>
      (near(x, box.left, 0.1) || near(x, box.right, 0.1)) &&
      (near(y, box.top, 0.1) || near(y, box.bottom, 0.1)),
  );

const sizeOf = (one: Area) => (one.right - one.left) * (one.bottom - one.top);

/** Every frame that a flat line and an upright one make where they meet. `part`: how much of the picture its sides take at least. */
function framesOf(
  pieces: readonly Piece[],
  { width, height }: { readonly width: number; readonly height: number },
  part: number,
  paper = false,
): Area[] {
  const flat: Area[] = [];
  const upright: Area[] = [];
  for (const piece of pieces) {
    const { box, wide, high, fill, stroke } = piece;
    // The paper under the figure is not its frame, unless there is no other.
    if (!paper && fill !== undefined && isWhite(fill) && stroke === undefined) continue;
    if (wide > width * 0.985 && high > height * 0.985) continue;
    const boxed = isBox(piece);
    if (wide > width * part && (high <= SAME || boxed)) flat.push(box);
    if (high > height * part && (wide <= SAME || boxed)) upright.push(box);
  }
  const reach = 3;
  return flat.flatMap((across) =>
    upright
      .filter(
        (down) =>
          [across.top, across.bottom].some(
            (y) => near(y, down.bottom, reach) || near(y, down.top, reach),
          ) &&
          [down.left, down.right].some(
            (x) => near(x, across.left, reach) || near(x, across.right, reach),
          ),
      )
      .map((down) => ({
        left: across.left,
        right: across.right,
        top: down.top,
        bottom: down.bottom,
      })),
  );
}

/** The frame of the chart: the largest. */
function frameOf(
  pieces: readonly Piece[],
  size: { readonly width: number; readonly height: number },
): Area | undefined {
  const largest = (areas: readonly Area[]) =>
    areas.reduce<Area | undefined>(
      (best, one) => (best === undefined || sizeOf(one) > sizeOf(best) ? one : best),
      undefined,
    );
  return largest(framesOf(pieces, size, 0.2)) ?? largest(framesOf(pieces, size, 0.2, true));
}

const inside = (area: Area, [x, y]: Place, by = 1) =>
  x >= area.left - by && x <= area.right + by && y >= area.top - by && y <= area.bottom + by;

/** The word that a sample of a legend stands before. */
function wordAfter(piece: Piece, words: readonly DrawnWord[]): string | undefined {
  const [, y] = middle(piece);
  const line = words
    .filter(
      (word) =>
        !word.upright &&
        word.text.trim() !== "" &&
        y > word.top - (word.bottom - word.top) * 0.4 &&
        y < word.bottom + (word.bottom - word.top) * 0.4 &&
        word.left > piece.box.right - 1,
    )
    .sort((a, b) => a.left - b.left);
  const [first] = line;
  if (first === undefined) return undefined;
  const tall = first.bottom - first.top;
  if (first.left - piece.box.right > tall * 4) return undefined;
  const said: string[] = [];
  let end = first.left;
  for (const word of line) {
    if (word.left - end > tall * 1.2) break;
    said.push(word.text.trim());
    end = Math.max(end, word.right);
  }
  return said.join(" ").slice(0, 80);
}

/** Those of one colour that are alike, each compared with the first of its group. */
const alikeOf = (pieces: readonly Piece[], alike: (a: Piece, b: Piece) => boolean): Piece[][] => {
  const groups = new Map<string, Piece[][]>();
  for (const piece of pieces) {
    const colour = seenIn(piece);
    if (colour === undefined) continue;
    const own = groups.get(key(colour)) ?? [];
    groups.set(key(colour), own);
    const group = own.find(([first]) => first !== undefined && alike(first, piece));
    if (group === undefined) own.push([piece]);
    else group.push(piece);
  }
  return [...groups.values()].flat();
};
const drawnAt = (at: Place): ChartPoint => ({ at, made: "drawn" });

/** Marks: small, and each the same as the others of its series. The one before a word is the sample of the legend. */
function marksOf(
  pieces: readonly Piece[],
  frame: Area,
  words: readonly DrawnWord[],
): DrawnSeries[] {
  const most = Math.max(frame.right - frame.left, frame.bottom - frame.top) * SMALL;
  const small = pieces.filter(
    (one) =>
      one.wide <= most && one.high <= most && one.wide > 1 && one.high > 1 && one.points.length > 2,
  );
  // A program that rounds its places draws the same mark a little wider here and there.
  const alike = (a: Piece, b: Piece) =>
    a.points.length === b.points.length && near(a.wide, b.wide, 1) && near(a.high, b.high, 1);
  return alikeOf(small, alike).flatMap((group) => {
    const samples = group.flatMap((one) => {
      const name = wordAfter(one, words);
      return name === undefined ? [] : [{ one, name }];
    });
    // Words beside many marks are names of points, and not a legend.
    const sample = samples.length === 1 ? samples[0] : undefined;
    const marks = group.filter((one) => one !== sample?.one && inside(frame, middle(one)));
    const [first] = marks;
    const colour = first && seenIn(first);
    if (colour === undefined || marks.length < 3) return [];
    const bars = pieces.filter(
      (one) => one.wide <= SAME && one.high > 1 && one.stroke !== undefined,
    );
    const seen = new Set<string>();
    const points = marks.flatMap((mark): ChartPoint[] => {
      const [x, y] = middle(mark);
      // A mark with an edge and a filling can be drawn as two.
      const place = `${Math.round(x * 4)} ${Math.round(y * 4)}`;
      if (seen.has(place)) return [];
      seen.add(place);
      const bar = bars.find(
        ({ box }) =>
          near(box.left, x) &&
          box.top < y + SAME &&
          box.bottom > y - SAME &&
          box.bottom - box.top < (frame.bottom - frame.top) * 0.9,
      );
      const point = drawnAt([x, y]);
      return [bar === undefined ? point : { ...point, low: bar.box.bottom, high: bar.box.top }];
    });
    return points.length < (sample === undefined ? 4 : 3)
      ? []
      : [{ ...(sample === undefined ? {} : { name: sample.name }), colour, points }];
  });
}

/** Curves: each goes over the chart from one side to the other without turning back. */
function linesOf(
  pieces: readonly Piece[],
  frame: Area,
  words: readonly DrawnWord[],
): DrawnSeries[] {
  const wide = frame.right - frame.left;
  const curves = pieces.filter(
    (one) =>
      !one.closed &&
      one.fill === undefined &&
      one.stroke !== undefined &&
      one.points.length >= 3 &&
      one.wide > wide * SMALL &&
      // A line of the grid is as flat, and has two ends only.
      (one.high > SAME || one.points.length >= 5),
  );
  return curves.flatMap((curve): DrawnSeries[] => {
    const steps = curve.points.slice(1).map(([x], i) => x - (curve.points[i]?.[0] ?? x));
    const [on, back] = [
      steps.filter((step) => step > 0.05).length,
      steps.filter((step) => step < -0.05).length,
    ];
    if (Math.min(on, back) > 0 || Math.max(on, back) < 2) return [];
    const ordered = back > 0 ? curve.points.toReversed() : curve.points;
    const seen = ordered.filter((place) => inside(frame, place));
    const every = Math.ceil(seen.length / MOST_POINTS);
    const colour = curve.stroke as Colour;
    const name = pieces
      .filter(
        (one) =>
          one !== curve &&
          one.stroke !== undefined &&
          key(one.stroke) === key(colour) &&
          one.dash === curve.dash &&
          one.high <= SAME &&
          one.wide > 1 &&
          one.wide < wide * 0.25 &&
          // A mark of an axis has the numbers of the axis, or the legend, beside it too.
          !near(one.box.left, frame.left, 2) &&
          !near(one.box.right, frame.right, 2),
      )
      .map((one) => wordAfter(one, words))
      .find((said) => said !== undefined);
    // Three corners without a name are as likely a side of a drawing in three dimensions.
    if (seen.length < (name === undefined ? 4 : 3)) return [];
    return [
      {
        ...(name === undefined ? {} : { name }),
        colour,
        points: seen.filter((_, i) => i % every === 0 || i === seen.length - 1).map(drawnAt),
      },
    ];
  });
}

/** What the legend calls the boxes of a colour. */
type NameOf = (own: readonly Piece[], colour: Colour) => string | undefined;

/** Upright bars: boxes of one width that stand on, or hang from, one height. */
function barsOf(pieces: readonly Piece[], frame: Area, nameOf: NameOf): DrawnSeries[] {
  return alikeOf(uprightBoxes(pieces, frame), (a, b) => near(a.wide, b.wide, 1)).flatMap(
    (group) => {
      const heights = group.flatMap(({ box }) => [box.top, box.bottom]);
      const stands = (y: number) =>
        group.filter(({ box }) => near(box.top, y) || near(box.bottom, y)).length;
      const base = heights.toSorted((a, b) => stands(b) - stands(a))[0];
      if (base === undefined) return [];
      const bars = group.filter(({ box }) => near(box.top, base) || near(box.bottom, base));
      const colour = bars[0] && seenIn(bars[0]);
      if (colour === undefined || bars.length < 2) return [];
      const name = nameOf(bars, colour);
      return [
        {
          ...(name === undefined ? {} : { name }),
          colour,
          points: bars
            .toSorted((a, b) => a.box.left - b.box.left)
            .map((bar) => ({
              ...drawnAt([
                middle(bar)[0],
                near(bar.box.bottom, base) ? bar.box.top : bar.box.bottom,
              ]),
              sides: [bar.box.left, bar.box.right] as const,
            })),
        },
      ];
    },
  );
}

/** The upright boxes of a colour: what bars are made of. */
const uprightBoxes = (pieces: readonly Piece[], frame: Area) =>
  pieces.filter(
    (one) =>
      isBox(one) &&
      one.fill !== undefined &&
      !isWhite(one.fill) &&
      one.wide > 1 &&
      one.wide < (frame.right - frame.left) * 0.5 &&
      inside(frame, middle(one)),
  );
/** What the legend calls the boxes of this colour: a sample of it that is not one of them has a word beside it. */
const boxName = (
  pieces: readonly Piece[],
  own: readonly Piece[],
  colour: Colour,
  words: readonly DrawnWord[],
) =>
  pieces
    .filter((one) => !own.includes(one) && isBox(one) && one.fill !== undefined)
    .filter((one) => key(one.fill as Colour) === key(colour))
    .map((one) => wordAfter(one, words))
    .find((said) => said !== undefined);

/** Stacked bars: boxes of one width, in columns where each begins at the end of another of another colour. */
function stackedOf(pieces: readonly Piece[], frame: Area, nameOf: NameOf): DrawnSeries[] {
  const boxes = uprightBoxes(pieces, frame);
  const over = (one: Piece) =>
    boxes.filter(
      (other) =>
        near(one.box.left, other.box.left, 1) &&
        near(one.wide, other.wide, 1) &&
        key(one.fill as Colour) !== key(other.fill as Colour) &&
        (near(one.box.top, other.box.bottom, 1) || near(one.box.bottom, other.box.top, 1)),
    );
  const stacked = boxes.filter((one) => over(one).length > 0);
  const columns = new Set(stacked.map(({ box }) => Math.round(box.left)));
  if (columns.size < 2) return [];
  // The cells of a map of colour are one over another too, and all of one height.
  const heights = stacked.map(({ high }) => high);
  if (Math.max(...heights) - Math.min(...heights) < 1) return [];
  // A bar can have only one of the pieces: the others are nothing there.
  const all = boxes.filter(
    (one) =>
      stacked.includes(one) ||
      stacked.some(
        (other) =>
          near(one.wide, other.wide, 1) && key(one.fill as Colour) === key(other.fill as Colour),
      ),
  );
  return [...new Map(all.map((one) => [key(one.fill as Colour), one.fill as Colour])).values()].map(
    (colour) => {
      const own = all.filter((one) => key(one.fill as Colour) === key(colour));
      const name = nameOf(own, colour);
      return {
        ...(name === undefined ? {} : { name }),
        colour,
        points: own
          .toSorted((a, b) => a.box.left - b.box.left)
          .map((one) => ({
            ...drawnAt([middle(one)[0], one.box.top]),
            sides: [one.box.left, one.box.right] as const,
            foot: one.box.bottom,
          })),
      };
    },
  );
}

/** Bars that stand side by side with nothing between them count intervals: a histogram. Two that touch can be a group. */
const areIntervals = (series: readonly DrawnSeries[]): boolean =>
  series.every(({ points }) => {
    const touching = points.filter(({ sides }, i) => {
      const next = points[i + 1]?.sides;
      return sides !== undefined && next !== undefined && near(sides[1], next[0], 1);
    });
    return points.length >= 4 && touching.length >= (points.length - 1) * 0.6;
  });

const piecesOf = (shapes: readonly DrawnShape[]) =>
  chained(shapes.filter(({ points }) => points.length > 1)).map(pieceOf);

/** More frames than this are a table or a map, and not charts. */
const MOST_PANELS = 24;

/**
 * The charts of a figure that has several, each with the words around its frame, in the order they are read. Between two of them, most
 * of what is printed belongs to the one at the right, whose numbers are at its left, and to the one above, whose numbers are below it.
 * Empty when there is one chart, or none.
 */
export function drawnPanels(
  shapes: readonly DrawnShape[],
  size: { readonly width: number; readonly height: number },
): Area[] {
  const frames: Area[] = [];
  const meet = (a: Area, b: Area) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
  // A legend and an inset have frames too: they are inside another, or much smaller.
  for (const one of framesOf(piecesOf(shapes), size, 0.1).toSorted((a, b) => sizeOf(b) - sizeOf(a)))
    if (sizeOf(one) > sizeOf(frames[0] ?? one) * 0.35 && !frames.some((other) => meet(one, other)))
      frames.push(one);
  if (frames.length < 2 || frames.length > MOST_PANELS) return [];
  const most = (values: readonly number[], none: number) =>
    values.reduce((a, b) => Math.max(a, b), none);
  const least = (values: readonly number[], none: number) =>
    values.reduce((a, b) => Math.min(a, b), none);
  const beside = (a: Area, b: Area) =>
    a !== b && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
  const over = (a: Area, b: Area) =>
    a !== b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2;
  const grown = frames.map((one) => {
    const [row, column] = [
      frames.filter((other) => beside(one, other)),
      frames.filter((other) => over(one, other)),
    ];
    const ends = row.map(({ right }) => right).filter((x) => x <= one.left + 2);
    const next = row.map((other) => other.left).filter((x) => x >= one.right - 2);
    const above = column.map(({ bottom }) => bottom).filter((y) => y <= one.top + 2);
    const below = column.map(({ top }) => top).filter((y) => y >= one.bottom - 2);
    return {
      top: one.top,
      area: {
        left: ends.length === 0 ? 0 : between(most(ends, 0), one.left, 0.15),
        right: next.length === 0 ? size.width : between(one.right, least(next, size.width), 0.15),
        top: above.length === 0 ? 0 : between(most(above, 0), one.top, 0.7),
        bottom:
          below.length === 0 ? size.height : between(one.bottom, least(below, size.height), 0.7),
      },
    };
  });
  // Frames of one row are not always drawn at exactly one height.
  return grown
    .toSorted((a, b) =>
      Math.abs(a.top - b.top) > size.height * 0.05 ? a.top - b.top : a.area.left - b.area.left,
    )
    .map(({ area }) => area);
}
const between = (from: number, to: number, part: number) => from + (to - from) * part;

interface DrawnBars {
  readonly kind: "bars" | "stacked" | "histogram";
  readonly lying?: true;
  readonly series: readonly DrawnSeries[];
}
/** The bars that stand in a drawing, or those that lie in it when they are more: these are found standing in the drawing turned. */
function barsIn(
  pieces: readonly Piece[],
  frame: Area,
  words: readonly DrawnWord[],
): DrawnBars | undefined {
  const standing = (among: readonly Piece[], area: Area, nameOf: NameOf): DrawnBars | undefined => {
    const stacked = stackedOf(among, area, nameOf);
    const series = stacked.length > 0 ? stacked : barsOf(among, area, nameOf);
    if (series.length === 0) return undefined;
    const kind = stacked.length > 0 ? "stacked" : areIntervals(series) ? "histogram" : "bars";
    return { kind, series };
  };
  const width = frame.left + frame.right;
  const as = new Map(
    pieces.map((one): [Piece, Piece] => [
      {
        ...one,
        points: one.points.map((place) => turnedPlace(place, width)),
        box: turnedArea(one.box, width),
        wide: one.high,
        high: one.wide,
      },
      one,
    ]),
  );
  const upright = standing(pieces, frame, (own, colour) => boxName(pieces, own, colour, words));
  const lying = standing([...as.keys()], turnedArea(frame, width), (own, colour) =>
    boxName(
      pieces,
      own.flatMap((one) => as.get(one) ?? []),
      colour,
      words,
    ),
  );
  const count = (bars: DrawnBars | undefined) =>
    bars?.series.reduce((sum, { points }) => sum + points.length, 0) ?? 0;
  if (lying === undefined || count(lying) <= count(upright)) return upright;
  const turned = lying.series.map((one) => ({
    ...one,
    points: one.points.map((point) => pointBack(point, width)),
  }));
  return { ...lying, lying: true, series: turned };
}

/** The series that a drawing has, or nothing when none is told apart. */
export function drawnChart(
  shapes: readonly DrawnShape[],
  size: { readonly width: number; readonly height: number },
  words: readonly DrawnWord[] = [],
): DrawnChart | undefined {
  const pieces = piecesOf(shapes);
  const area = frameOf(pieces, size);
  if (area === undefined) return undefined;
  const marks = marksOf(pieces, area, words);
  // A line whose corners are the marks only joins them.
  const joins = (line: DrawnSeries) =>
    marks.some(
      ({ colour, points }) =>
        key(colour) === key(line.colour) &&
        points.filter(({ at }) =>
          line.points.some((one) => near(one.at[0], at[0], 1) && near(one.at[1], at[1], 1)),
        ).length >
          points.length * 0.7,
    );
  const lines = linesOf(pieces, area, words).filter((line) => !joins(line));
  const only = marks.length + lines.length === 0;
  const bars = only ? barsIn(pieces, area, words) : undefined;
  const names = new Map<string, number>();
  const series = [...marks, ...lines, ...(bars?.series ?? [])].map((one): DrawnSeries => {
    if (one.name === undefined) return one;
    // The table tells its series apart by their names.
    const times = (names.get(one.name) ?? 0) + 1;
    names.set(one.name, times);
    return times === 1 ? one : { ...one, name: `${one.name} (${times})` };
  });
  if (series.length === 0 || series.length > MOST_SERIES) return undefined;
  return {
    kind: bars?.kind ?? (marks.length > 0 ? "points" : "lines"),
    ...(bars?.lying && { lying: true as const }),
    area,
    series,
  };
}
