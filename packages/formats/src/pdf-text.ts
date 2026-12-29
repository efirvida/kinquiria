/**
 * The text of a PDF page as pdf.js gives it, made right in two respects before anything reads it: the signs that a font names
 * wrongly (see pdf-sign.ts), and the words that go on after the end of a line. The reader, the check of a passage and the
 * text of a library all come through here, so a passage reads the same in each of them.
 *
 * It asks nothing of pdf.js but the shape of what it answers, so it runs in the browser and in Node.
 */
import { signOfOutline, textOfGlyph, UNNAMED } from "./pdf-sign.js";

/** A piece of text as pdf.js gives it. What marks the content of a page has no `str`. */
export interface PdfTextItem {
  readonly str?: string;
  readonly fontName?: string;
}
/** The operations of a page, and the objects of its document that they name. */
export interface DrawnPage {
  /** What `getTextContent` gives. */
  readonly items: readonly object[];
  readonly list: { readonly fnArray: ArrayLike<number>; readonly argsArray: ArrayLike<unknown> };
  readonly objects: { has(id: string): boolean; get(id: string): unknown };
}
/** The numbers pdf.js gives to the operations that matter here (its `OPS`). */
export interface TextOperations {
  readonly save: number;
  readonly restore: number;
  readonly setFont: number;
  readonly showText: number;
  readonly showSpacedText: number;
  readonly nextLineShowText: number;
}
interface Glyph {
  readonly fontChar?: string;
  readonly unicode?: string;
}

/** A dash, which a PDF may give as any of these. */
const DASH = "\\-\\u00ad\\u2010-\\u2014";
/** What may be a sign with a wrong name. A letter is not asked about, or every formula would be; but see {@link SIGN_LETTERS}. */
const DOUBTFUL = new RegExp(`[^\\p{L}\\p{M}\\s${DASH}\\u2212]`, "u");

/** The letters that fonts of formulas are known to have in the place of a plus and of the brackets: "k+1" read "kz1". */
const SIGN_LETTERS = /^[z\u00f0\u00de\u00fe]$/;

/** What a page says, and what it said to the readings before this one, for a quote taken then. */
export interface PageReadings<T> {
  readonly items: readonly T[];
  /** Each reading of before that is another: as version 5 of the reader gave it, and as the PDF names its signs. */
  readonly before: readonly (readonly T[])[];
}

/**
 * The signs of one open document. What a font draws for each name is asked once, and only of a font without a word on the page:
 * the fonts that name signs wrongly hold nothing but signs. One that gives a sign no name may have words too. So the drawing of a page, which costs about half of what its text
 * does, is read for a few pages of a document and not for each. What a page says does not depend on which was read first.
 */
export class PdfSigns {
  readonly #ops: TextOperations;
  readonly #unnamed: boolean;
  readonly #marks: boolean;
  #earlier: PdfSigns | undefined;
  /** For each font, what it draws for each name it gives. */
  readonly #drawn = new Map<string, Map<string, string>>();

  /**
   * `unnamed`: the signs without a name are read too. `marks`: so are the waves of "about", and the points,
   * commas and slashes that have the name of another sign. No,
   * to read a document as it was read before they were.
   */
  constructor(
    ops: TextOperations,
    options: { readonly unnamed?: boolean; readonly marks?: boolean } = {},
  ) {
    this.#ops = ops;
    this.#unnamed = options.unnamed ?? true;
    this.#marks = options.marks ?? true;
  }

