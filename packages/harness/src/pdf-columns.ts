/**
 * The columns of a page and the order they are read in, found by cutting the page where it is empty (recursive XY-cut).
 * A strip with nothing in it that runs down between two sides of text parts two columns; an empty row parts what is above
 * from what is below. What crosses both columns (a title, a wide figure, its caption) hides the strip between them, so the
 * page is cut there first. The columns of a table are not columns of text: a table is read by its rows.
 */

/** Text on the page: `x` from the left, `baseline` from the bottom. */
export interface PlacedText {
  readonly str: string;
  readonly x: number;
  readonly baseline: number;
  readonly width: number;
  readonly size: number;
}

/** What one line has with no wide gap inside. */
interface Piece<T extends PlacedText> {
  readonly runs: T[];
  readonly x0: number;
  x1: number;
  y0: number;
  y1: number;
  readonly size: number;
}
interface Span {
  readonly from: number;
  readonly to: number;
}
type Spans = <T extends PlacedText>(piece: Piece<T>) => Span;
const across: Spans = ({ x0, x1 }) => ({ from: x0, to: x1 });
const down: Spans = ({ y0, y1 }) => ({ from: y0, to: y1 });

// All in sizes of the page's type.
/** Two words farther apart than this may be in two columns. */
const PIECE_GAP = 0.9;
/** The narrowest strip between two columns: an equation can reach almost to the next one. */
const COLUMN_GAP = 0.4;
const ROW_GAP = 0.35;
/** The narrowest column of text. */
const COLUMN_WIDTH = 8;
/** Of the lines of a page, the most that can cross its columns. */
const MOST_CROSSING = 0.34;
/** A page is cut far fewer times than this; it stops a page made to be cut for ever. */
const MOST_CUTS = 80;

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
const middle = ({ y0, y1 }: Piece<PlacedText>): number => (y0 + y1) / 2;
const extent = (pieces: readonly Piece<PlacedText>[], of: Spans): number =>
  Math.max(...pieces.map((piece) => of(piece).to)) -
  Math.min(...pieces.map((piece) => of(piece).from));

function piecesOf<T extends PlacedText>(runs: readonly T[]): Piece<T>[] {
  const rows: { readonly baseline: number; readonly size: number; readonly runs: T[] }[] = [];
  // From the top of the page down: only the last rows can be the one of the next run.
  for (const run of [...runs].sort((p, q) => q.baseline - p.baseline || p.x - q.x)) {
    let row: (typeof rows)[number] | undefined;
    for (let at = rows.length - 1; at >= 0 && at >= rows.length - 4 && row === undefined; at--) {
      const one = rows[at];
      if (
        one !== undefined &&
        Math.abs(one.baseline - run.baseline) <= 0.35 * Math.min(one.size, run.size)
      )
        row = one;
    }
    if (row === undefined) rows.push({ baseline: run.baseline, size: run.size, runs: [run] });
    else row.runs.push(run);
  }
  const pieces: Piece<T>[] = [];
  for (const row of rows) {
    let piece: Piece<T> | undefined;
    for (const run of row.runs.sort((p, q) => p.x - q.x)) {
      const y0 = run.baseline - 0.2 * run.size;
      const y1 = run.baseline + 0.75 * run.size;
      const end = run.x + run.width;
      if (piece !== undefined && run.x - piece.x1 < PIECE_GAP * Math.max(run.size, piece.size)) {
        piece.runs.push(run);
        piece.x1 = Math.max(piece.x1, end);
        piece.y0 = Math.min(piece.y0, y0);
        piece.y1 = Math.max(piece.y1, y1);
      } else {
        piece = { runs: [run], x0: run.x, x1: end, y0, y1, size: run.size };
        pieces.push(piece);
      }
    }
  }
  return pieces;
}

/** The middle of the widest strip, wider than `least`, that no piece touches. */
function emptyStrip(
  pieces: readonly Piece<PlacedText>[],
  of: Spans,
  least: number,
): number | undefined {
  let widest = least;
  let at: number | undefined;
  let end = Number.POSITIVE_INFINITY;
  for (const { from, to } of pieces.map((piece) => of(piece)).sort((p, q) => p.from - q.from)) {
    if (from - end > widest) {
      widest = from - end;
      at = (from + end) / 2;
    }
    end = end === Number.POSITIVE_INFINITY ? to : Math.max(end, to);
  }
  return at;
}

const letters = (pieces: readonly Piece<PlacedText>[]): number =>
  pieces.reduce((n, { runs }) => runs.reduce((sum, { str }) => sum + str.length, n), 0);

/**
 * Whether two sides are columns of text: each has several lines, and most of what one of them says is in lines that fill it.
 * Letters are counted, not pieces: an equation is many small pieces.
 */
