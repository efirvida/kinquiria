/**
 * Notes in a manuscript (ADR-0063 decision 3 and its amendment on one model). `\kqnote{R-…}` of a free note is its own
 * words, and so is one on a cell, a file, a link or a passage of a file of the project: without words, it is what it
 * quotes; a link has its address too. Of an answer of the agent it is the quote, set apart, attributed to the agent and
 * said not to be evidence. A figure, a table and a passage of a source have their own macros.
 */
import { printedOf, type Reference } from "@kinquiria/core";

type Body =
  { readonly ok: true; readonly body: string } | { readonly ok: false; readonly reason: string };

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

/** A long address can be broken after each of its parts. */
const address = (url: string, asTex: (text: string) => string) =>
  url
    .split(/(?<=[/?&=])/)
    .map(asTex)
    .join("\\allowbreak{}");

/** The lines of a program, each on its own and where it begins. */
const linesAsTex = (code: string, asTex: (text: string) => string) =>
  `\\ttfamily ${code
    .replaceAll("\t", "    ")
    .split(/\r?\n/)
    .map((line) => `\\mbox{}${"~".repeat(/^ */.exec(line)?.[0].length ?? 0)}${asTex(line.trim())}`)
    .join("\\\\")}`;

/** The words of a note as they are printed: its own, or those that it quotes; and the address of a link. */
export function wordsPrinted(
  reference: Reference,
  words: string,
):
  | {
      readonly own: readonly string[];
      readonly quote?: string;
      readonly code?: true;
      readonly url?: string;
    }
  | undefined {
  const printed = printedOf(reference);
  if (printed === undefined) return undefined;
  const own = paragraphsOf(words);
  return {
    own,
    ...(own.length > 0 || printed.quote === undefined
      ? {}
      : { quote: printed.quote, ...(printed.code ? { code: true as const } : {}) }),
    ...(printed.url === undefined ? {} : { url: printed.url }),
  };
}

export function noteBody(
  reference: Reference,
  words: string,
  asTex: (text: string) => string,
): Body {
  const printed = wordsPrinted(reference, words);
  if (printed !== undefined) {
    const { own, quote, code, url } = printed;
    if (quote !== undefined) {
      const text = code
        ? linesAsTex(quote, asTex)
        : quote
            .split(/\n\s*\n/)
            .map(asTex)
            .join("\\par ");
      return { ok: true, body: `\\begin{quote}${text}\\end{quote}` };
    }
    const text = own.map(asTex).join("\\par ");
    if (url !== undefined)
      return {
        ok: true,
        body: text === "" ? address(url, asTex) : `${text} (${address(url, asTex)})`,
      };
    return text === "" ? { ok: false, reason: "the note has no words" } : { ok: true, body: text };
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
