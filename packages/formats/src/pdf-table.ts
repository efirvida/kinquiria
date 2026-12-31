/**
 * The cells of a table of a PDF, read from its printed words and where they stand (ADR-0004, "Native tables versus
 * charts"). Pure: no model, and what is printed is kept as it is printed. An empty place stays empty.
 *
 * Coordinates are in points with y going down, as the reader has them.
 */
import type { PrintedRule, PrintedText } from "./pdf-math.js";
import { lineBreak } from "./pdf-text.js";

/** A cell that covers others: they are after it in its row, or under it, and are empty. */
export interface TableSpan {
  readonly row: number;
  readonly column: number;
  readonly rows: number;
  readonly columns: number;
}

export interface PrintedTable {
  /** "Table 2. Mean life …", when the box has it over the cells or under them. */
  readonly caption?: string;
  /** Rows of cells, all with as many: the first `headRows` are the heads. */
  readonly rows: readonly (readonly string[])[];
  readonly headRows: number;
  readonly spans?: readonly TableSpan[];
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

type Column = { readonly x: number; readonly right: number };
const shared = (one: Column, other: Column) =>
  Math.min(one.right, other.right) - Math.max(one.x, other.x);
const stretchOf = ({ x, width }: PrintedRule): Column => ({ x, right: x + width });

/**
 * The columns a head over a group covers: those of the short line drawn under it, or with none, those its words are over. A single
 * column is no group.
 */
function coveredBy(
  piece: Piece,
  line: Line,
  columns: readonly Column[],
  short: readonly PrintedRule[],
  others: readonly Piece[],
): { readonly first: number; readonly count: number } | undefined {
  const middle = (piece.x + piece.right) / 2;
  const under = short.find(
    ({ x, width, y }) =>
      y > line.y - 1 && y < line.y + line.size * 1.2 && middle > x && middle < x + width,
  );
  const over =
    under === undefined
      ? []
      : columns.flatMap((column, at) =>
          shared(stretchOf(under), column) > (column.right - column.x) / 2 ? [at] : [],
        );
  const beside =
    under === undefined ? [] : others.filter((other) => shared(stretchOf(under), other) > 0);
  // A line under one head alone says what it covers; under several, it says only where they all end.
  if (beside.length === 1) {
    const [first] = over;
    return first === undefined || over.length < 2 ? undefined : { first, count: over.length };
  }
  if (beside.length > 1 && beside.length >= over.length) return undefined;
  // The words are often narrower than what they cover, and stand at its middle.
  const held = columns.flatMap((column, at) =>
    shared(piece, column) > line.size * 0.3 ? [at] : [],
  );
  const taken = (column: Column) =>
    others.some((other) => other !== piece && shared(other, column) > 0);
  let [first, last] = [held[0] ?? 0, held.at(-1) ?? -1];
  while (last > first) {
    const [left, right] = [columns[first] as Column, columns[last] as Column];
    const off = middle - (left.x + right.right) / 2;
    if (Math.abs(off) < line.size * 0.6) return { first, count: last - first + 1 };
    const next = columns[off > 0 ? last + 1 : first - 1];
    if (next === undefined || taken(next)) return undefined;
    if (off > 0) last++;
    else first--;
  }
  return undefined;
}

/**
 * The name of one row that is printed on two lines, with the values of the row at their middle: over and under them there is only that
 * name. A row of one value more does not tell: it can be the value of two rows.
 */
function nameAround(
  over: readonly string[],
  own: readonly string[],
  under: readonly string[],
): { readonly column: number; readonly text: string } | undefined {
  const filled = (cells: readonly string[]) =>
    cells.flatMap((text, column) => (text === "" ? [] : [column]));
  const [column, ...others] = filled(over);
  if (column === undefined || others.length > 0 || filled(own).length < 2) return undefined;
  if (String(filled(under)) !== String(column)) return undefined;
  const [first, second] = [over[column] ?? "", under[column] ?? ""];
  return { column, text: `${first}${lineBreak(first, second)}${second}` };
}

/**
 * The lines without those that stand between two rows: the name of several rows, printed at their middle, goes to the row over it.
 * `names` has the columns of a row where such a name was found.
 */
function namesOfRows(lines: readonly Line[], cells: readonly (readonly string[])[]) {
  const gaps = lines.slice(1).map(({ y }, at) => y - (lines[at] as Line).y);
  const usual = Math.max(0, ...gaps);
  const kept: { y: number; cells: string[]; names: number[] }[] = [];
  let ended = -1;
  lines.forEach((line, at) => {
    if (at <= ended) return;
    const own = cells[at] ?? [];
    const before = kept.at(-1);
    const after = cells[at + 1];
    const filled = own.flatMap((text, column) => (text === "" ? [] : [column]));
    const between =
      before !== undefined &&
      after !== undefined &&
      (gaps[at - 1] ?? usual) < usual * 0.75 &&
      (gaps[at] ?? usual) < usual * 0.75 &&
      filled.every((column) => before.cells[column] === "" && after[column] === "");
    const wrapped = between ? nameAround(before.cells, own, after) : undefined;
    if (before !== undefined && wrapped !== undefined) {
      before.cells = own.map((text, column) => (column === wrapped.column ? wrapped.text : text));
      ended = at + 1;
    } else if (!between) kept.push({ y: line.y, cells: [...own], names: [] });
    else
      for (const column of filled) {
        before.cells[column] = own[column] ?? "";
        before.names.push(column);
      }
  });
  return kept;
}

/**
 * The rows that each name printed between two rows is of, by the row over it: they begin where those of the name before end, and there
 * are as many under it as over it. Nothing for one that does not fit so, because then nothing says where its rows end.
 */
function rowsOfNames(
  cells: readonly (readonly string[])[],
  names: readonly number[],
  column: number,
): Map<number, { readonly row: number; readonly rows: number }> {
  const found = new Map<number, { row: number; rows: number }>();
  const isFree = (at: number) => at < cells.length && (cells[at]?.[column] ?? "") === "";
  let ended = 0;
  for (const name of names) {
    let row = name;
    while (row - 1 >= ended && isFree(row - 1)) row--;
    const rows = 2 * (name - row + 1);
    let end = name + 1;
    while (end < row + rows && isFree(end)) end++;
    if (end < row + rows) continue;
    // What is left without a name after it is of nobody known.
    let next = end;
    while (isFree(next)) next++;
    if (next > end && !names.includes(next)) continue;
    found.set(name, { row, rows });
    ended = end;
  }
  return found;
}

/** The table in a box, or nothing when what is there has no columns. */
export function tableOfPrinted(
  texts: readonly PrintedText[],
  rules: readonly PrintedRule[],
): PrintedTable | undefined {
  let lines = linesOf(texts.filter(({ text }) => text !== ""));
  const said: string[] = [];
  const isSentence = (line: Line) => piecesOf(line, line.size * 1.6).length === 1;
  const wide = Math.max(0, ...rules.map(({ width }) => width));
  // A line that begins or ends well inside the longest ones is of a group of heads, however wide the group is.
  const longest = rules.filter(({ width }) => width > wide * 0.98);
  const [from, to] = [
    Math.min(...longest.map(({ x }) => x)),
    Math.max(...longest.map(({ x, width }) => x + width)),
  ];
  const usual = middleOf(texts.map(({ size }) => size));
  const isAcross = (rule: PrintedRule) =>
    rule.width > wide * 0.8 &&
    rule.x < from + usual * 1.5 &&
    rule.x + rule.width > to - usual * 1.5;
  const across = rules.filter(isAcross).map(({ y }) => y);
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

  const short = rules.filter((rule) => !isAcross(rule));
  // The heads are over the first line inside the table; without lines, over the first row with numbers.
  const inside = across
    .filter((y) => y > head + size * 0.8 && y < foot - size * 0.8)
    .sort((a, b) => a - b);
  const under = inside[0];
  const groups: { y: number; first: number; count: number }[] = [];
  const placed = rows.map((row, line) => {
    const made = columns.map(() => "");
    const { y } = lines[line] as Line;
    for (const piece of row) {
      // Among the rows, only a line that says one thing goes over the columns: a long value is of its own.
      const mayCover = row.length === 1 || (under === undefined ? line === 0 : y < under + 1);
      const over = mayCover
        ? coveredBy(piece, lines[line] as Line, columns, short, row)
        : undefined;
      if (over !== undefined) {
        made[over.first] = [made[over.first], piece.text].filter(Boolean).join(" ");
        if (!groups.some((one) => one.y === y && one.first === over.first))
          groups.push({ y, ...over });
        continue;
      }
      let best = 0;
      let most = Number.NEGATIVE_INFINITY;
      columns.forEach((column, at) => {
        const common = shared(piece, column);
        if (common > most) {
          most = common;
          best = at;
        }
      });
      made[best] = [made[best], piece.text].filter(Boolean).join(" ");
    }
    return made;
  });

  const kept = namesOfRows(lines, placed);
  const cells = kept.map((row) => row.cells);
  let headRows = under === undefined ? -1 : kept.filter(({ y }) => y < under + 1).length;
  if (headRows <= 0 || headRows >= cells.length) {
    const first = cells.findIndex((row) => row.slice(1).some(isNumber));
    headRows = first <= 0 ? 1 : first;
  }
  if (cells.length === 1) headRows = 0;
  const caption = said.join(" ").replace(/\s+/g, " ").trim();
  const spans: TableSpan[] = groups.flatMap(({ y, first, count }) => {
    const row = kept.findIndex((one) => one.y === y);
    const alone = cells[row]?.slice(first + 1, first + count).every((text) => text === "");
    return row < 0 || !alone ? [] : [{ row, column: first, rows: 1, columns: count }];
  });
  for (const [from, until] of [
    [0, headRows],
    [headRows, cells.length],
  ] as const) {
    const own = cells.slice(from, until);
    columns.forEach((_, column) => {
      const names = kept
        .slice(from, until)
        .flatMap((line, at) => (line.names.includes(column) ? [at] : []));
      for (const [name, { row, rows }] of rowsOfNames(own, names, column)) {
        const text = own[name]?.[column] ?? "";
        (own[name] as string[])[column] = "";
        (own[row] as string[])[column] = text;
        spans.push({ row: from + row, column, rows, columns: 1 });
      }
    });
  }
  // Between two lines of the page, the only name in the first column is the name of all those rows.
  const first = columns[0] as Column;
  const parts = rules
    .filter((rule) => shared(stretchOf(rule), first) > (first.right - first.x) / 2)
    .map(({ y }) => y)
    .filter((y) => under !== undefined && y > under - 1 && y < foot - size * 0.8);
  if (parts.length > 1)
    [...parts, Number.POSITIVE_INFINITY].forEach((until, at) => {
      const from = at === 0 ? undefined : parts[at - 1];
      if (from === undefined) return;
      const own = kept.flatMap(({ y }, row) => (y > from && y < until + 1 ? [row] : []));
      const named = own.filter((row) => cells[row]?.[0] !== "");
      const [top, name] = [own[0], named[0]];
      if (top === undefined || name === undefined || own.length < 2 || named.length !== 1) return;
      // It is at their middle, or at their top: anywhere else it is the name of its own row.
      if (name !== top && name !== top + Math.floor((own.length - 1) / 2)) return;
      const text = cells[name]?.[0] ?? "";
      const known = spans.findIndex((one) => one.row === name && one.column === 0);
      if (known >= 0) {
        if ((spans[known]?.columns ?? 1) > 1) return;
        spans.splice(known, 1);
      }
      (cells[name] as string[])[0] = "";
      (cells[top] as string[])[0] = text;
      spans.push({ row: top, column: 0, rows: own.length, columns: 1 });
    });
  return {
    ...(caption === "" ? {} : { caption }),
    rows: cells,
    headRows,
    ...(spans.length === 0
      ? {}
      : { spans: spans.sort((a, b) => a.row - b.row || a.column - b.column) }),
  };
}

const GOES_ON =
  /^\(?\s*(?:(?:this |the |la |esta |a )?(?:table?|tabla|tabela)\s+(?:is\s+)?)?(?:cont(?:inue[sd]?|inúa|inua|inuação|inuación|inuacao|\.)|sigue|suite)/iu;
/** Whether a row says only that the table goes on. */
const onlyGoesOn = (row: readonly string[] = []) => {
  const said = row.filter((text) => text !== "");
  return said.length === 1 && GOES_ON.test(said[0] ?? "");
};
const plain = (row: readonly string[]) => row.join("\u0000").replace(/\s+/g, "").toLowerCase();

/**
 * A table with what follows of it on the next page: its heads, when they are printed again, are not rows. Nothing when it has not as
 * many columns.
 */
export function joinedTable(table: PrintedTable, next: PrintedTable): PrintedTable | undefined {
  if (table.rows[0]?.length !== next.rows[0]?.length) return undefined;
  const notes = onlyGoesOn(table.rows.at(-1)) ? 1 : 0;
  const opens = onlyGoesOn(next.rows[0]) ? 1 : 0;
  const own = table.rows.slice(0, table.rows.length - notes);
  const heads = table.rows.slice(0, table.headRows);
  const again =
    heads.length > 0 && heads.every((row, at) => plain(row) === plain(next.rows[at + opens] ?? []));
  const without = opens + (again ? heads.length : 0);
  const spans = [
    ...(table.spans ?? []).filter(({ row }) => row < own.length),
    ...(next.spans ?? []).flatMap((span) =>
      span.row < without ? [] : [{ ...span, row: span.row - without + own.length }],
    ),
  ];
  return {
    ...table,
    rows: [...own, ...next.rows.slice(without)],
    ...(spans.length === 0 ? {} : { spans }),
  };
}
