/**
 * The one grammar of the LaTeX a manuscript's references live in (ADR-0068 decision 3, M4a): what LaTeX does not
 * read (comments, verbatim, `\verb`), the files a manuscript brings in (`\input`, `\include`, `\subfile`), the
 * citation commands of natbib and biblatex, and the `kq` macros that name a reference of the project.
 *
 * It is not a TeX parser. The build's scan, the editor's completion and anything that later draws a pill over a
 * macro read the text through this module, so that what the editor inserts is what the build resolves. Positions
 * are offsets into the text as given, with 1-based lines and columns. No Node I/O.
 */

/** The macros that name a reference of the project, and the shape of their arguments (ADR-0068 decision 3). */
export const KQ_MACROS = {
  /** `\kqcite[note]{R-xxxxxxxx}`: a passage of a library source. */
  kqcite: { optional: true },
  /** `\kqfigure[includegraphics options]{R-xxxxxxxx}`: a kept figure. */
  kqfigure: { optional: true },
  /** `\kqtable{R-xxxxxxxx}`: a kept table. */
  kqtable: { optional: false },
  /** `\kqcaption{R-xxxxxxxx}`: the reference's title, for use inside the person's own `\caption{}`. */
  kqcaption: { optional: false },
  /** `\kqvalue{<entity>/<field>}`: one admitted scalar of the ledger. */
  kqvalue: { optional: false },
} as const satisfies Record<string, { readonly optional: boolean }>;
export type KqMacroName = keyof typeof KQ_MACROS;

const VERBATIM_ENVIRONMENTS = new Set([
  "verbatim",
  "verbatim*",
  "Verbatim",
  "Verbatim*",
  "lstlisting",
  "minted",
  "comment",
  "alltt",
]);

const CITE_NAME =
  "(?:[Cc]ite(?:[pt]|alp|alt|author|year|yearpar|num|title|url|date)?|[Pp]arencite|[Tt]extcite|[Aa]utocite|[Ff]ootcite|[Ff]ootcitetext|[Ss]martcite|[Ss]upercite|[Ff]ullcite|nocite)";
const CITE_ARGS = "\\*?(?:\\s*\\[[^\\]]*\\]){0,2}\\s*\\{";
const CITE = new RegExp(`\\\\(${CITE_NAME})${CITE_ARGS}([^{}]*)\\}`, "g");
/** The same command with its brace still open at the end of the text: where a citation list opens. */
const OPEN_CITE = new RegExp(`\\\\${CITE_NAME}${CITE_ARGS}([^{}]*)$`);
/** `\bibliography{a,b}` (names without `.bib`) and the biblatex resource commands (names with it). */
const BIBLIOGRAPHY =
  /\\(bibliography|addbibresource|addglobalbib|addsectionbib)\*?(?:\s*\[[^\]]*\])?\s*\{([^{}]*)\}/g;
const INPUT = /\\(input|include|subfile)\s*\{([^{}]*)\}/g;
const KQ_NAME = new RegExp(`\\\\(${Object.keys(KQ_MACROS).join("|")})(?![A-Za-z@])`, "g");

/**
 * The text with what LaTeX does not read turned into spaces. Offsets, line breaks and the length are kept, so a
 * position found in the result is a position in the original.
 */
export function maskHidden(text: string): string {
  const out: string[] = [];
  const blank = (from: number, to: number) => {
    for (let at = from; at < to; at++) out.push(text[at] === "\n" ? "\n" : " ");
  };
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text[i] as string;
    if (c === "%") {
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? n : end;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c !== "\\") {
      out.push(c);
      i++;
      continue;
    }
    // `\verb|…|`, `\verb*|…|`, `\lstinline|…|` and `\lstinline{…}`, `\mintinline{lang}|…|`.
    const inline = /^\\(?:verb\*?|lstinline(?:\[[^\]]*\])?|mintinline\{[^}]*\})(?![A-Za-z])/.exec(
      text.slice(i, i + 80),
    );
    if (inline) {
      const at = i + inline[0].length;
      const open = text[at];
      if (open !== undefined && open !== "\n" && open !== " ") {
        const close = open === "{" ? "}" : open;
        const end = text.indexOf(close, at + 1);
        const lineEnd = text.indexOf("\n", at + 1);
        if (end !== -1 && (lineEnd === -1 || end < lineEnd)) {
          blank(i, end + 1);
          i = end + 1;
          continue;
        }
      }
    }
    const begin = /^\\begin\s*\{([^}]*)\}/.exec(text.slice(i, i + 80));
    if (begin && VERBATIM_ENVIRONMENTS.has(begin[1] as string)) {
      const closing = `\\end{${begin[1]}}`;
      const end = text.indexOf(closing, i + begin[0].length);
      const stop = end === -1 ? n : end + closing.length;
      blank(i, stop);
      i = stop;
      continue;
    }
    // Any other control sequence: the backslash and the character after it (so `\%` is not a comment).
    out.push(text.slice(i, i + 2));
    i += 2;
  }
  return out.join("");
}

interface Where {
  /** Offset of the command's backslash. */
  readonly start: number;
  /** Offset just after the command's last character. */
  readonly end: number;
  /** 1-based. */
  readonly line: number;
  /** 1-based. */
  readonly column: number;
}

export interface CiteUse extends Where {
  /** The command's name without the backslash and the star: `citep`. */
  readonly command: string;
  /** Its keys in order, trimmed, empty ones dropped; `*` of `\nocite{*}` is among them. */
  readonly keys: readonly string[];
}

export interface InputUse extends Where {
  readonly command: "input" | "include" | "subfile";
  /** The name as written, trimmed. */
  readonly name: string;
}