function areColumns(
  left: readonly Piece<PlacedText>[],
  right: readonly Piece<PlacedText>[],
  size: number,
): boolean {
  const sides = [left, right];
  const filled = (side: readonly Piece<PlacedText>[]): boolean => {
    const width = extent(side, across);
    const long = side.filter(({ x0, x1 }) => x1 - x0 > 0.5 * width);
    return width > COLUMN_WIDTH * size && letters(long) > 0.5 * letters(side);
  };
  return (
    sides.every(
      (side) => side.length >= 3 && extent(side, down) > 3 * size && letters(side) > 60,
    ) && sides.some(filled)
  );
}

/** Where the fewest pieces are in the way of a strip down the page, and which they are. */
function hiddenStrip<T extends PlacedText>(
  pieces: readonly Piece<T>[],
  size: number,
): { readonly x: number; readonly crossing: readonly Piece<T>[] } | undefined {
  const from = Math.min(...pieces.map(({ x0 }) => x0));
  const width = extent(pieces, across);
  if (pieces.length < 8 || width < 12 * size) return undefined;
  const centre = from + width / 2;
  let best: { readonly x: number; readonly crossing: readonly Piece<T>[] } | undefined;
  for (let x = from + 0.15 * width; x < from + 0.85 * width; x += 2) {
    const crossing = pieces.filter(
      ({ x0, x1 }) => x0 < x + (COLUMN_GAP / 2) * size && x1 > x - (COLUMN_GAP / 2) * size,
    );
    const fewer = best === undefined ? -1 : crossing.length - best.crossing.length;
    if (
      best === undefined ||
      fewer < 0 ||
      (fewer === 0 && Math.abs(x - centre) < Math.abs(best.x - centre))
    )
      best = { x, crossing };
  }
  if (best === undefined || best.crossing.length === 0) return undefined;
  if (best.crossing.length > MOST_CROSSING * pieces.length) return undefined;
  const { x, crossing } = best;
  const rest = pieces.filter((piece) => !crossing.includes(piece));
  return areColumns(
    rest.filter(({ x0 }) => x0 < x),
    rest.filter(({ x0 }) => x0 >= x),
    size,
  )
    ? best
    : undefined;
}

function cut<T extends PlacedText>(pieces: Piece<T>[], size: number, cuts = 0): Piece<T>[][] {
  if (pieces.length < 2 || cuts > MOST_CUTS) return pieces.length === 0 ? [] : [pieces];
  const parts = (...sides: Piece<T>[][]) => sides.flatMap((side) => cut(side, size, cuts + 1));

  const x = emptyStrip(pieces, across, COLUMN_GAP * size);
  if (x !== undefined) {
    const left = pieces.filter(({ x0 }) => x0 < x);
    const right = pieces.filter(({ x0 }) => x0 >= x);
    if (areColumns(left, right, size)) return parts(left, right);
  }
  const y = emptyStrip(pieces, down, ROW_GAP * size);
  if (y !== undefined)
    return parts(
      pieces.filter(({ y0 }) => y0 >= y),
      pieces.filter(({ y0 }) => y0 < y),
    );

  const hidden = hiddenStrip(pieces, size);
  if (hidden === undefined) return [pieces];
  const first = Math.max(...hidden.crossing.map(middle));
  const width = extent(pieces, across);
  // The row that crosses, with the short pieces beside it: the number of an equation, a mark.
  const row = pieces.filter(
    (piece) =>
      Math.abs(middle(piece) - first) < 0.5 * size &&
      (hidden.crossing.includes(piece) || piece.x1 - piece.x0 < 0.3 * width),
  );
  const others = pieces.filter((piece) => !row.includes(piece));
  return [
    ...parts(others.filter((piece) => middle(piece) > first)),
    row,
    ...parts(others.filter((piece) => middle(piece) <= first)),
  ];
}

/** Parts one under the other in the same column are one: an empty row in a column does not end it. */
function joined<T extends PlacedText>(parts: readonly Piece<T>[][]): Piece<T>[][] {
  const columns: Piece<T>[][] = [];
  for (const part of parts) {
    const last = columns.at(-1);
    if (last !== undefined) {
      const [a, b] = [last, part].map((side) => ({
        from: Math.min(...side.map(({ x0 }) => x0)),
        to: Math.max(...side.map(({ x1 }) => x1)),
      })) as [Span, Span];
      const shared = Math.min(a.to, b.to) - Math.max(a.from, b.from);
      const under =
        Math.min(...last.map(({ y0 }) => y0)) >= Math.max(...part.map(({ y1 }) => y1)) - 2;
      if (under && shared > 0.9 * Math.min(a.to - a.from, b.to - b.from)) {
        last.push(...part);
        continue;
      }
    }
    columns.push([...part]);
  }
  return columns;
}

/** The text of a page by columns, in the order they are read. */
export function columnsOf<T extends PlacedText>(runs: readonly T[]): T[][] {
  const size = median(runs.map((run) => run.size)) || 10;
  return joined(cut(piecesOf(runs), size)).map((pieces) => pieces.flatMap((piece) => piece.runs));
}
