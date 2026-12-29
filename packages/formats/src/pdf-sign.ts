/**
 * The sign that a font really draws, from its outline.
 *
 * Many papers (PLOS until about 2015, among others) are set with fonts of signs that say nothing of what they hold: the minus
 * is in the place of the "2", the plus-minus in that of the "6" and the less-than in that of the comma. Read as the PDF says,
 * "−0.37 ± 0.06" is "20.3760.06", which is a number and a wrong one. The page is right, so the outline is what is asked.
 *
 * Only signs that no digit, letter or point can be are told apart: those made of straight lines, and the waves of "about"
 * ("N≈34" read "N<34" is another claim). Any other outline gives nothing, and the text of the PDF is kept.
 *
 * Other papers give a sign no name at all: a control character is in its place, and "−38.2%" would be read "38.2%". There the
 * PDF has nothing to be kept, so the outline may have round ends, and a sign that is not known is written as `�`: that
 * something is missing is said.
 */

type Point = readonly [number, number];

/** How a path of pdf.js is written: an operation, and the numbers it takes. */
const MOVE = 0;
const LINE = 1;
const CURVE = 2;
const QUADRATIC = 3;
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

/** How each part of a sign is known. */
interface Parts {
  readonly bar: (shape: readonly Point[]) => boolean;
  readonly cross: (shape: readonly Point[]) => boolean;
  readonly angle: (shape: readonly Point[]) => "<" | ">" | undefined;
}

