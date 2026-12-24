/**
 * The cells of a table of a PDF, read from its printed words and where they stand (ADR-0004, "Native tables versus
 * charts"). Pure: no model, and what is printed is kept as it is printed. An empty place stays empty.
 *
 * Coordinates are in points with y going down, as the reader has them.
 */
import type { PrintedRule, PrintedText } from "./pdf-math.js";

export interface PrintedTable {
  /** "Table 2. Mean life …", when the box has it over the cells or under them. */
  readonly caption?: string;
  /** Rows of cells, all with as many: the first `headRows` are the heads. */
  readonly rows: readonly (readonly string[])[];
  readonly headRows: number;
}

interface Line {
  readonly y: number;
  readonly size: number;
  readonly signs: readonly PrintedText[];
}
interface Piece {
  readonly text: string;
  readonly x: number;
  readonly right: number;
}

/** Smaller than this part of the letters around it, a sign is an exponent, an index or the mark of a note. */
const SMALL = 0.9;
const CAPTION = /^\s*(?:tab(?:le|la|leau|elle)?\.?)\s*(?:[A-Z]\.?)?[\dIVXLC]+/iu;
const endOf = ({ x, width }: PrintedText) => x + width;
const middleOf = (values: readonly number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** The signs by the line they stand on; what is raised or lowered in a line (an exponent, a note) is of that line. */
function linesOf(texts: readonly PrintedText[]): Line[] {
  const usual = middleOf(texts.map(({ size }) => size));
  const lines: { y: number; size: number; signs: PrintedText[] }[] = [];
  const small: PrintedText[] = [];
  for (const sign of [...texts].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (sign.size < usual * SMALL) {
      small.push(sign);
      continue;
    }
    const line = lines.find(({ y }) => Math.abs(y - sign.y) < usual * 0.3);
    if (line === undefined) lines.push({ y: sign.y, size: sign.size, signs: [sign] });
    else line.signs.push(sign);
  }
  for (const sign of small) {
    const line = lines
      .filter(({ y, size }) => Math.abs(y - sign.y) < size * 0.8)
      .sort((a, b) => Math.abs(a.y - sign.y) - Math.abs(b.y - sign.y))[0];
    if (line === undefined) lines.push({ y: sign.y, size: sign.size, signs: [sign] });
    else line.signs.push(sign);
  }
  return lines
    .sort((a, b) => a.y - b.y)
    .map((line) => ({ ...line, signs: line.signs.sort((a, b) => a.x - b.x) }));
}

/** The signs of a line that follow one another, as words; a wide gap parts them. */
function piecesOf({ y, signs, size }: Line, gap: number): Piece[] {
  const pieces: { text: string; x: number; right: number }[] = [];
  const raised = (sign: PrintedText | undefined) =>
    sign !== undefined && sign.size < size * SMALL && y - sign.y > size * 0.15;
  let before: PrintedText | undefined;
  for (const sign of signs) {
    const last = pieces.at(-1);
    const blank = sign.text.trim() === "";
    if (last !== undefined && sign.x - last.right < gap) {
      if (blank) {
        if (!last.text.endsWith(" ")) last.text += " ";
        // The gap to the next word is measured from the last letter: a space can be drawn over a whole column.
        continue;
      }
      const apart = sign.x - last.right > size * 0.2 && !last.text.endsWith(" ");
      // An exponent or the mark of a note keeps its place: "10^8" is not 108.
      const power = raised(sign) && !raised(before) && !/[°◦˚]/.test(sign.text);
      last.text += (power ? "^" : apart ? " " : "") + sign.text;
      last.right = Math.max(last.right, endOf(sign));
      before = sign;
    } else if (!blank) {
      pieces.push({ text: sign.text, x: sign.x, right: endOf(sign) });
      before = sign;
    }
  }
  return pieces.map((piece) => ({ ...piece, text: piece.text.trim().normalize("NFKC") }));
}

/** The stretches across the page that something fills, from the lines that have more than one piece. */
function columnsOf(
  rows: readonly (readonly Piece[])[],
  width: number,
): { x: number; right: number }[] {
  const most = Math.max(...rows.map((row) => row.length));
  // A head over several columns, or a note under them, would join them: the lines with most pieces say the columns.
  const telling = rows.filter(
    (row) => row.length > 1 && row.length >= most - Math.max(1, Math.floor(most / 3)),
  );
  const columns: { x: number; right: number }[] = [];
  for (const piece of telling.flat().sort((a, b) => a.x - b.x)) {
    const last = columns.at(-1);
    if (last !== undefined && piece.x < last.right + width)
      last.right = Math.max(last.right, piece.right);
    else columns.push({ x: piece.x, right: piece.right });
  }
  return columns;
}

const isNumber = (text: string) =>
  /^[<>≤≥~≈±+\-−–]?\s*[\d.,]*\d/.test(text) && !/[A-Za-z]{3}/.test(text);

/** The table in a box, or nothing when what is there has no columns. */
export function tableOfPrinted(
  texts: readonly PrintedText[],
  rules: readonly PrintedRule[],
): PrintedTable | undefined {
  let lines = linesOf(texts.filter(({ text }) => text !== ""));
  const said: string[] = [];
  const isSentence = (line: Line) => piecesOf(line, line.size * 1.6).length === 1;
  const wide = Math.max(0, ...rules.map(({ width }) => width));
  const across = rules.filter(({ width }) => width > wide * 0.8).map(({ y }) => y);
  const [head, foot] = [Math.min(...across), Math.max(...across)];
  if (
    lines[0] !== undefined &&
    CAPTION.test(piecesOf(lines[0], Number.POSITIVE_INFINITY)[0]?.text ?? "")
  ) {
    // The words over the first long line of the table; with none, those that run on without columns.
    const cells = lines.findIndex((line, at) =>
      across.length > 1 ? line.y > head : at > 0 && !isSentence(line),
    );
    const until = cells < 0 ? 1 : cells;
    said.push(
      ...lines
        .slice(0, until)
        .map((line) => piecesOf(line, Number.POSITIVE_INFINITY)[0]?.text ?? ""),
    );
    lines = lines.slice(until);
  }
  // Under a last line there is a note, unless there are cells: some tables have no line at their end.
  while (across.length > 1 && lines.length > 1) {
    const last = lines.at(-1) as Line;
    if (last.y < foot + 1 || !isSentence(last)) break;
    lines = lines.slice(0, -1);
  }
  if (lines.length === 0) return undefined;
  const size = middleOf(lines.map((line) => line.size));
  const rows = lines.map((line) => piecesOf(line, size * 0.7));
  const columns = columnsOf(rows, size * 0.2);
  if (columns.length < 2) return undefined;

  const cells = rows.map((row) => {
    const made = columns.map(() => "");
    for (const piece of row) {
      let best = 0;
      let most = Number.NEGATIVE_INFINITY;
      columns.forEach((column, at) => {
        const shared = Math.min(piece.right, column.right) - Math.max(piece.x, column.x);
        if (shared > most) {
          most = shared;
          best = at;
        }
      });
      made[best] = [made[best], piece.text].filter(Boolean).join(" ");
    }
    return made;
  });

  // The heads are over the first line inside the table; without lines, over the first row with numbers.
  const inside = across
    .filter((y) => y > head + size * 0.8 && y < foot - size * 0.8)
    .sort((a, b) => a - b);
  const under = inside[0];
  let headRows = under === undefined ? -1 : lines.filter(({ y }) => y < under + 1).length;
  if (headRows <= 0 || headRows >= cells.length) {
    const first = cells.findIndex((row) => row.slice(1).some(isNumber));
    headRows = first <= 0 ? 1 : first;
  }
  if (cells.length === 1) headRows = 0;
  const caption = said.join(" ").replace(/\s+/g, " ").trim();
  return { ...(caption === "" ? {} : { caption }), rows: cells, headRows };
}
