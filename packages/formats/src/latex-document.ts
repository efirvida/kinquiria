/**
 * A manuscript as one text: the main file with the files it brings in where it brings them in, and what a reader reads of it
 * without its commands. Every position is one of the whole text, and `placeOf` says which file and line it is. No I/O.
 */
import { hasDocument, maskHidden, scanLatex } from "./latex-macros.js";

export interface DocumentPlace {
  readonly path: string;
  /** Offset in that file. */
  readonly offset: number;
  /** 1-based. */
  readonly line: number;
}
export interface LatexDocument {
  readonly text: string;
  /** The same length, with comments and verbatim as spaces. */
  readonly visible: string;
  placeOf(offset: number): DocumentPlace;
}

/** The main file and those it brings in, by project path; one that is not in `texts` is left out. */
export function joinDocument(root: string, texts: ReadonlyMap<string, string>): LatexDocument {
  const folder = root.slice(0, root.lastIndexOf("/") + 1);
  const pieces: { readonly at: number; readonly path: string; readonly from: number }[] = [];
  let text = "";
  const seen = new Set<string>();
  const visit = (path: string): void => {
    const own = texts.get(path);
    if (own === undefined || seen.has(path)) return;
    seen.add(path);
    let from = 0;
    const take = (to: number) => {
      pieces.push({ at: text.length, path, from });
      text += own.slice(from, to);
      from = to;
    };
    for (const { name, start, end } of scanLatex(own).inputs) {
      const brought = resolvePath(folder + name);
      const file = /\.[A-Za-z]+$/.test(brought) ? brought : `${brought}.tex`;
      if (!texts.has(file) || seen.has(file)) continue;
      take(start);
      visit(file);
      from = end;
    }
    take(own.length);
    if (!text.endsWith("\n")) text += "\n";
  };
  visit(root);
  return {
    text,
    visible: maskHidden(text),
    placeOf(offset) {
      const piece = pieces.findLast(({ at }) => at <= offset);
      if (piece === undefined) return { path: root, offset: 0, line: 1 };
      const own = texts.get(piece.path) as string;
      const at = Math.min(own.length, piece.from + offset - piece.at);
      return { path: piece.path, offset: at, line: own.slice(0, at).split("\n").length };
    },
  };
}

function resolvePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/"))
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  return parts.join("/");
}