/** The sign an outline draws, or nothing when it may be anything else. */
export function signOfOutline(path: ArrayLike<number>): string | undefined {
  return signOf(shapesOf(path), { bar: isBar, cross: isCross, angle: angleOf });
}
function signOf(
  shapes: readonly (readonly Point[])[] | undefined,
  { bar: isBar, cross: isCross, angle: angleOf }: Parts,
): string | undefined {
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

/** The closed shapes of any outline, each with points of its border: of a curve, some along it. */
function borders(path: ArrayLike<number>): readonly (readonly Point[])[] {
  const shapes: Point[][] = [];
  for (let i = 0; i < path.length; ) {
    const what = path[i];
    const take = what === CURVE ? 6 : what === QUADRATIC ? 4 : what === CLOSE ? 0 : 2;
    const n = Array.from({ length: take }, (_, k) => path[i + 1 + k] ?? 0);
    i += take + 1;
    if (take === 0) continue;
    const end: Point = [n[take - 2] ?? 0, n[take - 1] ?? 0];
    if (what === MOVE) {
      shapes.push([end]);
      continue;
    }
    const shape = shapes.at(-1);
    const from = shape?.at(-1);
    if (shape === undefined || from === undefined) continue;
    const through = [
      from,
      ...n.flatMap((x, k) => (k % 2 === 0 ? [[x, n[k + 1] ?? 0] as Point] : [])),
    ];
    // De Casteljau: the points between the points, until one is left.
    const at = (t: number, points: readonly Point[]): Point =>
      points.length === 1
        ? (points[0] as Point)
        : at(
            t,
            points.slice(1).map((b, k) => {
              const a = points[k] as Point;
              return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
            }),
          );
    if (take > 2) for (const t of [0.25, 0.5, 0.75]) shape.push(at(t, through));
    shape.push(end);
  }
  return shapes.filter((shape) => shape.length > 2);
}

/** Where the points of a border are, across and up, from 0 to 1 of its box. */
const placed = (shape: readonly Point[]): readonly Point[] => {
  const { left, low, wide, tall } = boxOf(shape);
  return shape.map(([x, y]) => [(x - left) / wide, (y - low) / tall]);
};
const all = (points: readonly Point[], is: (point: Point) => boolean) =>
  points.length > 0 && points.every(is);
const isMiddle = (value: number) => value > 0.35 && value < 0.65;
/** The same signs with round ends or corners, by where their border reaches each side of their box. */
const ROUND: Parts = {
  bar(shape) {
    const { wide, tall } = boxOf(shape);
    return wide > 0.35 && wide > 5 * tall;
  },
  cross(shape) {
    const { wide, tall } = boxOf(shape);
    if (wide < 0.35 || tall < 0.5 * wide || tall > 1.4 * wide) return false;
    const points = placed(shape);
    // Nothing is out of its two bars.
    return (
      all(points, ([x, y]) => isMiddle(x) || isMiddle(y)) &&
      all(
        points.filter(([x]) => x < 0.05 || x > 0.95),
        ([, y]) => isMiddle(y),
      ) &&
      all(
        points.filter(([, y]) => y < 0.05 || y > 0.95),
        ([x]) => isMiddle(x),
      )
    );
  },
  angle(shape) {
    const { wide, tall } = boxOf(shape);
    if (wide < 0.35 || tall < 0.35) return undefined;
    const points = placed(shape);
    const [left, right] = [
      points.filter(([x]) => x < 0.08).map(([, y]) => y),
      points.filter(([x]) => x > 0.92).map(([, y]) => y),
    ];
    const isTip = (side: readonly number[]) => side.length > 0 && side.every(isMiddle);
    const isOpen = (side: readonly number[]) =>
      side.every((y) => y < 0.25 || y > 0.75) &&
      side.some((y) => y < 0.25) &&
      side.some((y) => y > 0.75);
    // Two strokes and nothing else: half way, there is nothing at the middle of the height.
    const hollow = (open: (x: number) => boolean) =>
      points.every(([x, y]) => !open(x) || !(y > 0.42 && y < 0.58));
    if (isTip(left) && isOpen(right) && hollow((x) => x > 0.5)) return "<";
    if (isTip(right) && isOpen(left) && hollow((x) => x < 0.5)) return ">";
    return undefined;
  },
};
/** A plus-minus drawn in one stroke: its lower bar, and a cross that stands on it. */
function isCrossOnBar(shape: readonly Point[]): boolean {
  const points = placed(shape);
  const foot = points.filter(([, y]) => y < 0.1);
  return (
    foot.some(([x]) => x < 0.05) &&
    foot.some(([x]) => x > 0.95) &&
    points.every(([x, y]) => y < 0.1 || isMiddle(x) || (y > 0.4 && y < 0.7)) &&
    points.some(([x, y]) => x < 0.05 && y > 0.4) &&
    points.some(([x, y]) => x > 0.95 && y > 0.4) &&
    all(
      points.filter(([, y]) => y > 0.95),
      ([x]) => isMiddle(x),
    )
  );
}

/** A wave that lies flat, as that of "~": up, down and up again, and much wider than tall, which no letter or digit is. */
function isWave(shape: readonly Point[]): boolean {
  const { wide, tall } = boxOf(shape);
  if (wide < 0.35 || wide < 2.5 * tall) return false;
  const points = placed(shape);
  const height = (from: number, to: number) => {
    const y = points.filter(([x]) => x >= from && x <= to).map((point) => point[1]);
    return y.reduce((sum, one) => sum + one, 0) / y.length;
  };
  const [start, crest, trough, end] = [
    height(0, 0.1),
    height(0.15, 0.4),
    height(0.6, 0.85),
    height(0.9, 1),
  ];
  // A part without points gives no number, and no comparison holds.
  return crest > start + 0.08 && crest > trough + 0.2 && end > trough + 0.08;
}
/** The sign that one wave or two draw. */
function waveOfOutline(path: ArrayLike<number>): "∼" | "≈" | undefined {
  const shapes = borders(path);
  const [first, second] = [...shapes].sort((a, b) => boxOf(b).high - boxOf(a).high);
  if (first === undefined || shapes.length > 2 || !shapes.every(isWave)) return undefined;
  if (second === undefined) return "∼";
  const [above, below] = [boxOf(first), boxOf(second)];
  const isPair =
    Math.abs(above.wide - below.wide) < 0.05 && above.low + above.high > below.low + below.high;
  return isPair ? "≈" : undefined;
}

/**
 * What a colon, a semicolon or an equals sign of one piece is: each has two. And what an eth or a thorn is when it is tall,
 * narrow and has no hole: a bracket. The fonts of formulas of TeX and those made after
 * them have the point, the comma and the slash in their places, and "0.85" is read "0:85", "3/4" "3=4".
 */
function markOfOutline(named: string, path: ArrayLike<number>): string | undefined {
  if (!/^[:;=\u00f0\u00de]$/.test(named)) return undefined;
  const [only, more] = borders(path);
  if (only === undefined || more !== undefined) return undefined;
  const { low, wide, tall } = boxOf(only);
  if (/[\u00f0\u00de]/.test(named))
    return tall > 0.6 && tall > 2.2 * wide ? (named === "\u00f0" ? "(" : ")") : undefined;
  if (named === "=") {
    const points = placed(only);
    const rises =
      all(
        points.filter(([, y]) => y < 0.1),
        ([x]) => x < 0.4,
      ) &&
      all(
        points.filter(([, y]) => y > 0.9),
        ([x]) => x > 0.6,
      );
    return tall > 0.5 && tall > wide && rises ? "/" : undefined;
  }
  if (wide > 0.3 || tall > 0.4) return undefined;
  if (named === ":") return Math.abs(wide - tall) < 0.3 * tall ? "." : undefined;
  return low < -0.03 && tall > 1.2 * wide ? "," : undefined;
}

/** What is no text: a control character, which a PDF gives for a sign that has no name. */
export const UNNAMED = /(?!\s)\p{Cc}/u;
/** The text of a sign that has no name. */
function textOfUnnamed(path: ArrayLike<number> | undefined, marks: boolean): string {
  if (path === undefined) return "�";
  const wave = marks ? waveOfOutline(path) : undefined;
  if (wave !== undefined) return wave;
  const shapes = borders(path);
  const [only] = shapes;
  return (
    signOf(shapes, ROUND) ??
    (shapes.length === 1 && only !== undefined && isCrossOnBar(only) ? "±" : "�")
  );
}

/** What a PDF may rightly call each sign: a dash is written in many ways. */
const NAMES: Readonly<Record<string, RegExp>> = {
  "−": /^[-_\u00ad\u00af\u02c9\u2010-\u2015\u2212\u2500\ufe58\ufe63\uff0d]$/,
  "<": /^[<\u2039\u2329\u27e8\u3008]$/,
  ">": /^[>\u203a\u232a\u27e9\u3009]$/,
  "∼": /^(?:~|\u02dc|\u0303|\u223c|\u301c|\uff5e)$/,
};

/**
 * The text of a glyph, corrected when what it draws is another sign than the one the PDF names. `marks`: the waves of
 * "about" and the marks of formulas are told too; no, to read a document as it was read before they were.
 */
export function textOfGlyph(
  named: string,
  path: ArrayLike<number> | undefined,
  marks = true,
): string {
  if (named.length === 1 && UNNAMED.test(named)) return textOfUnnamed(path, marks);
  if (path === undefined || named.length > 1) return named;
  const drawn =
    signOfOutline(path) ??
    (marks ? (waveOfOutline(path) ?? markOfOutline(named, path)) : undefined);
  return drawn === undefined || NAMES[drawn]?.test(named) === true ? named : drawn;
}
