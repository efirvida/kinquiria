/**
 * A LaTeX text as it is read, not as it is typed: its headings, paragraphs and captions, each with the source it comes from.
 * The comparison of two versions draws it, and the notes of a printed page look for their words in it (ADR-0086).
 */
import { FLOATS } from "./latex-floats.js";

export type Look = "code" | "ref";
/** A stretch of the source and what a reader sees of it. */
export interface Piece {
  readonly from: number;
  readonly to: number;
  /** Nothing when it is not seen: a comment, a label, a brace. */
  readonly show: string;
  readonly look?: Look;
}
export interface Part {
  readonly kind: "title" | "authors" | "abstract" | "heading" | "text" | "item" | "code";
  readonly from: number;
  readonly to: number;
  readonly pieces: readonly Piece[];
}

/** Where the brace opened at `at` closes, or the end of the text. */
function closing(text: string, at: number): number {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const char = text[i];
    if (char === "\\") i++;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return i;
  }
  return text.length;
}

/** What the text shows for a linked value and for a source that is cited, by its key; without one, the key. */
export interface Names {
  value(name: string): string | undefined;
  source(key: string): string | undefined;
}
type Shown = Omit<Piece, "from" | "to">;

const INLINE: readonly [RegExp, (found: RegExpExecArray, names: Names) => Shown][] = [
  [
    /\\kqvalue\{([^{}]*)\}/y,
    ([, name = ""], names) => ({ show: names.value(name) ?? name, look: "ref" }),
  ],
  [/\s*\\and\b\s*/y, () => ({ show: ", " })],
  [/%[^\n]*\n?/y, () => ({ show: "" })],
  [
    /\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{([^{}]*)\}/y,
    ([, keys = ""], names) => ({
      show: `(${keys
        .split(",")
        .map((key) => names.source(key.trim()) ?? key.trim())
        .join("; ")})`,
      look: "ref",
    }),
  ],
  [/\\(?:label|bibliographystyle|bibliography|vspace|hspace)\*?\{[^{}]*\}/y, () => ({ show: "" })],
  [
    /\\(?:[a-zA-Z]*ref|kq[a-z]+)(?:\[[^\]]*\])?\{([^{}]*)\}/y,
    ([, name = ""]) => ({ show: name, look: "ref" }),
  ],
  [
    /\\(?:input|include|includegraphics)\s*(?:\[[^\]]*\])?\{([^{}]*)\}/y,
    ([, name = ""]) => ({ show: name, look: "code" }),
  ],
  [
    /\$\$[^$]*\$\$|\$[^$]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/y,
    ([all]) => ({ show: all, look: "code" }),
  ],
  [/\\([%&_#$ {}])/y, ([, char = ""]) => ({ show: char })],
  [/\\\\(?:\[[^\]]*\])?/y, () => ({ show: " " })],
  [
    /\\(?:text[a-z]+|emph|underline|mbox)\s*\{|\\(?:noindent|centering|maketitle|par|clearpage|newpage|small|footnotesize|item)\b\s*/y,
    () => ({ show: "" }),
  ],
  [/\\(?:begin|end)\{[^{}]*\}(?:\[[^\]]*\])?/y, () => ({ show: "" })],
  [/\\[a-zA-Z]+\*?/y, ([all]) => ({ show: all, look: "code" })],
  [/[{}]/y, () => ({ show: "" })],
  [/~/y, () => ({ show: "\u00a0" })],
  [/---/y, () => ({ show: "—" })],
  [/--/y, () => ({ show: "–" })],
  [/``/y, () => ({ show: "“" })],
  [/''/y, () => ({ show: "”" })],
  [/\s*\n\s*/y, () => ({ show: " " })],
];

/** The keys of the sources that are cited, each once. */
export const citedIn = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(/\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{([^{}]*)\}/g)].flatMap(
      ([, keys = ""]) => keys.split(",").map((key) => key.trim()),
    ),
  ),
];

