/**
 * What a question and a source are for the index (ADR-0007): the input of a source, the words of a question that carry its
 * topic, and the piece of a passage that is shown. The index itself is `retrieval-index.ts`.
 */

import type { ExtractedText } from "./text.js";

export interface IndexInput {
  readonly sourceId: string;
  /** The title of the work, which a model of meaning takes with each of its passages. */
  readonly title?: string;
  /** Text extracted from the full text, or from the abstract when `abstractOnly`. Absent: no text. */
  readonly extracted?: Extract<ExtractedText, { status: "extracted" }>;
  /** What the text was made from and by, in the words of the caller, who asks for it to know if it must be read again. */
  readonly madeFrom?: string;
  /** The text is only an abstract, so hits are shallow and say so. */
  readonly abstractOnly?: boolean;
}

export interface DegradedNote {
  readonly reason: string;
  readonly sourceIds: readonly string[];
}

/** English and Spanish function words: they carry no topic, and ANDing or ORing them only adds noise. */
export const STOP_WORDS = new Set(
  (
    "a an the of to in on for and or is are was were be been by with from as at that this it its how do does did i can what which when where why who so not no only out into over than then them they their there these those have has had more most such we you your one two using used use between about without while " +
    "el la los las un una unos unas de del al y o u en con por para que se su sus es son fue ser como lo le les me mi nos si ya muy mas pero sin sobre entre desde hasta cada otro otra este esta estos estas ese esa eso cual cuales quien donde cuando hay hace puede pueden"
  ).split(" "),
);

/** The distinct content terms of a query, lower-cased, in order of first appearance. */
export function contentTerms(query: string): string[] {
  const terms = (query.match(/[\p{L}\p{N}]+/gu) ?? []).map((term) => term.toLowerCase());
  return [...new Set(terms)].filter(
    (term) => !STOP_WORDS.has(term) && (term.length > 1 || /\p{N}/u.test(term)),
  );
}

/** Each term becomes one quoted token, so user punctuation is never FTS syntax. */
export function toMatch(terms: readonly string[], match: "any" | "all"): string {
  return terms.map((term) => `"${term}"`).join(match === "all" ? " " : " OR ");
}

/** Word-aligned window within one block; offsets remain relative to its stored text. */
export function snippet(text: string, query: string): { text: string; start: number; end: number } {
  if (text.length <= 400) return { text, start: 0, end: text.length };
  const terms = new Set((query.match(/[\p{L}\p{N}]+/gu) ?? []).map((t) => t.toLowerCase()));
  const first = [...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].find((m) =>
    terms.has(m[0].toLowerCase()),
  );
  let start = Math.max(0, (first?.index ?? 0) - 200);
  // Advance a partial word, then skip whitespace at the beginning of the window.
  while (start > 0 && start < text.length && !/\s/u.test(text[start - 1] ?? "")) start++;
  while (start < text.length && /\s/u.test(text[start] ?? "")) start++;
  let end = Math.min(text.length, start + 400);
  while (end > start && end < text.length && !/\s/u.test(text[end] ?? "")) end--;
  while (end > start && /\s/u.test(text[end - 1] ?? "")) end--;
  return { text: text.slice(start, end), start, end };
}
