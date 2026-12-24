/**
 * Notes in a manuscript (ADR-0063 decision 3 and its amendment on one model). `\kqnote{R-…}` of a free note is its own
 * words. Of an answer of the agent it is the quote, set apart, attributed to the agent and said not to be evidence. Every
 * other type has its own macro, or none yet.
 */
import type { Reference } from "@kinquiria/core";

type Body =
  | { readonly ok: true; readonly body: string }
  | { readonly ok: false; readonly reason: string };

/** The words of a note as paragraphs: without its title, its pictures and the marks of Markdown. */
export function paragraphsOf(markdown: string): string[] {
  return markdown
    .replace(/^\s*#\s+.*(?:\n|$)/, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(
      /\[\[([^[\]|]*)(?:\|([^[\]]*))?\]\]/g,
      (_, target: string, alias?: string) => alias ?? target,
    )
    .replace(/\[([^[\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__|`)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/g, "$1")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter((paragraph) => paragraph !== "");
}

export function noteBody(
  reference: Reference,
  words: string,
  asTex: (text: string) => string,
): Body {
  if (reference.type === "note") {
    const paragraphs = paragraphsOf(words);
    return paragraphs.length === 0
      ? { ok: false, reason: "the note has no words" }
      : { ok: true, body: paragraphs.map(asTex).join("\\par ") };
  }
  if (reference.type !== "answer")
    return { ok: false, reason: `this reference is a ${reference.type}, not a note` };
  const quote = reference.anchor.quote?.exact.trim() ?? "";
  return quote === ""
    ? { ok: false, reason: "the note quotes no words of the answer" }
    : {
        ok: true,
        body: `\\begin{quote}${asTex(quote)}\\par (An answer of the agent. It is not evidence.)\\end{quote}`,
      };
}
