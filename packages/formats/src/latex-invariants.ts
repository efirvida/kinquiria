/**
 * What a rewording may not change (ADR-0022 decision 2 and its amendment of 2026-12-10): citations, references, labels, the
 * `\kq…` macros of ADR-0068, formulas and numbers, compared as multisets between the text before and the text after. It sees
 * keys and numbers, not meaning.
 */
import { scanLabels } from "./latex-labels.js";
import { maskHidden, scanLatex } from "./latex-macros.js";
import {
  isAmbiguous,
  type NumberConvention,
  numberConvention,
  readNumeral,
  sameLanguage,
} from "./number-conventions.js";

export const INVARIANT_KINDS = [
  "citation",
  "reference",
  "label",
  "value",
  "formula",
  "number",
] as const;
export type InvariantKind = (typeof INVARIANT_KINDS)[number];

/** One thing that is not the same: it is in only one of the two texts, or more times in it. */
export interface InvariantChange {
  readonly kind: InvariantKind;
  readonly change: "added" | "removed";
  /** As it is written, without its command where the key says it. */
  readonly item: string;
}

/** A passage put in another language, and its place: the numbers of its text are read as each language writes them. */
export interface Translated {
  /** The language it was in, as a code. Absent when it could not be told, and then no number is read. */
  readonly from?: string | undefined;
  readonly to: string;
  /** Where it starts, and how long it is before and after. */
  readonly start: number;
  readonly before: number;
  readonly after: number;
}

interface Held {
  readonly kind: InvariantKind;
  readonly item: string;
  /** Where a number of the text is; absent for anything else, and for a number inside a command. */
  readonly at?: { readonly from: number; readonly to: number };
}

const MATH =
  /\$\$[\s\S]*?\$\$|\$(?:\\[\s\S]|[^$\\])*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\\begin\s*\{(equation|align|gather|multline|eqnarray|flalign|alignat|math|displaymath)(\*?)\}[\s\S]*?\\end\s*\{\1\2\}/g;
/** siunitx: the number and its unit are one thing. */
const QUANTITY =
  /\\(?:SI|qty|num|SIrange|qtyrange|ang|unit|si)\s*(?:\[[^\]]*\])?(?:\{[^{}]*\}){1,3}/g;
const UNIT =
  "\\\\?%|°\\s?[CF]?|(?:[kMGmµun]?(?:Pa|N|m|g|s|V|A|W|J|Hz|K|L|l|mol|eV|bar)|cm|dB|rad|deg|min|h)(?:\\/(?:[kmµ]?(?:m|s|g|N|L|l)|cm|min|h)[²³]?)?[²³]?(?![\\p{L}\\p{N}])";
/** "3D" and "2-D" are words, not amounts. */
const NUMBER = new RegExp(
  `(?<![\\p{L}\\p{N}.,])(?![1-4]-?[Dd](?![\\p{L}\\p{N}]))[−-]?(?:\\d+(?:[.,]\\d+)*|\\.\\d+)(?:(?:(?:\\\\,|[\\u00a0\\u2009\\u202f~])\\d{3})+(?:[.,]\\d+)?)?(?:(?:\\s|~|\\\\,|\\u2009|\\u202f)?(?:${UNIT}))?`,
  "gu",
);

