/**
 * Where the numbered equations of a page are (ADR-0004), from its printed words: a number in brackets at the right of a
 * column, with something printed at its left that is not a sentence. Pure, and cheap enough to run on each page that is
 * looked at. An equation without a number is not told from the text around it: a person marks its area.
 *
 * Coordinates are in points with y going down, as the reader has them.
 */
import type { PrintedText } from "./pdf-math.js";

export interface EquationPlace {
  /** The number, as printed: "(2.3)". */
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Piece {
  readonly signs: PrintedText[];
  readonly text: string;
  readonly x: number;
  readonly right: number;
  readonly top: number;
  readonly foot: number;
}

const NUMBER = /^\((?:[A-Z]\.?)?\d{1,3}(?:[.-]\d{1,3})?[a-z]?\)$/;
/** How far a line may end from the edge of its column. */
const EDGE = 4;
/** A column has at least this many lines that end where the number does. */
const LINES = 4;
const RISE = 0.75;
const FALL = 0.25;

const usualOf = (texts: readonly PrintedText[]): { size: number; font: string | undefined } => {
  const [sizes, fonts] = [new Map<number, number>(), new Map<string | undefined, number>()];
  for (const { size, font, text } of texts) {
    const near = Math.round(size * 2) / 2;
    sizes.set(near, (sizes.get(near) ?? 0) + text.length);
    fonts.set(font, (fonts.get(font) ?? 0) + text.length);
  }
  const most = <T>(counts: Map<T, number>) =>
    [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] as T | undefined;
  return { size: most(sizes) ?? 10, font: most(fonts) };
};

/** What stands on one line and follows on, without a wide gap. */
function piecesOf(texts: readonly PrintedText[], usual: number): Piece[] {
  const lines: { y: number; signs: PrintedText[] }[] = [];
  for (const sign of [...texts].sort((a, b) => a.y - b.y)) {
    const line = lines.at(-1);
    if (line !== undefined && sign.y - line.y < usual * 0.25) line.signs.push(sign);
    else lines.push({ y: sign.y, signs: [sign] });
  }
  return lines.flatMap(({ signs }) => {
    const pieces: PrintedText[][] = [];
    let end = Number.NEGATIVE_INFINITY;
    for (const sign of signs.sort((a, b) => a.x - b.x)) {
      const last = pieces.at(-1);
      if (last === undefined || sign.x - end > usual * 1.2) pieces.push([sign]);
      else last.push(sign);
      end = Math.max(end, sign.x + sign.width);
    }
    return pieces.map((own) => ({
      signs: own,
      text: own.map(({ text }) => text).join(" "),
      x: Math.min(...own.map(({ x }) => x)),
      right: Math.max(...own.map(({ x, width }) => x + width)),
      top: Math.min(...own.map(({ y, size }) => y - size * RISE)),
      foot: Math.max(...own.map(({ y, size }) => y + size * FALL)),
    }));
  });
}

/** Whether most of a line is words of the text. */
function isSentence(signs: readonly PrintedText[], font: string | undefined): boolean {
  const all = signs.reduce((sum, { text }) => sum + text.replace(/\s/g, "").length, 0);
  const words = signs
    .filter((sign) => sign.font === font)
    .flatMap(({ text }) => text.match(/\p{L}{3,}/gu) ?? [])
    .reduce((sum, word) => sum + word.length, 0);
  return words > all * 0.45;
}

/** The numbered equations of a page, from the top. */
export function equationsOfPage(texts: readonly PrintedText[]): EquationPlace[] {
  const signs = texts.filter(({ text }) => text.trim() !== "");
  const { size: usual, font } = usualOf(signs);
  const pieces = piecesOf(signs, usual);
  const found: EquationPlace[] = [];
  for (const number of pieces) {
    const label = number.text.replace(/\s/g, "");
    if (!NUMBER.test(label)) continue;
    const column = pieces.filter(
      (one) => Math.abs(one.right - number.right) <= EDGE && one.right - one.x > usual * 12,
    );
    if (column.length < LINES) continue;
    const sentences = column.filter((one) => isSentence(one.signs, font));
    // Where the lines of the column begin. The first of all may be a title over two columns.
    const left =
      (sentences.length < 2 ? column : sentences).map(({ x }) => x).sort((a, b) => a - b)[
        Math.floor(sentences.length / 5)
      ] ?? 0;
    const inColumn = pieces.filter(
      (one) => one !== number && one.x >= left - EDGE && one.right <= number.x,
    );
    let [top, foot] = [number.top, number.foot];
    const own = new Set(
      inColumn.filter(
        (one) => one.top < number.foot && one.foot > number.top && !isSentence(one.signs, font),
      ),
    );
    if (own.size === 0) continue;
    const grow = () => {
      top = Math.min(top, ...[...own].map((one) => one.top));
      foot = Math.max(foot, ...[...own].map((one) => one.foot));
    };
    grow();
    // Its numerators and limits are over and under it, nearer than a line of the text is.
    for (let more = true; more; ) {
      more = false;
      for (const one of inColumn) {
        if (own.has(one) || NUMBER.test(one.text.replace(/\s/g, ""))) continue;
        const far = Math.max(top - one.foot, one.top - foot);
        if (far > usual * 0.25 || isSentence(one.signs, font)) continue;
        own.add(one);
        more = true;
      }
      grow();
    }
    const x = Math.min(...[...own].map((one) => one.x));
    const air = usual * 0.2;
    found.push({
      label,
      x: x - air,
      y: top - air,
      width: number.right - x + 2 * air,
      height: foot - top + 2 * air,
    });
  }
  // A page can have the same number twice, when an earlier one was left under it: the smaller box is the one that is seen.
  const area = (one: EquationPlace) => one.width * one.height;
  return found
    .filter(
      (one) =>
        !found.some(
          (other) =>
            other !== one &&
            other.label === one.label &&
            (area(other) < area(one) || (area(other) === area(one) && other.y < one.y)),
        ),
    )
    .sort((a, b) => a.y - b.y);
}
