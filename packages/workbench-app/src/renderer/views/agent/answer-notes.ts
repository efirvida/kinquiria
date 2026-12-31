import { plainCitation } from "./citations.ts";
import type { AnswerText, Citation } from "./types";

/** What a note made from an answer starts as: the person edits all of it in the dialog (ADR-0029 decision 8). */
export interface NoteDraft {
  /** The answer's text item. */
  messageId: string;
  title: string;
  /** The words, the citations as plain text: "[Okonkwo et al. 2019, p. 7]". */
  text: string;
  /** The selected text of the answer as the server holds it (citations as `[n]`), for a note on the answer. */
  quote?: string;
  /** The citations the words cite. */
  citations: readonly Citation[];
}

/** A selection in an answer: its words and the citations in it. */
export interface AnswerSelection {
  messageId: string;
  /** The selection as a note's words. */
  text: string;
  /** The selection as the answer's own text. */
  quote: string;
  cited: readonly number[];
}

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The answer as plain words, citations as "[Okonkwo et al. 2019, p. 7]" (what Copy puts on the clipboard). */
export function answerPlain(item: AnswerText, citations: readonly Citation[]): string {
  if (item.segments === undefined) return item.text;
  return item.segments
    .map((segment) => {
      if (segment.kind === "text") return segment.text;
      if (segment.kind === "unresolved") return "[?]";
      const found = citations.find((c) => c.n === segment.n);
      return found === undefined ? ` [${segment.n}]` : ` [${plainCitation(found.label)}]`;
    })
    .join("");
}

/** The words of a line of Markdown: no sign of a heading, of a list, of a quotation, of bold or of code. */
const bare = (line: string): string =>
  line
    .replace(/^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+/, "")
    .replace(/(\*{1,3})(?=\S)([^*]+?)(?<=\S)\1/g, "$2")
    .replace(/`([^`]+)`/g, "$1");

/** A title from the first words, short enough to be a file name. */
function titleOf(text: string): string {
  const plain = text
    .replace(/\[[^\]]*\]/g, "")
    .split("\n")
    .map(bare)
    .join(" ");
  const words = squash(plain);
  // It ends at a word, unless the first is that long.
  return words.length <= 60 ? words : `${words.slice(0, 58).replace(/\s+\S*$/, "")}…`;
}

/** The citations of a selection, each once, in the order they are numbered. */
export const citedIn = (cited: readonly number[], citations: readonly Citation[]): Citation[] =>
  citations.filter((c) => cited.includes(c.n));

export function draftFromSelection(
  selection: AnswerSelection,
  citations: readonly Citation[],
): NoteDraft {
  const cited = citedIn(selection.cited, citations);
  const one = cited.length === 1 ? cited[0] : undefined;
  return {
    messageId: selection.messageId,
    title: one !== undefined ? plainCitation(one.label) : titleOf(selection.text),
    text: selection.text,
    quote: selection.quote,
    citations: cited,
  };
}

/** A note from the whole answer, when nothing in it is selected. */
export function draftFromAnswer(
  texts: readonly AnswerText[],
  citations: readonly Citation[],
): NoteDraft {
  const text = texts.map((item) => answerPlain(item, citations)).join("\n\n");
  const only = citations.length === 1 ? citations[0] : undefined;
  return {
    messageId: texts.at(-1)?.id ?? "",
    title: only !== undefined ? plainCitation(only.label) : titleOf(text),
    text,
    citations,
  };
}

/** The one passage a note can be anchored on: exactly one cited, from a library, still matching its text. */
export function anchorPassage(draft: NoteDraft): Citation | undefined {
  const [only] = draft.citations;
  return draft.citations.length === 1 &&
    only !== undefined &&
    only.kind === "passage" &&
    !only.stale &&
    only.qualifiedRef !== undefined &&
    only.locator !== undefined
    ? only
    : undefined;
}
