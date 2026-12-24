/**
 * What a rewording may not change (ADR-0022 decision 2 and its amendment of 2026-12-10): citations, references, labels, the
 * `\kq…` macros of ADR-0068, formulas and numbers, compared as multisets between the text before and the text after. It sees
 * keys and numbers, not meaning.
 */
import { scanLabels } from "./latex-labels.js";
import { maskHidden, scanLatex } from "./latex-macros.js";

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

const MATH =
  /\$\$[\s\S]*?\$\$|\$(?:\\[\s\S]|[^$\\])*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\\begin\s*\{(equation|align|gather|multline|eqnarray|flalign|alignat|math|displaymath)(\*?)\}[\s\S]*?\\end\s*\{\1\2\}/g;
/** siunitx: the number and its unit are one thing. */
const QUANTITY =
  /\\(?:SI|qty|num|SIrange|qtyrange|ang|unit|si)\s*(?:\[[^\]]*\])?(?:\{[^{}]*\}){1,3}/g;
const UNIT =
  "\\\\?%|°\\s?[CF]?|(?:[kMGmµun]?(?:Pa|N|m|g|s|V|A|W|J|Hz|K|L|l|mol|eV|bar)|cm|dB|rad|deg|min|h)(?:\\/(?:[kmµ]?(?:m|s|g|N|L|l)|cm|min|h)[²³]?)?[²³]?(?![\\p{L}\\p{N}])";
const NUMBER = new RegExp(
  `(?<![\\p{L}\\p{N}.,])[−-]?(?:\\d+(?:[.,]\\d+)*|\\.\\d+)(?:(?:\\\\,|[\\u2009\\u202f~])\\d{3})*(?:(?:\\s|~|\\\\,|\\u2009|\\u202f)?(?:${UNIT}))?`,
  "gu",
);

/** Every thing of the text that a rewording keeps, as `kind` and `item`, each as often as it is there. */
function heldBy(text: string): { kind: InvariantKind; item: string }[] {
  const held: { kind: InvariantKind; item: string }[] = [];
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
  const take = (pattern: RegExp, kind: InvariantKind, write: (item: string) => string) => {
    for (const match of left.join("").matchAll(pattern)) {
      held.push({ kind, item: write(match[0]) });
      blank(match.index, match.index + match[0].length);
    }
  };
  take(MATH, "formula", (item) => item.replace(/\s+/g, " "));
  take(QUANTITY, "number", (item) => item.replace(/\s+/g, ""));
  take(NUMBER, "number", (item) =>
    item
      .replace(/\\,|[~\u2009\u202f]/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
  return held;
}

/** What is not the same in `after`, in the order of the kinds; nothing when all of it is kept. */
export function invariantChanges(before: string, after: string): readonly InvariantChange[] {
  if (before === after) return [];
  const count = new Map<string, { kind: InvariantKind; item: string; n: number }>();
  const add = (text: string, by: 1 | -1) => {
    for (const { kind, item } of heldBy(text)) {
      const key = `${kind} ${item}`;
      const one = count.get(key) ?? { kind, item, n: 0 };
      count.set(key, { ...one, n: one.n + by });
    }
  };
  add(before, -1);
  add(after, 1);
  return [...count.values()]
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
