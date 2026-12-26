/**
 * The sign that a font really draws, from its outline.
 *
 * Many papers (PLOS until about 2015, among others) are set with fonts of signs that say nothing of what they hold: the minus
 * is in the place of the "2", the plus-minus in that of the "6" and the less-than in that of the comma. Read as the PDF says,
 * "−0.37 ± 0.06" is "20.3760.06", which is a number and a wrong one. The page is right, so the outline is what is asked.
 *
 * Only signs made of straight lines that no digit, letter or point can be are told apart. Any other outline gives nothing,
 * and the text of the PDF is kept.
 */

type Point = readonly [number, number];

/** How a path of pdf.js is written: an operation, and the numbers it takes. */
const MOVE = 0;
const LINE = 1;
const CLOSE = 4;

/** The closed shapes of an outline made only of straight lines, each with its corners; nothing for one with curves. */
function shapesOf(path: ArrayLike<number>): readonly (readonly Point[])[] | undefined {
  const shapes: Point[][] = [];
  for (let i = 0; i < path.length; ) {
    const what = path[i];
    if (what === CLOSE) {
      i += 1;
      continue;
    }
    if (what !== MOVE && what !== LINE) return undefined;
    const point: Point = [path[i + 1] ?? 0, path[i + 2] ?? 0];
    if (what === MOVE) shapes.push([point]);
    else shapes.at(-1)?.push(point);
    i += 3;
  }
  return shapes.map(corners).filter((shape) => shape.length > 2);
}

const NEAR = 0.012;
const same = (a: number, b: number) => Math.abs(a - b) <= NEAR;

/** Without the points that repeat the one before or lie on the line between two others. */
function corners(points: readonly Point[]): readonly Point[] {
  const kept = points.filter((point, i) => {
    const before = points.at(i - 1) as Point;
    return points.length === 1 || !(same(point[0], before[0]) && same(point[1], before[1]));
  });
  return kept.filter((point, i) => {
    const a = kept.at(i - 1) as Point;
    const b = kept[(i + 1) % kept.length] as Point;
    const turn = (point[0] - a[0]) * (b[1] - a[1]) - (point[1] - a[1]) * (b[0] - a[0]);
    return Math.abs(turn) > 1e-4;
  });
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly low: number;
  readonly high: number;
  readonly wide: number;
  readonly tall: number;
}
function boxOf(shape: readonly Point[]): Box {
  const x = shape.map((point) => point[0]);
  const y = shape.map((point) => point[1]);
  const [left, right, low, high] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)];
  return { left, right, low, high, wide: right - left, tall: high - low };
}

/** Every side is flat or upright. */
const square = (shape: readonly Point[]) =>
  shape.every((point, i) => {
    const next = shape[(i + 1) % shape.length] as Point;
    return same(point[0], next[0]) || same(point[1], next[1]);
  });

/** A line that lies flat, as long as that of a minus: a full stop is a square, and a hyphen is short. */
const isBar = (shape: readonly Point[]) => {
  const { wide, tall } = boxOf(shape);
  return shape.length === 4 && square(shape) && wide > 0.35 && wide > 5 * tall;
};

const isCross = (shape: readonly Point[]) => {
  const { left, right, low, high, wide, tall } = boxOf(shape);
  if (
    shape.length !== 12 ||
    !square(shape) ||
    wide < 0.25 ||
    tall < 0.5 * wide ||
    tall > 1.4 * wide
  )
    return false;
  // Two corners on each side, and about its middle: an "E" or an "H" has more on one side than on the other.
  const on = (at: (point: Point) => boolean) => shape.filter(at);
  const middle = (points: readonly Point[], axis: 0 | 1, centre: number) =>
    points.length === 2 &&
    Math.abs(((points[0] as Point)[axis] + (points[1] as Point)[axis]) / 2 - centre) < 0.08 * wide;
  return (
    middle(
      on((p) => same(p[0], left)),
      1,
      (low + high) / 2,
    ) &&
    middle(
      on((p) => same(p[0], right)),
      1,
      (low + high) / 2,
    ) &&
    middle(
      on((p) => same(p[1], low)),
      0,
      (left + right) / 2,
    ) &&
    middle(
      on((p) => same(p[1], high)),
      0,
      (left + right) / 2,
    )
  );
};

/** An angle that points to one side: its point is at half its height, and its two ends are above and below. */
function angleOf(shape: readonly Point[]): "<" | ">" | undefined {
  const { left, right, low, high, wide, tall } = boxOf(shape);
  if (shape.length < 6 || shape.length > 7 || wide < 0.35 || tall < 0.35) return undefined;
  const part = (from: number) => shape.filter((p) => Math.abs(p[0] - from) < 0.2 * wide);
  const level = (p: Point) => (p[1] - low) / tall;
  const points = (tip: readonly Point[], ends: readonly Point[]) =>
    ends.length === 4 &&
    tip.length + ends.length >= shape.length - 1 &&
    tip.every((p) => level(p) > 0.35 && level(p) < 0.65) &&
    ends.filter((p) => level(p) < 0.2).length === 2 &&
    ends.filter((p) => level(p) > 0.8).length === 2 &&
    high > low;
  if (points(part(left), part(right))) return "<";
  if (points(part(right), part(left))) return ">";
  return undefined;
}

/** The sign an outline draws, or nothing when it may be anything else. */
export function signOfOutline(path: ArrayLike<number>): string | undefined {
  const shapes = shapesOf(path);
  if (shapes === undefined || shapes.length === 0 || shapes.length > 2) return undefined;
  const [first, second] = [...shapes].sort((a, b) => boxOf(b).high - boxOf(a).high);
  if (first === undefined) return undefined;
  if (second === undefined) return isBar(first) ? "−" : isCross(first) ? "+" : angleOf(first);
  if (isBar(first) && isBar(second))
    return Math.abs(boxOf(first).wide - boxOf(second).wide) < 0.05 ? "=" : undefined;
  if (isCross(first) && isBar(second)) return "±";
  if (isBar(first) && isCross(second)) return "∓";
  const angle = isBar(second) ? angleOf(first) : undefined;
  return angle === undefined ? undefined : angle === "<" ? "≤" : "≥";
}

/** What a PDF may rightly call each sign: a dash is written in many ways. */
const NAMES: Readonly<Record<string, RegExp>> = {
  "−": /^[-_\u00ad\u00af\u02c9\u2010-\u2015\u2212\u2500\ufe58\ufe63\uff0d]$/,
  "<": /^[<\u2039\u2329\u27e8\u3008]$/,
  ">": /^[>\u203a\u232a\u27e9\u3009]$/,
};

/** The text of a glyph, corrected when what it draws is another sign than the one the PDF names. */
export function textOfGlyph(named: string, path: ArrayLike<number> | undefined): string {
  if (path === undefined || named.length > 1) return named;
  const drawn = signOfOutline(path);
  return drawn === undefined || NAMES[drawn]?.test(named) === true ? named : drawn;
}
