import type { Proposal } from "./types";

/** What a suggestion of the agent changes, read against a text: what goes, what comes, and where it is in that text. */
export interface Suggestion {
  readonly removed: string;
  readonly added: string;
  /** The offset and the 1-based line of what changes; absent when its words are not in the text, or are in it twice. */
  readonly at?: { readonly from: number; readonly line: number };
}

/** The longest start `a` and `b` share that ends between two words. */
function shared(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  if (n === a.length || n === b.length) {
    const next = (a.length > n ? a : b)[n];
    if (next === undefined || /\s/.test(next) || /\s/.test(a[n - 1] ?? " ")) return n;
  }
  while (n > 0 && !/\s/.test(a[n - 1] as string)) n--;
  return n;
}
const reversed = (text: string): string => [...text].reverse().join("");

/** The words that differ, not the whole passage the agent quoted to be found. */
export function suggestionOf({ change }: Pick<Proposal, "change">, text: string): Suggestion {
  if (change.type === "create") return { removed: "", added: change.content };
  const { quote, replacement, prefix, suffix } = change;
  const start = shared(quote, replacement);
  const end = shared(reversed(quote.slice(start)), reversed(replacement.slice(start)));
  const removed = quote.slice(start, quote.length - end);
  const added = replacement.slice(start, replacement.length - end);
  const whole = `${prefix}${quote}${suffix}`;
  const found = text.indexOf(whole);
  if (found < 0 || text.indexOf(whole, found + 1) >= 0) return { removed, added };
  const from = found + prefix.length + start;
  // A sentence added after a line is after that line, though it begins with the line break.
  return { removed, added, at: { from, line: text.slice(0, from).split("\n").length } };
}

/** `inputsChanged` is the file having moved on since the proposal read it; the status turns stale once a decision finds out. */
export const isStale = (proposal: Pick<Proposal, "status" | "inputsChanged">): boolean =>
  proposal.status === "stale" || proposal.inputsChanged;

export const isWaiting = (proposal: Pick<Proposal, "status">): boolean =>
  proposal.status === "pending" || proposal.status === "stale";

/** What a proposal changes, so that two made at the same moment keep one order from load to load. */
const changeKey = ({ change }: Proposal): string =>
  change.type === "create" ? change.content : `${change.quote}\u0000${change.replacement}`;

/** The ones that can be accepted first, then those out of date; ties by when they were made, then by what they change. */
export const inOrder = (proposals: readonly Proposal[]): Proposal[] =>
  [...proposals].sort(
    (a, b) =>
      Number(isWaiting(a) && isStale(a)) - Number(isWaiting(b) && isStale(b)) ||
      a.ts.localeCompare(b.ts) ||
      changeKey(a).localeCompare(changeKey(b)),
  );