export function piecesOf(text: string, from: number, to: number, names: Names): Piece[] {
  const pieces: Piece[] = [];
  let plain = from;
  const flush = (end: number) => {
    if (end > plain) pieces.push({ from: plain, to: end, show: text.slice(plain, end) });
  };
  let at = from;
  outer: while (at < to) {
    if (/[\\%$~`'{}\n\-\s]/.test(text[at] as string))
      for (const [pattern, make] of INLINE) {
        pattern.lastIndex = at;
        const found = pattern.exec(text);
        if (found === null) continue;
        flush(at);
        const end = Math.min(to, at + found[0].length);
        pieces.push({ from: at, to: end, ...make(found, names) });
        at = end;
        plain = at;
        continue outer;
      }
    at++;
  }
  flush(to);
  return pieces;
}

/** Blocks that are code to a reader; of a figure and a table their caption is read. */
const isFloat = (environment: string) => FLOATS[environment.replace(/\*$/, "")] !== undefined;
const FLOWS =
  /^(?:document|itemize|enumerate|description|quote|quotation|center|flushleft|flushright)$/;
const STRUCTURE =
  /\\(?:part|chapter|(?:sub){0,2}section|paragraph)\*?(?:\[[^\]]*\])?\{|\\(title|author)(?:\[[^\]]*\])?\{|\\begin\{([^{}]+)\}|\\end\{[^{}]+\}|\\item\b|\n[ \t]*\n\s*/g;

export const NO_NAMES: Names = { value: () => undefined, source: () => undefined };

/** What is read of a manuscript, in the order of its source: the title, the headings, the paragraphs and the captions. */
export function partsOf(text: string, names: Names = NO_NAMES): Part[] {
  const parts: Part[] = [];
  const begins = text.indexOf("\\begin{document}");
  let at = begins < 0 ? 0 : begins + "\\begin{document}".length;
  let kind: Part["kind"] = "text";
  const add = (as: Part["kind"], from: number, to: number, raw = false) => {
    const pieces = raw
      ? [{ from, to, show: text.slice(from, to), look: "code" as const }]
      : piecesOf(text, from, to, names);
    if (pieces.some(({ show }) => show.trim() !== "")) parts.push({ kind: as, from, to, pieces });
  };
  STRUCTURE.lastIndex = 0;
  for (let found = STRUCTURE.exec(text); found !== null; found = STRUCTURE.exec(text)) {
    const start = found.index;
    const [all, own, env] = found;
    const body = start >= at;
    // A comment hides what is after it, and before the text begins only the title and the authors are read.
    const line = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
    if (/(?<!\\)%/.test(line) && !all.startsWith("\n")) continue;
    if (!body && own === undefined) continue;
    if (body) add(kind, at, start);
    let next = start + all.length;
    kind = "text";
    if (own !== undefined || all.endsWith("{")) {
      const end = closing(text, next - 1);
      add(own === "title" ? "title" : own === "author" ? "authors" : "heading", next, end);
      next = end + 1;
    } else if (env === "abstract") {
      const name = text.indexOf("abstract", start);
      parts.push({
        kind: "abstract",
        from: name,
        to: name + 8,
        pieces: [{ from: name, to: name + 8, show: "Abstract" }],
      });
    } else if (env !== undefined && !FLOWS.test(env)) {
      const close = text.indexOf(`\\end{${env}}`, next);
      const end = close < 0 ? text.length : close;
      if (isFloat(env)) {
        const caption = text.slice(next, end).search(/\\caption(?:\[[^\]]*\])?\{/);
        if (caption >= 0) {
          const open = text.indexOf("{", next + caption);
          add("text", open + 1, closing(text, open));
        }
      } else add("code", next, end, true);
      next = Math.min(text.length, end + `\\end{${env}}`.length);
    } else if (all === "\\item") kind = "item";
    if (body) at = next;
    STRUCTURE.lastIndex = next;
  }
  add(kind, at, text.length);
  return parts.sort((a, b) => a.from - b.from);
}
