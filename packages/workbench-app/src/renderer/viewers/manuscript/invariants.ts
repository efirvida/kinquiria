import { msg, plural } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";
import type { Proposal } from "./types";

type Change = NonNullable<Proposal["invariants"]>[number];

const TAKEN = {
  citation: msg`it changes the citation`,
  reference: msg`it changes the reference`,
  label: msg`it changes the label`,
  value: msg`it changes the value`,
  formula: msg`it changes the formula`,
  number: msg`it changes the number`,
} as const;
const ADDED = {
  citation: msg`it adds the citation`,
  reference: msg`it adds the reference`,
  label: msg`it adds the label`,
  value: msg`it adds the value`,
  formula: msg`it adds the formula`,
  number: msg`it adds the number`,
} as const;
/** What a suggestion repeats from the sources, with each source: "it repeats 13 words of “Crack growth”". */
export const repeatsInWords = (repeats: NonNullable<Proposal["repeats"]>): string =>
  repeats
    .map(({ count, source }) => {
      const title = source.title || source.id;
      return i18n._(
        msg`${plural(count, { one: `it repeats # word of “${title}”`, other: `it repeats # words of “${title}”` })}`,
      );
    })
    .join(", ");

/** The most said one by one. */
const MOST = 3;

/** What a suggestion changes that a rewording may not, in words: "it changes the number 12 %, it adds the number 3". */
export function changesInWords(changes: readonly Change[]): string {
  // A thing that takes the place of another is one change, and what is said is what goes.
  const taken = changes.filter(({ change }) => change === "removed");
  const spare = new Map<string, number>();
  for (const { kind } of taken) spare.set(kind, (spare.get(kind) ?? 0) + 1);
  const added = changes.filter(({ kind, change }) => {
    if (change === "removed") return false;
    const left = spare.get(kind) ?? 0;
    spare.set(kind, left - 1);
    return left <= 0;
  });
  const said = [...taken, ...added].map(
    ({ kind, change, item }) =>
      `${i18n._((change === "removed" ? TAKEN : ADDED)[kind])} ${item.replace(/\\([%,])/g, "$1")}`,
  );
  const more = said.length - MOST;
  return [
    ...said.slice(0, MOST),
    ...(more > 0 ? [plural(more, { one: "and # change more", other: "and # changes more" })] : []),
  ].join(", ");
}
