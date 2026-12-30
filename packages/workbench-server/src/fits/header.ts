/**
 * The parts of a FITS file and what each says of itself (FITS Standard 4.0). A part is a header, written in lines of 80
 * letters, and its data; both take whole blocks of 2880 bytes.
 */
import { type FitsSource, FitsTrouble } from "./source.js";

export const BLOCK = 2880;
const CARD = 80;
/** A header longer than this is not one. */
const MOST_HEADER = 1600 * BLOCK;
/** The most parts that are named. */
export const MOST_PARTS = 2000;

export type CardValue = string | number | bigint | boolean;
export interface Header {
  readonly values: ReadonlyMap<string, CardValue>;
  /** Every line with a value, in the order of the file. */
  readonly cards: readonly (readonly [string, CardValue])[];
}

/** What is a picture packed in tiles is an `image` here, though the file keeps it as a table. */
export type PartKind = "image" | "table" | "none";
export interface Part {
  readonly header: Header;
  readonly kind: PartKind;
  /** The first axis goes last, as the numbers are written: planes, rows, columns. */
  readonly shape: readonly number[];
  /** The kind of its numbers: 8, 16, 32 and 64 are whole ones; -32 and -64, decimal ones. */
  readonly bitpix: number;
  readonly packed: boolean;
  /** Where its data begins, and how much there is. */
  readonly at: number;
  readonly bytes: number;
}

export const numberOf = (header: Header, key: string, otherwise = 0): number => {
  const value = header.values.get(key);
  return typeof value === "number" ? value : typeof value === "bigint" ? Number(value) : otherwise;
};
export const textOf = (header: Header, key: string): string => {
  const value = header.values.get(key);
  return typeof value === "string" ? value : "";
};

/** A text between quotes: two together are one of it, and the spaces after it say nothing. */
function quoted(text: string): { text: string; end: number } {
  let said = "";
  let at = 1;
  for (; at < text.length; at++) {
    if (text[at] !== "'") said += text[at];
    else if (text[at + 1] === "'") {
      said += "'";
      at++;
    } else break;
  }
  return { text: said.trimEnd(), end: at + 1 };
}

const WHOLE = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[ED][+-]?\d+)?$/i;
function writtenValue(written: string): CardValue | undefined {
  const text = written.trimStart();
  if (text.startsWith("'")) return quoted(text).text;
  const word = (text.split("/", 1)[0] ?? "").trim();
  if (word === "T") return true;
  if (word === "F") return false;
  if (WHOLE.test(word)) {
    const whole = Number(word);
    return Number.isSafeInteger(whole) ? whole : BigInt(word.replace(/^\+/, ""));
  }
  if (DECIMAL.test(word)) return Number(word.replace(/d/i, "e"));
  return word === "" ? undefined : word;
}

export function headerOf(lines: readonly string[]): Header {
  const cards: [string, CardValue][] = [];
  for (const line of lines) {
    const key = line.slice(0, 8).trimEnd();
    if (key === "CONTINUE") {
      // A long text goes on in the next line when it ends in &.
      const last = cards.at(-1);
      const more = writtenValue(line.slice(8));
      if (typeof last?.[1] === "string" && last[1].endsWith("&") && typeof more === "string")
        last[1] = last[1].slice(0, -1) + more;
      continue;
    }
    // HIERARCH ESO DET NAME = …: the names of an observatory that do not fit in eight letters.
    const long = key === "HIERARCH" ? line.indexOf("=") : -1;
    if (long < 0 && line.slice(8, 10) !== "= ") continue;
    const value = writtenValue(line.slice(long < 0 ? 10 : long + 1));
    if (value !== undefined) cards.push([long < 0 ? key : line.slice(9, long).trim(), value]);
  }
  const values = new Map<string, CardValue>();
  for (const [key, value] of cards) if (!values.has(key)) values.set(key, value);
  return { values, cards };
}

const product = (sizes: readonly number[]): number =>
  sizes.length === 0 ? 0 : sizes.reduce((all, one) => all * one, 1);

function partOf(header: Header, at: number, first: boolean): Part {
  const bitpix = numberOf(header, "BITPIX", Number.NaN);
  const axes = numberOf(header, "NAXIS", Number.NaN);
  if (![8, 16, 32, 64, -32, -64].includes(bitpix) || !(axes >= 0 && axes <= 999))
    throw new FitsTrouble("not");
  const sizes = Array.from({ length: axes }, (_, n) => numberOf(header, `NAXIS${n + 1}`, -1));
  if (sizes.some((size) => !Number.isSafeInteger(size) || size < 0)) throw new FitsTrouble("not");
  const groups = sizes[0] === 0 && header.values.get("GROUPS") === true;
  const values = product(groups ? sizes.slice(1) : sizes);
  const bytes =
    (Math.abs(bitpix) / 8) * numberOf(header, "GCOUNT", 1) * (numberOf(header, "PCOUNT") + values);
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw new FitsTrouble("not");
  const base = { header, at, bytes, packed: false };
  const kind = textOf(header, "XTENSION");
  if (kind === "BINTABLE" && header.values.get("ZIMAGE") === true) {
    const whole = Array.from({ length: numberOf(header, "ZNAXIS") }, (_, n) =>
      numberOf(header, `ZNAXIS${n + 1}`),
    );
    return {
      ...base,
      kind: product(whole) > 0 ? "image" : "none",
      shape: whole.reverse(),
      bitpix: numberOf(header, "ZBITPIX"),
      packed: true,
    };
  }
  const shape = [...sizes].reverse();
  if (kind === "BINTABLE" || kind === "TABLE") return { ...base, kind: "table", shape, bitpix };
  const image = (first || kind === "IMAGE") && !groups && product(sizes) > 0;
  return { ...base, kind: image ? "image" : "none", shape: image ? shape : [], bitpix };
}

/** The parts of the file, in order. One that is cut keeps the parts that are whole before it. */
export async function partsOf(source: FitsSource): Promise<{ parts: Part[]; more: boolean }> {
  const parts: Part[] = [];
  let at = 0;
  while (at + BLOCK <= source.size) {
    if (parts.length === MOST_PARTS) return { parts, more: true };
    const start = at;
    const lines: string[] = [];
    let ended = false;
    while (!ended && at + BLOCK <= source.size && at - start < MOST_HEADER) {
      const block = (await source.read(at, BLOCK)).toString("latin1");
      at += BLOCK;
      if (lines.length === 0 && !/^(?:SIMPLE {2}|XTENSION)=/.test(block)) break;
      for (let card = 0; card < BLOCK && !ended; card += CARD) {
        const line = block.slice(card, card + CARD);
        ended = line.trimEnd() === "END";
        if (!ended) lines.push(line);
      }
    }
    // What follows the last part is nobody's, as the standard says.
    if (!ended) {
      if (parts.length === 0) throw new FitsTrouble(lines.length === 0 ? "not" : "short");
      break;
    }
    const part = partOf(headerOf(lines), at, parts.length === 0);
    parts.push(part);
    at += Math.ceil(part.bytes / BLOCK) * BLOCK;
  }
  if (parts.length === 0) throw new FitsTrouble("not");
  return { parts, more: false };
}