  /**
   * The same items, with the signs that the page shows: each has the length it had. The very same list comes back when there
   * is nothing to correct. `draw` is called only when the page has to be looked at; its document must have been opened with
   * `disableFontFace`, or pdf.js does not give the outlines, and may be another reading of the same file.
   */
  async right<T extends object>(
    items: readonly T[],
    draw: () => Promise<DrawnPage>,
  ): Promise<readonly T[]> {
    const said = items as readonly PdfTextItem[];
    const ofWords = new Set<string>();
    for (const { str = "", fontName = "" } of said)
      if (/\p{L}{2}/u.test(str)) ofWords.add(fontName);
    const isUnnamed = (sign: string) => UNNAMED.test(sign);
    const isDoubtful = (sign: string, font: string) =>
      (this.#unnamed && isUnnamed(sign)) ||
      (!ofWords.has(font) && (DOUBTFUL.test(sign) || (this.#marks && SIGN_LETTERS.test(sign))));
    const unknown = said.filter(({ str = "", fontName = "" }) =>
      [...str].some((sign) => isDoubtful(sign, fontName) && !this.#drawn.get(fontName)?.has(sign)),
    );
    if (unknown.length > 0) this.#look(said, await draw());
    // What the page does not draw as it says is not asked for again.
    for (const { str = "", fontName = "" } of unknown)
      for (const sign of str)
        if (!this.#of(fontName).has(sign))
          this.#of(fontName).set(sign, this.#textOf(sign, undefined));
    let changed = false;
    const right = items.map((item) => {
      const { str = "", fontName = "" } = item as PdfTextItem;
      const signs = this.#drawn.get(fontName);
      if (signs === undefined) return item;
      const shown = [...str]
        .map((sign) => (isDoubtful(sign, fontName) ? (signs.get(sign) ?? sign) : sign))
        .join("");
      if (shown === str) return item;
      changed = true;
      return { ...item, str: shown };
    });
    return changed ? right : items;
  }

  /** The same as {@link right}, with the readings of before. The page is drawn once at most. */
  async readings<T extends object>(
    items: readonly T[],
    draw: () => Promise<DrawnPage>,
  ): Promise<PageReadings<T>> {
    let drawn: Promise<DrawnPage> | undefined;
    const once = () => {
      drawn ??= draw();
      return drawn;
    };
    this.#earlier ??= new PdfSigns(this.#ops, { marks: false });
    const now = await this.right(items, once);
    const said = (all: readonly T[]) =>
      (all as readonly PdfTextItem[]).map(({ str = "" }) => str).join("\0");
    const seen = new Set([said(now)]);
    const before = [await this.#earlier.right(items, once), items].filter((reading) => {
      const text = said(reading);
      return seen.has(text) ? false : seen.add(text);
    });
    return { items: now, before };
  }

  #textOf(named: string, path: ArrayLike<number> | undefined): string {
    if (this.#unnamed || !UNNAMED.test(named)) return textOfGlyph(named, path, this.#marks);
    return (path && signOfOutline(path)) ?? named;
  }

  #of(font: string): Map<string, string> {
    let signs = this.#drawn.get(font);
    if (signs === undefined) {
      signs = new Map();
      this.#drawn.set(font, signs);
    }
    return signs;
  }

  #look(said: readonly PdfTextItem[], { items, list, objects }: DrawnPage): void {
    // Another reading of the file gives other names to its fonts, and the same items in the same order.
    const names = new Map<string, string>();
    (items as readonly PdfTextItem[]).forEach(({ str, fontName }, i) => {
      const own = said[i];
      if (fontName !== undefined && own?.fontName !== undefined && own.str === str)
        names.set(fontName, own.fontName);
    });
    const { save, restore, setFont, showText, showSpacedText, nextLineShowText } = this.#ops;
    const shows = new Set([showText, showSpacedText, nextLineShowText]);
    const seen = new Set<string>();
    const stack: string[] = [];
    let font = "";
    for (let i = 0; i < list.fnArray.length; i++) {
      const fn = list.fnArray[i] as number;
      const args = list.argsArray[i] as readonly unknown[] | null | undefined;
      if (fn === save) stack.push(font);
      else if (fn === restore) font = stack.pop() ?? font;
      else if (fn === setFont) font = String(args?.[0]);
      else if (shows.has(fn)) {
        const own = names.get(font);
        if (own === undefined) continue;
        for (const glyph of (args?.[0] ?? []) as readonly (Glyph | number | null)[]) {
          if (typeof glyph !== "object" || glyph === null) continue;
          const { unicode: named = "", fontChar } = glyph;
          const id = `${font}_path_${fontChar}`;
          if (named.length !== 1 || seen.has(id)) continue;
          const path = objects.has(id)
            ? (objects.get(id) as { path?: ArrayLike<number> } | undefined)?.path
            : undefined;
          const drawn = this.#textOf(named, path);
          seen.add(id);
          const signs = this.#of(own);
          // Two glyphs with one name and two shapes cannot be told apart in the text: the name is kept.
          const before = signs.get(named);
          signs.set(
            named,
            before === undefined || before === drawn ? drawn : this.#textOf(named, undefined),
          );
        }
      }
    }
  }
}

const HYPHENATED = new RegExp(`[^\\s${DASH}][${DASH}]$`, "u");
const BROKEN_WORD = /(\p{L}[\p{L}\p{M}]*)[-\u00ad\u2010]$/u;
/** "pre- and post-test": the hyphen stands for the rest of the word, and what follows is another one. */
const ANOTHER_WORD = /^(?:and|or|y|e|o|u|und|oder|et|ou)(?![\p{L}\p{M}])/iu;

/** What a line and the one after it have between them: nothing when the first ends in a hyphen or in a slash that goes on. */
export function lineBreak(before: string, after: string): "" | " " {
  if (/\S\/$/u.test(before)) return "";
  return HYPHENATED.test(before) && !ANOTHER_WORD.test(after) ? "" : " ";
}

/**
 * A line and the one after it as running text. The hyphen at the end of a line stays: nothing on the page says whether it was
 * put there to break "according" or is the one of "well-known", and "wellknown" would be a word that the author never wrote.
 * It goes only when `printed` finds the whole word somewhere else in the same document. The comparison of a passage does
 * not mind either form (`normalizeQuoteText` of `@kinquiria/core`).
 */
export function joinLines(
  before: string,
  after: string,
  printed?: (word: string) => boolean,
): string {
  const left = BROKEN_WORD.exec(before)?.[1];
  const right = /^\p{Ll}[\p{L}\p{M}]*/u.exec(after)?.[0];
  if (printed !== undefined && left !== undefined && right !== undefined && printed(left + right))
    return before.slice(0, -1) + after;
  return before + lineBreak(before, after) + after;
}

/** The words that some lines have whole, to ask {@link joinLines} about one that is broken. */
export function wordsPrinted(lines: Iterable<string>): (word: string) => boolean {
  const words = new Set<string>();
  // Neither the start of a word that the line breaks nor a part of a compound is a word on its own.
  for (const line of lines)
    for (const [word] of line.matchAll(
      /(?<![\p{L}\p{M}\-\u2010])\p{L}[\p{L}\p{M}]*(?![\p{L}\p{M}\-\u00ad\u2010])/gu,
    ))
      words.add(word.toLowerCase());
  return (word) => words.has(word.toLowerCase());
}
