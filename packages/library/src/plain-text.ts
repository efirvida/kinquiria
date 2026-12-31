/**
 * A title or an abstract as words, without the marks its source wrote it with.
 *
 * Crossref gives abstracts in the XML of the publishers ("<jats:p>…</jats:p>"), and titles with "<i>" and "&amp;". What was
 * received is kept as it came in `raw`; what a person reads, searches and quotes is the words.
 */

import { decodeEntities } from "./text.js";

/** Only marks that are known: in "p <0.05 and n> 3" there is none. */
const KNOWN =
  "jats:[a-z-]+|mml:[a-z]+|p|br|i|b|em|strong|sub|sup|scp|sc|u|span|div|title|sec|italic|bold|inline-formula|math|h[1-6]|ul|ol|li";
const MARK = new RegExp(`</?(${KNOWN})(\\s[^<>]*)?/?>`, "gi");
/** Marks that end a line: the words at their sides are never one word. */
const APART =
  /^(jats:(p|title|sec|list|list-item|break|disp-formula)|p|br|div|title|sec|li|ul|ol|h[1-6])$/i;

/** "DNA in<i>Parus</i>and its": sources lose the spaces around a name in italics. Two letters are a word, one is a sign. */
const NAMED = /(\p{L}{2})?<(i|em|italic|jats:italic)>(\p{L}[\p{L}. ]+)<\/\2>(?=(\p{L}{2})?)/giu;

export function plainText(marked: string): string {
  const spaced = marked.replace(
    NAMED,
    (_all, before: string | undefined, _mark, name: string, after: string | undefined) =>
      `${before === undefined ? "" : `${before} `}${name}${after === undefined ? "" : " "}`,
  );
  const text = decodeEntities(
    spaced.replace(MARK, (_mark, name: string) => (APART.test(name) ? "\n" : "")),
  );
  if (text === marked) return marked;
  return text
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n[\s]*/g, "\n")
    .trim();
}

/** "AbstractMany attempts": sources glue the heading of the abstract to its first word. A word that only begins so stays whole. */
const HEADING =
  /^(?:(?:Abstract|Summary|ABSTRACT|SUMMARY)\s*\n\s*|Abstract(?=\p{Lu}|\d)|Summary(?=\p{Lu}|\d)|(?:ABSTRACT|SUMMARY)(?=\p{Lu}[\p{Ll}\s]|\d))/u;

/** An abstract as words, without its own heading. */
export const abstractText = (marked: string): string => plainText(marked).replace(HEADING, "");
