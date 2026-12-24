import {
  findPlace,
  offsetWith,
  placeOfReplacement,
  type TextEdit,
  withEdits,
} from "@kinquiria/formats";
import type { Proposal } from "./types";

/** The text of the file, and the one on screen: the same, but for what the person is suggesting. */
export interface OnScreen {
  readonly base: string;
  readonly shown: string;
  /** What `shown` changes of `base`. */
  readonly edits: readonly TextEdit[];
}
export const onScreen = (base: string, edits: readonly TextEdit[] = []): OnScreen => ({
  base,
  shown: edits.length === 0 ? base : withEdits(base, edits),
  edits,
});

/** Words of the text on screen. */
export interface Place {
  readonly from: number;
  readonly to: number;
  /** 1-based. */
  readonly line: number;
}
/** Where a range of the file is on screen. */
export function placeOnScreen({ shown, edits }: OnScreen, from: number, to: number): Place {
  const start = offsetWith(edits, from);
  return {
    from: start,
    to: Math.max(start, offsetWith(edits, to)),
    line: shown.slice(0, start).split("\n").length,
  };
}

/** What a suggestion changes, read against a text: what goes, what comes, and where it is on screen. */
export interface Suggestion {
  readonly removed: string;
  readonly added: string;
  /** The words that go; absent when they are not in their place any more. */
  readonly at?: Place;
  /** The line where its words were changed, when that can be told. */
  readonly near?: number;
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

/** The words that differ, not the whole passage that was quoted to be found. */
export function differenceOf(
  before: string,
  after: string,
): { readonly start: number; readonly removed: string; readonly added: string } {
  const start = shared(before, after);
  const end = shared(reversed(before.slice(start)), reversed(after.slice(start)));
  return {
    start,
    removed: before.slice(start, before.length - end),
    added: after.slice(start, after.length - end),
  };
}

export function suggestionOf(
  { change, anchor }: Pick<Proposal, "change" | "anchor">,
  screen: OnScreen,
): Suggestion {
  if (change.type === "create") return { removed: "", added: change.content };
  const { start, removed, added } = differenceOf(change.quote, change.replacement);
  const place = placeOfReplacement(screen.base, change, anchor);
  if (place === undefined) {
    const edited = anchor && findPlace(screen.base, anchor);
    return {
      removed,
      added,
      ...(edited ? { near: placeOnScreen(screen, edited.from, edited.to).line } : {}),
    };
  }
  const from = place.from + start;
  // A sentence added after a line is after that line, though it begins with the line break.
  return { removed, added, at: placeOnScreen(screen, from, from + removed.length) };
}

/** `inputsChanged` is its words having changed since it was made; the status turns stale once a decision finds out. */
export const isStale = (proposal: Pick<Proposal, "status" | "inputsChanged">): boolean =>
  proposal.status === "stale" || proposal.inputsChanged;

export const isWaiting = (proposal: Pick<Proposal, "status">): boolean =>
  proposal.status === "pending" || proposal.status === "stale";

/** A sentence, or more, that takes nothing away: it is drawn between two lines. */
export const isSentence = ({ removed, added }: Suggestion): boolean =>
  removed.trim() === "" && /[.!?:][}\])'"’”]*\s*$/.test(added);

/** The name of a language in the language of the interface: "English". */
export const languageName = (code: string, locale: string): string =>
  new Intl.DisplayNames([locale === "" ? "en" : locale], { type: "language" }).of(code) ?? code;

/** A text of the person that was put in another language: the one they wrote is kept with the suggestion they accepted. */
export interface Translation {
  readonly id: string;
  /** What the person wrote. */
  readonly own: string;
  /** The code of the language it is in now. */
  readonly language: string;
  /** Where it is now; absent when its words were changed after. */
  readonly at?: Place;
}
export const translationsOf = (proposals: readonly Proposal[], screen: OnScreen): Translation[] =>
  proposals.flatMap(({ id, status, language, change }) => {
    if (status !== "accepted" || language === undefined || change.type !== "replace") return [];
    const { replacement, prefix, suffix } = change;
    const place = findPlace(screen.base, { exact: replacement, prefix, suffix, start: 0 });
    return [
      {
        id,
        own: change.quote,
        language,
        ...(place === undefined ? {} : { at: placeOnScreen(screen, place.from, place.to) }),
      },
    ];
  });

/** A line of a LaTeX file with no words of the person: an empty one, a comment, or a command that stands on its own. */
export const isBare = (line: string): boolean =>
  line.trim() === "" ||
  /^\s*(?:%|\\(?:begin|end|documentclass|usepackage|input|include|includegraphics|centering|maketitle|bibliography|bibliographystyle|label|kqfigure|kqtable|newcommand|part|chapter|section|subsection|subsubsection|paragraph|title|author|date)\b)/.test(
    line,
  );

/** The paragraph the person is in: the lines with words around a place. Empty on a line that has none. */
export function paragraphAt(text: string, offset: number): string {
  const lines = text.split("\n");
  const at = text.slice(0, offset).split("\n").length - 1;
  const bare = (index: number) => index < 0 || index >= lines.length || isBare(lines[index] ?? "");
  if (bare(at)) return "";
  let [from, to] = [at, at];
  while (!bare(from - 1)) from--;
  while (!bare(to + 1)) to++;
  return lines.slice(from, to + 1).join("\n");
}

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