/** Every thing of the text that a rewording keeps, as `kind` and `item`, each as often as it is there. */
function heldBy(text: string): Held[] {
  const held: Held[] = [];
  const scan = scanLatex(text);
  const { labels, refs } = scanLabels(text);
  // What was read is taken out, so that a number inside a key is not a number of the text.
  const left = maskHidden(text).split("");
  const blank = (from: number, to: number) => {
    for (let at = from; at < to; at++) left[at] = " ";
  };
  for (const { keys, start, end } of scan.cites) {
    for (const item of keys) held.push({ kind: "citation", item });
    blank(start, end);
  }
  for (const { macro, argument, start, end } of scan.macros) {
    held.push({ kind: "value", item: `\\${macro}{${argument}}` });
    blank(start, end);
  }
  for (const { macro, start, end } of scan.malformed) {
    held.push({ kind: "value", item: `\\${macro}` });
    blank(start, end);
  }
  for (const { name, from, to } of labels) {
    held.push({ kind: "label", item: name });
    blank(from, to);
  }
  for (const { name, from, to } of refs) {
    held.push({ kind: "reference", item: name });
    blank(from, to);
  }
  for (const { start, end } of [...scan.inputs, ...scan.bibliographies]) blank(start, end);
  const take = (
    pattern: RegExp,
    kind: InvariantKind,
    write: (item: string) => string,
    placed = false,
  ) => {
    for (const match of left.join("").matchAll(pattern)) {
      const [from, to] = [match.index, match.index + match[0].length];
      held.push({ kind, item: write(match[0]), ...(placed ? { at: { from, to } } : {}) });
      blank(from, to);
    }
  };
  take(MATH, "formula", (item) => item.replace(/\s+/g, " "));
  take(QUANTITY, "number", (item) => item.replace(/\s+/g, ""));
  take(
    NUMBER,
    "number",
    (item) =>
      item
        .replace(/\\,|[~\u2009\u202f]/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    true,
  );
  return held;
}

/**
 * Takes out of both lists the numbers of a translated passage that say the same: each is read as its language writes it. One
 * that its language does not write that way ("0.05" in Spanish) says the same only as it stands.
 */
function withoutTranslated(
  before: readonly Held[],
  after: readonly Held[],
  { from, to, start, ...length }: Translated,
): readonly (readonly Held[])[] {
  const read = (all: readonly Held[], long: number, convention: NumberConvention | undefined) =>
    all.flatMap((one) => {
      if (one.at === undefined || one.at.from < start || one.at.to > start + long) return [];
      const [numeral = ""] = /^[−-]?[\d.,]+(?: \d{3}(?!\d)(?:[.,]\d+)?)*/.exec(one.item) ?? [];
      const value = convention && readNumeral(numeral, convention);
      const unit = one.item.slice(numeral.length);
      return [
        {
          one,
          value: value === undefined ? undefined : value + unit,
          unsure: convention === undefined && isAmbiguous(numeral),
        },
      ];
    });
  const own = read(before, length.before, from === undefined ? undefined : numberConvention(from));
  const theirs = read(after, length.after, numberConvention(to));
  const same = new Set<Held>();
  const match = (equal: (a: (typeof own)[number], b: (typeof own)[number]) => boolean) => {
    for (const a of own) {
      if (same.has(a.one)) continue;
      const b = theirs.find((one) => !same.has(one.one) && equal(a, one));
      if (b === undefined) continue;
      same.add(a.one);
      same.add(b.one);
    }
  };
  match((a, b) => a.value !== undefined && a.value === b.value);
  match(
    (a, b) =>
      a.one.item === b.one.item &&
      (a.value === undefined || b.value === undefined) &&
      !a.unsure &&
      !b.unsure,
  );
  // What is left says something else, also when it is written the same.
  const left = (all: typeof own) => all.flatMap(({ one }) => (same.has(one) ? [] : [one]));
  const others = (all: readonly Held[], mine: typeof own) => {
    const taken = new Set(mine.map(({ one }) => one));
    return all.filter((one) => !taken.has(one));
  };
  return [others(before, own), others(after, theirs), left(own), left(theirs)];
}

/**
 * What is not the same in `after`, in the order of the kinds; nothing when all of it is kept. In a passage put in another
 * language a number may change its decimal sign and its grouping, as the two languages write them; nothing else may change.
 */
export function invariantChanges(
  before: string,
  after: string,
  translated?: Translated,
): readonly InvariantChange[] {
  if (before === after) return [];
  const moves =
    translated !== undefined &&
    (translated.from === undefined || !sameLanguage(translated.from, translated.to));
  const [ours, theirs] = [heldBy(before), heldBy(after)];
  const [kept = [], now = [], lost = [], gained = []] = moves
    ? withoutTranslated(ours, theirs, translated)
    : [ours, theirs];
  const count = new Map<string, Held & { n: number }>();
  const add = (all: readonly Held[], by: 1 | -1) => {
    for (const { kind, item } of all) {
      const key = `${kind} ${item}`;
      const one = count.get(key) ?? { kind, item, n: 0 };
      count.set(key, { ...one, n: one.n + by });
    }
  };
  add(kept, -1);
  add(now, 1);
  return [
    ...count.values(),
    ...lost.map(({ kind, item }) => ({ kind, item, n: -1 })),
    ...gained.map(({ kind, item }) => ({ kind, item, n: 1 })),
  ]
    .filter(({ n }) => n !== 0)
    .map(({ kind, item, n }) => ({
      kind,
      item,
      change: n > 0 ? ("added" as const) : ("removed" as const),
    }))
    .sort(
      (a, b) =>
        INVARIANT_KINDS.indexOf(a.kind) - INVARIANT_KINDS.indexOf(b.kind) ||
        b.change.localeCompare(a.change),
    );
}
