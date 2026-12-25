/**
 * A manuscript as it is read, not as it is typed (manuscript-history.html): its headings and paragraphs, with what another version
 * had marked where it was. A change that no paragraph shows (the preamble, the code of a table) is shown as it is written.
 */
import { changesBetween, type TextEdit } from "@kinquiria/formats";

export type Look = "code" | "ref";
export interface Seg {
  readonly text: string;
  readonly look?: Look;
  /** What the other version had here and this text has not, or the other way round; `n` counts the changes from 0. */
  readonly mark?: { readonly n: number; readonly kind: "ins" | "del" };
}
export interface Block {
  readonly kind: "title" | "authors" | "abstract" | "heading" | "text" | "item" | "code";
  readonly from: number;
  readonly segs: readonly Seg[];
}
interface Piece {
  readonly from: number;
  readonly to: number;
  /** Nothing when it is not seen: a comment, a label, a brace. */
  readonly show: string;
  readonly look?: Look;
}
interface Part {
  readonly kind: Block["kind"];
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

function piecesOf(text: string, from: number, to: number, names: Names): Piece[] {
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
const FLOATS = /^(?:figure|table|wrapfigure|sidewaystable|longtable)\*?$/;
const FLOWS =
  /^(?:document|itemize|enumerate|description|quote|quotation|center|flushleft|flushright)$/;
const STRUCTURE =
  /\\(?:part|chapter|(?:sub){0,2}section|paragraph)\*?(?:\[[^\]]*\])?\{|\\(title|author)(?:\[[^\]]*\])?\{|\\begin\{([^{}]+)\}|\\end\{[^{}]+\}|\\item\b|\n[ \t]*\n\s*/g;

function partsOf(text: string, names: Names): Part[] {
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
      if (FLOATS.test(env)) {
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

const readableText = (text: string, names: Names): string =>
  piecesOf(text, 0, text.length, names)
    .map(({ show }) => show)
    .join("");

/** `text` as it is read, with the `edits` that would make it the other version again. */
export function readable(
  text: string,
  edits: readonly TextEdit[] = [],
  names: Names = { value: () => undefined, source: () => undefined },
): Block[] {
  const placed = new Set<number>();
  const parts = partsOf(text, names);
  // Inside a command that is not seen: its paragraph would show half of the change.
  const unseen = new Set(
    edits.flatMap((edit, n) =>
      parts.some(({ pieces }) =>
        pieces.some(
          ({ from, to, show }) =>
            show === "" &&
            ((edit.from > from && edit.from < to) || (edit.to > from && edit.to < to)),
        ),
      )
        ? [n]
        : [],
    ),
  );
  const blocks: Block[] = parts.map(({ kind, from, to, pieces }) => {
    const segs: Seg[] = [];
    const removed = (upTo: number) => {
      edits.forEach((edit, n) => {
        if (placed.has(n) || unseen.has(n) || edit.from < from || edit.from > upTo) return;
        const shown = readableText(edit.text, names);
        const added = readableText(text.slice(edit.from, edit.to), names);
        // Only markup changed: the words are the same, and what is different is shown as written.
        if (shown.trim() === added.trim()) return;
        placed.add(n);
        if (shown.trim() !== "") segs.push({ text: shown, mark: { n, kind: "del" } });
      });
    };
    for (const { from: start, to: end, show, look } of pieces) {
      // A word is cut where a change begins or ends; what is shown in another way than it is written is one piece.
      const cuts = new Set([start, end]);
      if (show.length === end - start)
        for (const edit of edits)
          for (const cut of [edit.from, edit.to]) if (cut > start && cut < end) cuts.add(cut);
      const edges = [...cuts].sort((a, b) => a - b);
      edges.slice(0, -1).forEach((a, i) => {
        const b = edges[i + 1] as number;
        removed(a);
        const n = edits.findIndex((edit) => edit.from < b && edit.to > a);
        const part = edges.length === 2 ? show : show.slice(a - start, b - start);
        if (part === "") return;
        segs.push({
          text: part,
          ...(look === undefined ? {} : { look }),
          ...(n >= 0 && placed.has(n) ? { mark: { n, kind: "ins" as const } } : {}),
        });
      });
    }
    removed(to);
    return { kind, from, segs };
  });
  for (const [n, edit] of edits.entries()) {
    if (placed.has(n)) continue;
    const added = text.slice(edit.from, edit.to);
    if (edit.text.trim() === "" && added.trim() === "") continue;
    const after = blocks.findIndex(({ from }) => from > edit.from);
    const put = (kind: Block["kind"], segs: readonly Seg[]) =>
      blocks.splice(after < 0 ? blocks.length : after, 0, { kind, from: edit.from, segs });
    const prose = readableText(edit.text, names).trim();
    // A paragraph that is not there any more is read like the others.
    if (added.trim() === "" && prose !== "" && edit.from > text.indexOf("\\begin{document}")) {
      put("text", [{ text: prose, mark: { n, kind: "del" } }]);
      continue;
    }
    const segs: Seg[] = [];
    if (edit.text !== "") segs.push({ text: edit.text, look: "code", mark: { n, kind: "del" } });
    if (added !== "") segs.push({ text: added, look: "code", mark: { n, kind: "ins" } });
    put("code", segs);
  }
  return blocks;
}

/** What `then` had and `now` has not, as the edits of `now` that bring it back; spaces and empty lines alone are none. */
export const changesSince = (then: string, now: string): TextEdit[] =>
  changesBetween(now, then).filter(
    ({ from, to, text }) => `${now.slice(from, to)}${text}`.trim() !== "",
  );
