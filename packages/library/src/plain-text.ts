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

export function plainText(marked: string): string {
  const text = decodeEntities(
    marked.replace(MARK, (_mark, name: string) => (APART.test(name) ? "\n" : "")),
  );
  if (text === marked) return marked;
  return text
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n[\s]*/g, "\n")
    .trim();
}
