/** The tables of a FITS file: of bytes (`BINTABLE`) and of text (`TABLE`). */
import { type Header, numberOf, type Part, textOf } from "./header.js";
import { type FitsSource, FitsTrouble } from "./source.js";

/** How many bytes one value of each kind takes; a bit takes one for each eight. */
const BYTES: Readonly<Record<string, number>> = {
  L: 1,
  X: 1,
  B: 1,
  I: 2,
  J: 4,
  K: 8,
  A: 1,
  E: 4,
  D: 8,
  C: 8,
  M: 16,
  P: 8,
  Q: 16,
};
/** The most numbers of one cell that are written. */
const MOST_IN_CELL = 64;

export interface Column {
  readonly name: string;
  /** `L`, `B`, `I`…; in a table of text, `A`, `I` or `F`. */
  readonly kind: string;
  /** How many values one cell has. */
  readonly count: number;
  readonly at: number;
  readonly bytes: number;
  /** What a list of any length is of: `P` and `Q` say where in the file it is. */
  readonly of: string;
  readonly scale: number;
  readonly zero: number;
  readonly none: string | undefined;
}

export function columnsOf({ header, bytes }: Pick<Part, "header" | "bytes">): Column[] {
  const text = textOf(header, "XTENSION") === "TABLE";
  let at = 0;
  return Array.from({ length: Math.min(999, numberOf(header, "TFIELDS")) }, (_, index) => {
    const n = index + 1;
    const form = textOf(header, `TFORM${n}`).trim();
    const none = header.values.get(`TNULL${n}`);
    const unit = textOf(header, `TUNIT${n}`).trim();
    const name = textOf(header, `TTYPE${n}`).trim() || String(n);
    const base = {
      name: unit === "" ? name : `${name}, ${unit}`,
      scale: numberOf(header, `TSCAL${n}`, 1),
      zero: numberOf(header, `TZERO${n}`),
      none: none === undefined ? undefined : String(none).trim(),
      of: "",
    };
    if (text) {
      const [, kind = "", width = ""] = /^([AIFED])(\d+)/.exec(form) ?? [];
      const from = numberOf(header, `TBCOL${n}`) - 1;
      if (kind === "" || from < 0 || from + Number(width) > bytes) throw new FitsTrouble("not");
      return { ...base, kind, count: 1, at: from, bytes: Number(width) };
    }
    const [, repeat = "", kind = "", rest = ""] = /^(\d*)([LXBIJKAEDCMPQ])(.*)$/.exec(form) ?? [];
    if (kind === "") throw new FitsTrouble("kind", form || name);
    const count = repeat === "" ? 1 : Number(repeat);
    const taken = kind === "X" ? Math.ceil(count / 8) : count * (BYTES[kind] as number);
    const column = { ...base, kind, count, at, bytes: taken, of: rest[0] ?? "" };
    at += taken;
    return column;
  });
}

/** A number with the fewest figures that read back the same: one of 32 bits does not get the tail of 64. */
export function shortest(value: number, single: boolean): string {
  if (!single || !Number.isFinite(value)) return String(value);
  for (let figures = 1; figures <= 9; figures++) {
    const short = Number(value.toPrecision(figures));
    if (Math.fround(short) === value) return String(short);
  }
  return String(value);
}

/** The value `n` of a list of them, as text. What the column says is no value is nothing. */
function valueAt(row: Buffer, at: number, kind: string, column: Column): string {
  const { scale, zero, none } = column;
  const plain = scale === 1 && zero === 0;
  const whole = (value: number | bigint): string => {
    if (none !== undefined && String(value) === none) return "";
    if (plain) return String(value);
    // 2^63 and its like: whole numbers with no sign are written moved.
    if (scale === 1 && Number.isInteger(zero)) return String(BigInt(value) + BigInt(zero));
    return String(Number(value) * scale + zero);
  };
  const decimal = (value: number, single: boolean): string =>
    plain ? shortest(value, single) : String(value * scale + zero);
  switch (kind) {
    case "L":
      return { 84: "true", 70: "false" }[row[at] as number] ?? "";
    case "B":
      return whole(row.readUInt8(at));
    case "I":
      return whole(row.readInt16BE(at));
    case "J":
      return whole(row.readInt32BE(at));
    case "K":
      return whole(row.readBigInt64BE(at));
    case "E":
      return decimal(row.readFloatBE(at), true);
    case "D":
      return decimal(row.readDoubleBE(at), false);
    case "C":
    case "M": {
      const [real, other] =
        kind === "C"
          ? [row.readFloatBE(at), row.readFloatBE(at + 4)]
          : [row.readDoubleBE(at), row.readDoubleBE(at + 8)];
      const second = decimal(other, kind === "C");
      return `${decimal(real, kind === "C")}${second.startsWith("-") ? "" : "+"}${second}j`;
    }
    default:
      throw new FitsTrouble("kind", kind);
  }
}

