/**
 * How the bytes of a text file are read and written (ADR-0060, *Encoding and line endings*). A file is read as what it is and
 * written back the same way, so opening and saving one never changes a character the person did not touch. No I/O.
 */

/**
 * `utf-8-bom`: UTF-8 behind a byte order mark, as Excel writes a CSV; the mark is not part of the text. `latin1`: one byte a
 * character, read as Windows-1252, which is what files called Latin 1 hold in practice; every byte has a character, so nothing is lost.
 */
export const TEXT_ENCODINGS = ["utf-8", "utf-8-bom", "latin1"] as const;
export type TextEncoding = (typeof TEXT_ENCODINGS)[number];

// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters that no text file holds
const NEVER_IN_TEXT = /[\u0000-\u0008\u000b\u000e-\u001a\u001c-\u001f\u007f]/;
const BOM = [0xef, 0xbb, 0xbf];

/** Text in two bytes a character, which the app does not read: not Latin 1 with odd letters. */
const isUtf16 = ([a, b]: Uint8Array): boolean =>
  (a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff);

const hasBom = (bytes: Uint8Array): boolean => BOM.every((byte, at) => bytes[at] === byte);

/**
 * The text of these bytes and how it is written, or `undefined` when they are not text. `cut`: the bytes are the start of a
 * longer file, so a character cut in two at the end is not a fault.
 */
export function decodeText(
  bytes: Uint8Array,
  cut = false,
): { text: string; encoding: TextEncoding } | undefined {
  if (bytes.includes(0) || isUtf16(bytes)) return undefined;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: cut });
    return { text, encoding: hasBom(bytes) ? "utf-8-bom" : "utf-8" };
  } catch {
    const text = new TextDecoder("windows-1252").decode(bytes);
    return NEVER_IN_TEXT.test(text) ? undefined : { text, encoding: "latin1" };
  }
}

let codes: ReadonlyMap<string, number> | undefined;
/** The byte of each of the 256 characters that `latin1` has. */
const latin1Codes = (): ReadonlyMap<string, number> =>
  (codes ??= new Map(
    [
      ...new TextDecoder("windows-1252").decode(Uint8Array.from({ length: 256 }, (_, at) => at)),
    ].map((character, at) => [character, at]),
  ));

/** The first character of the text that this encoding cannot write; `undefined` when it can write them all. */
export function missingIn(text: string, encoding: TextEncoding): string | undefined {
  if (encoding !== "latin1") return undefined;
  const known = latin1Codes();
  for (const character of text) if (!known.has(character)) return character;
  return undefined;
}

/** The bytes to write; ask `missingIn` first, since a character the encoding lacks is an error here. */
export function encodeText(text: string, encoding: TextEncoding): Uint8Array {
  if (encoding !== "latin1") {
    const bytes = new TextEncoder().encode(text);
    if (encoding === "utf-8") return bytes;
    const marked = new Uint8Array(BOM.length + bytes.length);
    marked.set(BOM);
    marked.set(bytes, BOM.length);
    return marked;
  }
  const known = latin1Codes();
  const bytes = new Uint8Array(text.length);
  for (let at = 0; at < text.length; at++) {
    const code = known.get(text[at] as string);
    if (code === undefined) throw new RangeError("a character is not in this encoding");
    bytes[at] = code;
  }
  return bytes;
}
