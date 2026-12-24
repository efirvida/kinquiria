/** What the review draws in the text: the words commented on, and what the people suggest. */
import type { EditorMark } from "../../ui/TextEditor";
import type { People, Said } from "./people";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { differenceOf, isStale, type OnScreen, type Place } from "./suggestion.ts";
import type { CommentItem, SuggestionItem } from "./useReview";

/** What is written where there is no text takes one row. */
const inRow = (text: string): string => text.replace(/\s*\n\s*/g, " ");
const gone = (text: string, by: string) => ({
  text: `${inRow(text.trim())} `,
  className: `ms-del tc ${by}`,
});

/** The words of the open comments, each in the colour of who began it; the current ones are ringed. */
export const commentMarks = (
  comments: readonly CommentItem[],
  people: People,
  current: string | undefined,
): EditorMark[] =>
  comments.flatMap(({ id, comment, at }) =>
    at === undefined
      ? []
      : [
          {
            from: at.from,
            to: at.to,
            className: `anchor ${people.colour(comment)}${id === current ? " is-anchor" : ""}`,
          },
        ],
  );

/** What the people suggest: the words that go struck out, and the ones that come after them. */
export const suggestionMarks = (
  suggestions: readonly SuggestionItem[],
  people: People,
  current: string | undefined,
  /** The person is suggesting: theirs are in the text itself. */
  suggesting: boolean,
): EditorMark[] =>
  suggestions.flatMap(({ id, proposal, suggestion, decided }): EditorMark[] => {
    const { by } = proposal;
    const { at, added } = suggestion;
    if (by.kind !== "person" || at === undefined || decided || isStale(proposal)) return [];
    if (suggesting && by.byYou) return [];
    const colour = people.colour({ by: by.name, byYou: by.byYou });
    const ring = id === current ? " is-anchor" : "";
    return [
      {
        from: at.from,
        to: at.to,
        className: `ms-del tc ${colour}${ring}`,
        ...(added.trim() === ""
          ? {}
          : { after: { text: inRow(` ${added.trim()}`), className: `ms-ins tc ${colour}` } }),
      },
    ];
  });

/** While the person suggests, their words are in the text: they are underlined, and what they take away is struck out before them. */
export const ownMarks = (
  { base, shown, edits }: OnScreen,
  colour: string,
  /** The place of the current one, which is ringed. */
  current?: Omit<Place, "line">,
): EditorMark[] => {
  let moved = 0;
  return edits.map(({ from, to, text }) => {
    const { start, removed, added } = differenceOf(base.slice(from, to), text);
    const at = from + moved + start;
    moved += text.length - (to - from);
    const end = Math.min(shown.length, at + added.length);
    const ring = current !== undefined && at <= current.to && end >= current.from;
    return {
      from: at,
      to: end,
      className: `ms-ins tc ${colour}${ring ? " is-anchor" : ""}`,
      ...(removed.trim() === "" ? {} : { before: gone(removed, colour) }),
    };
  });
};

export interface LineComments {
  readonly line: number;
  /** The comment a press shows. */
  readonly id: string;
  readonly said: readonly Said[];
}
/** The open comments of each line, with their answers. */
export function byLine(comments: readonly CommentItem[]): readonly LineComments[] {
  const lines = new Map<number, LineComments>();
  for (const { id, comment, at } of comments) {
    if (at === undefined) continue;
    const before = lines.get(at.line);
    lines.set(at.line, {
      line: at.line,
      id: before?.id ?? id,
      said: [...(before?.said ?? []), comment, ...comment.answers],
    });
  }
  return [...lines.values()];
}

/** What a comment is on when it is asked for at `from`..`to`: the words selected, or else the sentence of the line. */
export function wordsAt(text: string, from: number, to: number): Omit<Place, "line"> | undefined {
  const trim = (start: number, end: number) => {
    const words = text.slice(start, end);
    const left = start + words.length - words.trimStart().length;
    return words.trim() === "" ? undefined : { from: left, to: left + words.trim().length };
  };
  if (to > from) return trim(from, to);
  const start = text.lastIndexOf("\n", from - 1) + 1;
  const end = text.indexOf("\n", from);
  const line = text.slice(start, end < 0 ? undefined : end);
  let at = 0;
  for (const sentence of line.split(/(?<=[.!?])\s+/)) {
    at = line.indexOf(sentence, at);
    if (from - start <= at + sentence.length) return trim(start + at, start + at + sentence.length);
    at += sentence.length;
  }
  return undefined;
}