const letters = (bytes: Buffer): string =>
  (bytes.toString("latin1").split("\0", 1)[0] ?? "").trimEnd();

function listOf(bytes: Buffer, count: number, kind: string, column: Column): string {
  if (kind === "A") return letters(bytes);
  if (kind === "X")
    return Array.from({ length: count }, (_, bit) =>
      ((bytes[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1 ? "1" : "0",
    ).join("");
  const size = BYTES[kind] as number;
  const shown = Array.from({ length: Math.min(count, MOST_IN_CELL) }, (_, n) =>
    valueAt(bytes, n * size, kind, column),
  );
  if (count === 1) return shown[0] as string;
  return `[${shown.join(", ")}${count > MOST_IN_CELL ? ", …" : ""}]`;
}

/** Where the list of a cell is in the file, and how many values it has. */
export function listPlace(cell: Buffer, kind: string): { count: number; at: number } {
  return kind === "Q"
    ? { count: Number(cell.readBigInt64BE(0)), at: Number(cell.readBigInt64BE(8)) }
    : { count: cell.readInt32BE(0), at: cell.readInt32BE(4) };
}
/** Where the lists of a table begin: after its rows, or where it says. */
export const heapOf = ({ header, at }: Pick<Part, "header" | "at">): number =>
  at + numberOf(header, "THEAP", numberOf(header, "NAXIS1") * numberOf(header, "NAXIS2"));
export const sizeOf = (kind: string): number => BYTES[kind] ?? 0;

function writtenIn(cell: Buffer, { kind, scale, zero, none }: Column): string {
  const text = cell.toString("latin1").trimEnd();
  if (kind === "A") return text;
  const word = text.trim();
  if (word === "" || word === none) return "";
  if (scale === 1 && zero === 0) return word.replace(/d/i, "e");
  return String(Number(word.replace(/d/i, "e")) * scale + zero);
}

/** The cells of some rows and columns, as text. */
export async function cellsOf(
  source: FitsSource,
  part: Part,
  columns: readonly Column[],
  fromRow: number,
  rows: number,
): Promise<string[][]> {
  const width = numberOf(part.header, "NAXIS1");
  const text = textOf(part.header, "XTENSION") === "TABLE";
  const heap = heapOf(part);
  const answer: string[][] = [];
  for (let n = 0; n < rows; n++) {
    const start = part.at + (fromRow + n) * width;
    const cells: string[] = [];
    // Only the cells that are seen are read: one row of a table of spectra may be of many MB.
    for (const column of columns) {
      const { kind, count, of } = column;
      const few =
        kind === "A" || kind === "X" || text
          ? column.bytes
          : Math.min(count, MOST_IN_CELL + 1) * (BYTES[kind] as number);
      const cell =
        few === 0 ? Buffer.alloc(0) : await source.read(start + column.at, Math.min(few, 65536));
      if (text) cells.push(writtenIn(cell, column));
      else if (count === 0) cells.push("");
      else if (kind === "P" || kind === "Q") {
        const place = listPlace(cell, kind);
        const size = sizeOf(of);
        if (size === 0 || of === "P" || of === "Q") throw new FitsTrouble("kind", of);
        const most = Math.min(place.count, of === "A" ? 4096 : MOST_IN_CELL + 1);
        if (most <= 0) cells.push("");
        else
          cells.push(
            listOf(await source.read(heap + place.at, most * size), place.count, of, column),
          );
      } else cells.push(listOf(cell, count, kind, column));
    }
    answer.push(cells);
  }
  return answer;
}