export interface BibliographyUse extends Where {
  readonly command: "bibliography" | "addbibresource" | "addglobalbib" | "addsectionbib";
  /** The database files it names, as the file LaTeX reads: `refs` of `\bibliography` becomes `refs.bib`. */
  readonly files: readonly string[];
}

export interface KqUse extends Where {
  readonly macro: KqMacroName;
  /** The text between `[` and `]`, as written. */
  readonly optional?: string;
  /** The text between the braces, trimmed. */
  readonly argument: string;
  /** Offsets of the argument's trimmed text. */
  readonly argumentStart: number;
  readonly argumentEnd: number;
}

/** A `kq` macro with no braced argument, or with an optional argument its macro does not take. */
export interface MalformedKqUse extends Where {
  readonly macro: KqMacroName;
}

export interface LatexScan {
  readonly cites: readonly CiteUse[];
  readonly inputs: readonly InputUse[];
  /** The bibliography commands: which `.bib` files the document reads. */
  readonly bibliographies: readonly BibliographyUse[];
  readonly macros: readonly KqUse[];
  readonly malformed: readonly MalformedKqUse[];
  /** The citation keys, each once, in order of appearance. `*` of `\nocite{*}` is not among them. */
  readonly keys: readonly string[];
  readonly nociteAll: boolean;
}

/** Offsets of the first character of every line. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return starts;
}

function locator(text: string): (start: number, end: number) => Where {
  const starts = lineStarts(text);
  return (start, end) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((starts[mid] as number) <= start) low = mid;
      else high = mid - 1;
    }
    return { start, end, line: low + 1, column: start - (starts[low] as number) + 1 };
  };
}

/** The `[…]` that opens at `at` (braces inside it nest), as its text and the offset after the `]`. */
function bracketed(text: string, at: number): { text: string; after: number } | undefined {
  let depth = 0;
  for (let i = at + 1; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === "]" && depth <= 0) return { text: text.slice(at + 1, i), after: i + 1 };
    else if (c === "\n" && text[i + 1] === "\n") return undefined;
  }
  return undefined;
}

export function scanLatex(text: string): LatexScan {
  const visible = maskHidden(text);
  const where = locator(text);
  const cites: CiteUse[] = [];
  const keys: string[] = [];
  let nociteAll = false;
  for (const match of visible.matchAll(CITE)) {
    const start = match.index as number;
    const command = match[1] as string;
    const held: string[] = [];
    for (const raw of (match[2] as string).split(",")) {
      const key = raw.trim();
      if (key === "") continue;
      held.push(key);
      if (key === "*") {
        if (command === "nocite") nociteAll = true;
      } else if (!keys.includes(key)) keys.push(key);
    }
    cites.push({ ...where(start, start + match[0].length), command, keys: held });
  }
  const inputs: InputUse[] = [];
  for (const match of visible.matchAll(INPUT)) {
    const name = (match[2] as string).trim();
    if (name === "") continue;
    const start = match.index as number;
    inputs.push({
      ...where(start, start + match[0].length),
      command: match[1] as InputUse["command"],
      name,
    });
  }
  const bibliographies: BibliographyUse[] = [];
  for (const match of visible.matchAll(BIBLIOGRAPHY)) {
    const command = match[1] as BibliographyUse["command"];
    const files = (match[2] as string)
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name !== "")
      .map((name) => (/\.bib$/i.test(name) ? name : `${name}.bib`));
    const start = match.index as number;
    bibliographies.push({ ...where(start, start + match[0].length), command, files });
  }
  const macros: KqUse[] = [];
  const malformed: MalformedKqUse[] = [];
  for (const match of visible.matchAll(KQ_NAME)) {
    const start = match.index as number;
    const macro = match[1] as KqMacroName;
    let at = start + match[0].length;
    const skip = () => {
      while (at < visible.length && /\s/.test(visible[at] as string)) at++;
    };
    skip();
    let optional: string | undefined;
    let bad = false;
    if (visible[at] === "[") {
      const found = bracketed(visible, at);
      if (found === undefined || !KQ_MACROS[macro].optional) bad = true;
      else {
        optional = text.slice(at + 1, found.after - 1);
        at = found.after;
        skip();
      }
    }
    const argument = bad ? null : /^\{([^{}]*)\}/.exec(visible.slice(at));
    if (argument === null || argument === undefined) {
      malformed.push({ ...where(start, start + match[0].length), macro });
      continue;
    }
    const raw = argument[1] as string;
    const lead = raw.length - raw.trimStart().length;
    const argumentStart = at + 1 + lead;
    macros.push({
      ...where(start, at + argument[0].length),
      macro,
      ...(optional === undefined ? {} : { optional }),
      argument: raw.trim(),
      argumentStart,
      argumentEnd: argumentStart + raw.trim().length,
    });
  }
  return { cites, inputs, bibliographies, macros, malformed, keys, nociteAll };
}

/**
 * Where a citation list opens in the editor: the text of the line before the caret ends inside the brace of a cite
 * command. `from` is where the key being typed starts in that text (after the last comma and the spaces after it),
 * `query` what has been typed of it. A closed brace, another command or a `%` comment keeps the list closed.
 */
export function openCitation(before: string): { from: number; query: string } | undefined {
  const visible = maskHidden(before);
  const found = OPEN_CITE.exec(visible);
  if (found === null) return undefined;
  const inside = found[1] ?? "";
  const start = before.length - inside.length;
  // A comment that begins after the brace hides what was typed: the list stays closed.
  if (visible.slice(start) !== before.slice(start)) return undefined;
  const typed = inside.slice(inside.lastIndexOf(",") + 1);
  const query = typed.trimStart();
  return { from: before.length - query.length, query };
}