/** A stretch of the document. */
export interface Span {
  readonly from: number;
  readonly to: number;
}
/** An environment: `from` and `to` are what is between its two ends. */
export interface EnvironmentSpan extends Span {
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

/** The environments with one of these names (a star counts as the same name), outermost only. */
export function environmentsOf(visible: string, names: readonly string[]): EnvironmentSpan[] {
  const found: EnvironmentSpan[] = [];
  const edge = new RegExp(`\\\\(begin|end)\\s*\\{(${names.join("|")})(\\*?)\\}`, "g");
  let open: { name: string; start: number; from: number; depth: number } | undefined;
  for (const match of visible.matchAll(edge)) {
    const name = match[2] as string;
    if (match[1] === "begin") {
      if (open === undefined)
        open = { name, start: match.index, from: match.index + match[0].length, depth: 0 };
      else if (open.name === name) open.depth++;
    } else if (open?.name === name) {
      if (open.depth > 0) open.depth--;
      else {
        const { start, from } = open;
        found.push({ name, start, from, to: match.index, end: match.index + match[0].length });
        open = undefined;
      }
    }
  }
  return found;
}

/** What is between the braces that open at `at`, braces inside it included. */
export function bracedAt(visible: string, at: number): Span | undefined {
  if (visible[at] !== "{") return undefined;
  let depth = 0;
  for (let i = at; i < visible.length; i++) {
    const c = visible[i];
    if (c === "\\") i++;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return { from: at + 1, to: i };
  }
  return undefined;
}

/** The argument of each use of a command: `\caption[short]{this}`. */
export function argumentsOf(
  visible: string,
  commands: readonly string[],
): (Span & { at: number })[] {
  const use = new RegExp(
    `\\\\(?:${commands.join("|")})(?![A-Za-z@])\\*?\\s*(?:\\[[^\\]]*\\]\\s*)*`,
    "g",
  );
  return [...visible.matchAll(use)].flatMap((match) => {
    const span = bracedAt(visible, match.index + match[0].length);
    return span === undefined ? [] : [{ ...span, at: match.index }];
  });
}

/** What is between `\begin{document}` and `\end{document}`; a file with neither is all body. */
export function bodyOf(visible: string): Span {
  if (!hasDocument(visible)) return { from: 0, to: visible.length };
  const [body] = environmentsOf(visible, ["document"]);
  if (body !== undefined) return { from: body.from, to: body.to };
  const begins = /\\begin\s*\{document\}/.exec(visible);
  return { from: begins ? begins.index + begins[0].length : 0, to: visible.length };
}

export interface SectionSpan extends Span {
  /** 0 `\part` to 4 `\subsubsection`; 5 for a `\paragraph`. */
  readonly level: number;
  readonly title: string;
  /** Where its command is; `from` is after its title, and `to` where the next section of its level or above begins. */
  readonly at: number;
}
const SECTIONS = ["part", "chapter", "section", "subsection", "subsubsection", "paragraph"];
export function sectionsOf(visible: string): SectionSpan[] {
  const body = bodyOf(visible);
  const found = argumentsOf(visible, SECTIONS)
    .filter(({ at }) => at >= body.from && at < body.to)
    .map(({ from, to, at }) => ({
      level: SECTIONS.indexOf(/^\\([a-z]+)/.exec(visible.slice(at))?.[1] ?? ""),
      title: visible.slice(from, to).replace(/\s+/g, " ").trim(),
      at,
      from: to + 1,
    }));
  return found.map((section, i) => ({
    ...section,
    to: found.slice(i + 1).find(({ level }) => level <= section.level)?.at ?? body.to,
  }));
}

/** The abstract: its environment, or the argument of `\abstract`. */
export function abstractOf(visible: string): Span | undefined {
  const [first] = environmentsOf(visible, ["abstract"]);
  return first ?? argumentsOf(visible, ["abstract"])[0];
}

const FORMULA =
  /\$\$[\s\S]*?\$\$|\$(?:\\[\s\S]|[^$\\])*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\\begin\s*\{(equation|align|gather|multline|eqnarray|flalign|alignat|math|displaymath)(\*?)\}[\s\S]*?\\end\s*\{\1\2\}/g;
/** Commands whose argument nobody reads as text. */
const UNREAD =
  /\\(?:label|(?:eq|page|auto|name|v|c|C|sub)?ref|url|includegraphics|vspace|hspace|begin|end|input|include|subfile|bibliography|bibliographystyle|addbibresource|usepackage|documentclass|kq[a-z]+|[A-Za-z]*cite[a-z]*)\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*\}/g;

/**
 * What is read of a text, in the same places: commands, keys and (unless `formulas`) formulas are spaces, and what a command
 * is given to print stays. With `formulas`, what is between dollars stays too, without its commands.
 */
export function proseOf(visible: string, { formulas = false } = {}): string {
  const blank = (match: string) => match.replace(/[^\n]/g, " ");
  // A unit or a sign that is written with a command is read: 40\,\% is 40 %.
  const kept = visible.replace(/\\([%&#_$])/g, " $1").replace(/\\[,;:! ]/g, "  ");
  return (formulas ? kept : kept.replace(FORMULA, blank))
    .replace(UNREAD, blank)
    .replace(/\\(?:[A-Za-z@]+\*?|[^A-Za-z@])/g, blank)
    .replace(/[{}~]/g, " ")
    .replace(formulas ? /\$/g : /(?!)/g, " ");
}

/** Words as a person counts them: what has a letter or a digit in it. */
export const countWords = (prose: string): number =>
  prose.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
