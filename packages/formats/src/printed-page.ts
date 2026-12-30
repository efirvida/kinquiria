/**
 * The number that a page prints of itself, which is seldom its place in the PDF: the third page of an article is the 1236 of
 * its volume, and it is 1236 that a citation has to say (ADR-0068, open question 4).
 *
 * It is told by what the pages near it print at their top and their foot: the numbers that go up by one from page to page.
 * One page alone proves nothing, since a year, the number of an article or a table is there too.
 */
export interface PageEdges {
  /** The place of the page in the PDF, from 1. */
  readonly page: number;
  /** The lines at its top and at its foot. */
  readonly lines: readonly string[];
}

/** How far a page looks for others that agree with it. */
export const NEAR = 5;
/** So many pages have to agree. */
const AGREE = 3;
/** A line with more numbers than these is of a table. */
const MOST = 4;

/** A whole number that stands alone, with the letter of a supplement or of an electronic page before it ("S12", "e1236"). */
const NUMBER =
  /(?<![\p{L}\p{N}.,:/()[\]@#–—-])([A-Z]{0,2}|e)(\d{1,6})(?![\p{L}\p{N}()[\]/@%:–—-]|[.,]\d)/gu;
/** What a number after it counts, and it is not the page: figures one to a page at the end of a manuscript go up as pages do. */
const COUNTED =
  /(?<!\p{L})(?:fig(?:ure|ura|uur)?s?|abb(?:ildung)?|ill?ustra\p{L}+|tab(?:le|la|ela|leau|elle)?s?|[cq]uadro|scheme|esquema|sch[eé]ma|plates?|l[aá]mina|planche|tafel|algorit\p{L}+|charts?|graph|gr[aá]fic\p{L}*|slides?|diapositiv\p{L}*|folie|chap(?:ter|itre)?|cap(?:[ií]tulo)?|kapitel|append(?:ix|ice)|ap[eé]ndice|ap[eê]ndice|anexo|annexe?|anhang|sec(?:tion|ci[oó]n|[cç][aã]o)?|box|listing|video|movie|photo|foto|maps?|mapa|exhibit|equation|eq|supplement(?:ary)?|part|parte|vol(?:ume|umen)?|no|n[uú]m(?:ero)?|issue)\.?\s*$/iu;
const ROMAN = /^\W*([ivxlc]{1,8}|[IVXLC]{1,8})\W*$/;
const WORTH: Readonly<Record<string, number>> = { i: 1, v: 5, x: 10, l: 50, c: 100 };

function ofRoman(text: string): number {
  const worth = [...text.toLowerCase()].map((sign) => WORTH[sign] ?? 0);
  return worth.reduce((sum, one, at) => sum + (one < (worth[at + 1] ?? 0) ? -one : one), 0);
}
export function toRoman(number: number): string {
  let [left, text] = [number, ""];
  for (const [worth, signs] of [
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ] as const)
    for (; left >= worth; left -= worth) text += signs;
  return text;
}

type Kind = "i" | "I" | (string & {});
interface Count {
  /** How the number is written: its letters, or `i` and `I` for the Roman ones. */
  readonly kind: Kind;
  readonly roman: boolean;
  /** What the number is over the place of the page. */
  readonly over: number;
  readonly pages: Set<number>;
}

const write = ({ kind, roman, over }: Count, page: number): string | undefined => {
  const number = page + over;
  if (number < 1) return undefined;
  if (!roman) return `${kind}${number}`;
  return kind === "i" ? toRoman(number) : toRoman(number).toUpperCase();
};

/**
 * What the page `wanted` prints as its number. `null`: the pages near it have numbers and this one is not of them, as the
 * cover of a repository or a supplement at the end; nothing: no number is told near it.
 */
export function printedPage(
  edges: readonly PageEdges[],
  wanted: number,
  known: {
    /** The names that the PDF gives to its pages, which decide between two that are as good as each other. */
    readonly labels?: readonly string[] | undefined;
    /** The first page of the work, as its reference says: what goes before it is not a page of the work. */
    readonly first?: number | undefined;
  } = {},
): string | null | undefined {
  const counts = new Map<string, Count>();
  const seen = (page: number, kind: Kind, number: number, roman: boolean) => {
    const over = number - page;
    const key = `${roman ? "roman" : "number"} ${kind} ${over}`;
    const count = counts.get(key) ?? { kind, roman, over, pages: new Set<number>() };
    counts.set(key, count);
    count.pages.add(page);
  };
  const near = edges.filter(({ page }) => Math.abs(page - wanted) <= NEAR);
  for (const { page, lines } of near)
    for (const line of lines) {
      const numbers = [...line.matchAll(NUMBER)];
      // The row of a table, and not a heading.
      if (numbers.length > MOST) continue;
      const roman = ROMAN.exec(line)?.[1];
      if (roman !== undefined && toRoman(ofRoman(roman)) === roman.toLowerCase())
        seen(page, roman === roman.toLowerCase() ? "i" : "I", ofRoman(roman), true);
      for (const { 0: whole, 1: kind = "", 2: number, index } of numbers) {
        const [before, after] = [line.slice(0, index), line.slice(index + whole.length)];
        // It begins the line or ends it, or it is said to be a page: "Page 3 of 12".
        if (COUNTED.test(before)) continue;
        if (/^\W*$|\bp(?:ages?|p?\.)\s*$/iu.test(before) || /^\W*$|^\s*of\s*\d/u.test(after))
          seen(page, kind, Number(number), false);
      }
    }
  // A short document has fewer pages to agree, and then all of them have to.
  const needed = Math.min(AGREE, near.length);
  if (needed < 2) return undefined;
  const label = known.labels?.[wanted - 1];
  const agreed = [...counts.values()].filter(
    ({ pages }) => pages.size >= Math.max(needed, near.length * 0.45),
  );
  const weight = (count: Count) =>
    count.pages.size * 4 +
    (count.pages.has(wanted) ? 3 : 0) +
    (write(count, wanted) === label ? 2 : 0) +
    // "Page 3 of 12" stands beside the number of the volume in what a repository gives.
    (count.over === 0 ? 0 : 1);
  const best = agreed.sort((a, b) => weight(b) - weight(a))[0];
  // In a work of the pages 1234 to 1245 the third one is not the 3, whatever the PDF says.
  if (best === undefined)
    return known.first !== undefined && wanted < known.first ? null : undefined;
  const { kind, roman, over, pages } = best;
  // The numbers of another version of the work, or what goes before it: not a page of what the reference says.
  const first = kind === "" && !roman ? known.first : undefined;
  if (first !== undefined && wanted + over < first) return null;
  return isOf(wanted, pages) || wanted + over === first ? (write(best, wanted) ?? null) : null;
}

/** The page has the number itself, or it is between two that have it; the first one of a work often prints none. */
function isOf(wanted: number, pages: ReadonlySet<number>): boolean {
  if (pages.has(wanted)) return true;
  const all = [...pages];
  return all.some((page) => page > wanted) && (wanted === 1 || all.some((page) => page < wanted));
}
