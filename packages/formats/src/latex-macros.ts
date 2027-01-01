/**
 * The one grammar of the LaTeX a manuscript's references live in (ADR-0068 decision 3, M4a): what LaTeX does not
 * read (comments, verbatim, `\verb`), the files a manuscript brings in (`\input`, `\include`, `\subfile`), the
 * citation commands of natbib and biblatex, and the `kq` macros that name a reference of the project.
 *
 * It is not a TeX parser. The build's scan, the editor's completion and anything that later draws a pill over a
 * macro read the text through this module, so that what the editor inserts is what the build resolves. Positions
 * are offsets into the text as given, with 1-based lines and columns. No Node I/O.
 */
import { besideWords, type Spread, texUnit } from "./table-beside.js";
import { shownNumber } from "./table-number.js";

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
  /** `\kqnote{R-xxxxxxxx}`: the words of a note, or a quoted answer of the agent (ADR-0063 decision 3). */
  kqnote: { optional: false },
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

/** A stretch of the text that LaTeX does not read as text: a `%` comment up to its line break, or something printed as it is. */
interface Hidden {
  readonly kind: "comment" | "verbatim";
  readonly from: number;
  readonly to: number;
}

/** The comments and the verbatim parts of a text, in order. */
function hiddenIn(text: string): Hidden[] {
  const found: Hidden[] = [];
  const n = text.length;
  let i = 0;
  const hide = (kind: Hidden["kind"], to: number) => {
    found.push({ kind, from: i, to });
    i = to;
  };
  while (i < n) {
    const c = text[i] as string;
    if (c === "%") {
      const end = text.indexOf("\n", i);
      hide("comment", end === -1 ? n : end);
      continue;
    }
    if (c !== "\\") {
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
          hide("verbatim", end + 1);
          continue;
        }
      }
    }
    const begin = /^\\begin\s*\{([^}]*)\}/.exec(text.slice(i, i + 80));
    if (begin && VERBATIM_ENVIRONMENTS.has(begin[1] as string)) {
      const closing = `\\end{${begin[1]}}`;
      const end = text.indexOf(closing, i + begin[0].length);
      hide("verbatim", end === -1 ? n : end + closing.length);
      continue;
    }
    // Any other control sequence: the backslash and the character after it (so `\%` is not a comment).
    i += 2;
  }
  return found;
}

/**
 * The text with what LaTeX does not read turned into spaces. Offsets, line breaks and the length are kept, so a
 * position found in the result is a position in the original.
 */
export function maskHidden(text: string): string {
  const out: string[] = [];
  let at = 0;
  for (const { from, to } of hiddenIn(text)) {
    out.push(text.slice(at, from), text.slice(from, to).replace(/[^\n]/g, " "));
    at = to;
  }
  return out.join("") + text.slice(at);
}

/**
 * The text with no comments, which prints the same: a line that is only a comment goes whole, and one after text leaves its
 * `%`, because it also hides the line break. The line that names the engine (`% !TEX program`) stays: a build reads it.
 */
export function withoutComments(text: string): string {
  const out: string[] = [];
  let at = 0;
  for (const { kind, from, to } of hiddenIn(text)) {
    if (kind !== "comment" || /^%\s*!\s*TEX\s+(?:TS-)?program\b/i.test(text.slice(from, to)))
      continue;
    const line = text.lastIndexOf("\n", from - 1) + 1;
    if (line >= at && text.slice(line, from).trim() === "") {
      out.push(text.slice(at, line));
      at = Math.min(to + 1, text.length);
    } else {
      out.push(text.slice(at, from + 1));
      at = to;
    }
  }
  return out.join("") + text.slice(at);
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

/** What an argument may hold for the scanner to read it back as written: no brace, no comment, no line break, no escape. */
const WRITABLE = /^[^{}%\\\r\n]+$/;

/**
 * One `kq` macro as the editor writes it: `\macro{argument}` or `\macro[optional]{argument}`. The same grammar the scanner
 * reads (ADR-0068 decision 3), so that what is written is what the build resolves. The argument is what is between the braces
 * (an id, or `<entity>/<field>`); the optional argument may hold balanced braces (a `]` only inside them) but no `%`, no line break and
 * no unbalanced brace, and only a macro that takes one. Anything that could not be read back is refused with a `RangeError`.
 */
export function writeMacro(macro: KqMacroName, argument: string, optional?: string): string {
  if (!WRITABLE.test(argument) || argument !== argument.trim())
    throw new RangeError(`\\${macro}: the argument cannot be written so that it is read back`);
  if (optional === undefined) return `\\${macro}{${argument}}`;
  if (!KQ_MACROS[macro].optional) throw new RangeError(`\\${macro} takes no optional argument`);
  if (/[%\r\n]/.test(optional) || !balanced(optional))
    throw new RangeError(
      `\\${macro}: the optional argument cannot be written so that it is read back`,
    );
  return `\\${macro}[${optional}]{${argument}}`;
}

/**
 * The optional argument ends at the first `]` outside braces, as the scanner reads it (and LaTeX does): braces close in order,
 * a `]` is only inside braces, and the text does not end in a backslash that would escape the closing bracket.
 */
function balanced(text: string): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "\\") {
      if (++i >= text.length) return false;
    } else if (char === "{") depth++;
    else if (char === "}") depth--;
    else if (char === "]" && depth <= 0) return false;
    if (depth < 0) return false;
  }
  return depth === 0;
}

export interface ValueBeside {
  /** As the person writes it: "MPa". */
  readonly unit?: string;
  readonly spread?: Spread;
  /** There is an interval, `low` to `high`; its level when the table says it. */
  readonly interval?: { readonly level?: string };
  readonly n?: true;
  /** The language of the manuscript. */
  readonly language?: string | undefined;
}

/** How the same words are written in TeX, and in a window that shows them. */
const TEX = { space: "~", plusMinus: "$\\pm$", percent: "\\%", n: "$n$", unit: texUnit };
const SHOWN: typeof TEX = {
  space: " ",
  plusMinus: "±",
  percent: "%",
  n: "n",
  unit: (unit) => unit.trim(),
};

/** "41.7~MPa (SE~0.9, $n$~=~16)": what comes after a number. `number` writes each of the others. */
function besideText(
  { unit = "", spread, interval, n, language }: ValueBeside,
  number: (field: "uncertainty" | "low" | "high" | "n") => string,
  style: typeof TEX,
): string {
  const words = besideWords(language);
  const { space } = style;
  const inside = [
    ...(spread === "se" || spread === "sd"
      ? [`${words[spread]}${space}${number("uncertainty")}`]
      : []),
    ...(interval === undefined
      ? []
      : [
          `${words.interval(interval.level, style.percent)} ${number("low")} ${words.to} ${number("high")}`,
        ]),
    ...(n === undefined ? [] : [`${style.n}${space}=${space}${number("n")}`]),
  ];
  return [
    spread === "±" ? `${space}${style.plusMinus}${space}${number("uncertainty")}` : "",
    unit.trim() === "" ? "" : `${space}${style.unit(unit)}`,
    inside.length === 0 ? "" : ` (${inside.join(", ")})`,
  ].join("");
}

/** What comes after a number, as a window shows it. */
export const shownBeside = (
  beside: ValueBeside,
  numbers: Partial<Readonly<Record<"uncertainty" | "low" | "high" | "n", string>>>,
): string => besideText(beside, (field) => shownNumber(numbers[field] ?? ""), SHOWN);

/** What a picker inserts at the cursor, by the kind of reference. */
export type Insertion =
  | {
      readonly kind: "figure";
      readonly id: string;
      readonly width?: string;
      /** The words of the caption, in the place of the title that the project keeps. */
      readonly caption?: string;
    }
  | {
      readonly kind: "table";
      readonly id: string;
      readonly caption?: string;
      /** TeX after the caption: whose numbers these are, when they were read from a figure (ADR-0082). */
      readonly credit?: string;
    }
  | {
      readonly kind: "value";
      readonly entity: string;
      readonly field: string;
      /** What its table says of it, after the number: each is a field of the same record (ADR-0095). */
      readonly beside?: ValueBeside;
      /** TeX after the number: whose it is, when it was read from a figure (ADR-0084 decision 7). */
      readonly credit?: string;
    }
  | { readonly kind: "passage"; readonly id: string; readonly note?: string };

/** The default width of an inserted figure, as the mockup draws it. */
export const FIGURE_WIDTH = "width=.9\\linewidth";

/** The text a picker inserts: the environment and its label for a figure and a table, the macro alone for the others. */
export function writeInsertion(what: Insertion): string {
  switch (what.kind) {
    case "figure":
      return [
        "\\begin{figure}[t]",
        "  \\centering",
        `  ${writeMacro("kqfigure", what.id, what.width ?? FIGURE_WIDTH)}`,
        `  \\caption{${what.caption ?? writeMacro("kqcaption", what.id)}}\\label{fig:${what.id}}`,
        "\\end{figure}",
      ].join("\n");
    case "table":
      return [
        "\\begin{table}[t]",
        "  \\centering",
        `  \\caption{${what.caption ?? writeMacro("kqcaption", what.id)}${what.credit === undefined ? "" : `, ${what.credit}`}}\\label{tab:${what.id}}`,
        `  ${writeMacro("kqtable", what.id)}`,
        "\\end{table}",
      ].join("\n");
    case "value":
      if (what.entity === "" || what.field === "")
        throw new RangeError("\\kqvalue: an entity and a field are needed");
      return [
        writeMacro("kqvalue", `${what.entity}/${what.field}`),
        what.beside === undefined
          ? ""
          : besideText(
              what.beside,
              (field) => writeMacro("kqvalue", `${what.entity}/${field}`),
              TEX,
            ),
        what.credit === undefined ? "" : ` (${what.credit})`,
      ].join("");
    case "passage":
      return writeMacro("kqcite", what.id, what.note);
  }
}

/**
 * Where what `writeInsertion` wrote with a number ends: after the `\\kqvalue` at `end` come the other numbers of the same record
 * (`/uncertainty`, `/low`, `/high`, `/n`; ADR-0095 decision 3), its unit and the credit of an estimate. What is of another
 * record, or was written by the person, is not of it.
 */
export function writtenValueEnd(
  text: string,
  end: number,
  entity: string,
  said: { readonly unit?: string | undefined; readonly credit?: string | undefined } = {},
): number {
  const of = (field: string) => writeMacro("kqvalue", `${entity}/${field}`);
  let at = end;
  const take = (words: string): void => {
    if (words !== "" && text.startsWith(words, at)) at += words.length;
  };
  take(`${TEX.space}${TEX.plusMinus}${TEX.space}${of("uncertainty")}`);
  if (said.unit !== undefined && said.unit.trim() !== "")
    take(`${TEX.space}${TEX.unit(said.unit)}`);
  const inside = /^ \(([^()]*)\)/.exec(text.slice(at));
  if (
    inside !== null &&
    ["uncertainty", "low", "high", "n"].some((field) => inside[1]?.includes(of(field)))
  )
    at += inside[0].length;
  if (said.credit !== undefined) take(` (${said.credit})`);
  return at;
}

/** The line that defines the `kq` macros: the build writes the file it names (ADR-0068 decision 4). */
export const DEFINITIONS_INPUT = "\\input{kq-generated/references}";

/** Whether the text inputs the definitions (as the build's scan reads it: `./` and `.tex` do not matter). */
export function inputsDefinitions(text: string): boolean {
  return scanLatex(text).inputs.some(
    (input) => input.name.replace(/^\.\//, "").replace(/\.tex$/, "") === "kq-generated/references",
  );
}

/** Whether the text holds the `\begin{document}` a preamble ends at (not in a comment or verbatim). */
export function hasDocument(text: string): boolean {
  return /\\begin\s*\{document\}/.test(maskHidden(text));
}

/**
 * The 1-based line that something put in from elsewhere goes before, when the caret is where nothing is printed: in the preamble, or
 * after the document. It is the end of the text, before its references. `undefined` when the caret can stay where it is.
 */
export function lineForBlock(text: string, caret: number): number | undefined {
  const seen = maskHidden(text);
  const start = /\\begin\s*\{document\}/.exec(seen);
  if (start === null) return undefined;
  const body = start.index + start[0].length;
  const rest = seen.slice(body);
  const lineAt = (offset: number) => text.slice(0, offset).split("\n").length;
  const end = rest.search(/\\end\s*\{document\}/);
  if (caret >= body && (end < 0 || caret <= body + end)) return undefined;
  const last = rest.search(
    /\\(?:bibliography(?:style)?\s*\{|printbibliography|begin\s*\{thebibliography\}|end\s*\{document\})/,
  );
  return lineAt(last < 0 ? text.length : body + last);
}

const PACKAGE = /\\usepackage\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}/g;
const CLASS = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}/;

/**
 * Where the definitions line goes: after the last `\usepackage` of the preamble (else after `\documentclass`), before
 * `\begin{document}`. `offset` is where the line break before the new line is inserted, `line` the 1-based line the new line
 * will have. `undefined` for a file with no `\begin{document}` or no `\documentclass`: a part of a manuscript has no preamble,
 * and nothing is guessed.
 */
export function definitionsPlace(text: string): { offset: number; line: number } | undefined {
  const visible = maskHidden(text);
  const begin = /\\begin\s*\{document\}/.exec(visible);
  if (begin === null) return undefined;
  const preamble = visible.slice(0, begin.index);
  let end: number | undefined;
  for (const match of preamble.matchAll(PACKAGE)) end = (match.index as number) + match[0].length;
  if (end === undefined) {
    const head = CLASS.exec(preamble);
    if (head === null) return undefined;
    end = head.index + head[0].length;
  }
  return { offset: end, line: text.slice(0, end).split("\n").length + 1 };
}

/**
 * Where a `kq` macro's argument is being typed: the text of the line before the caret ends inside the open brace of
 * `\kqfigure{`, `\kqtable{`, `\kqcaption{`, `\kqvalue{` or `\kqcite{` (with its optional argument closed, when it has one).
 * `from` is where the argument starts in that text and `query` what has been typed of it. A closed brace, another command or
 * a `%` comment keeps it closed. The completion lists the references of the macro's type.
 */
export function openKqMacro(
  before: string,
): { macro: KqMacroName; from: number; query: string } | undefined {
  const visible = maskHidden(before);
  const found = OPEN_KQ.exec(visible);
  if (found === null) return undefined;
  const inside = found[2] ?? "";
  const start = before.length - inside.length;
  if (visible.slice(start) !== before.slice(start)) return undefined;
  return { macro: found[1] as KqMacroName, from: start, query: inside.trimStart() };
}
const OPEN_KQ = new RegExp(
  `\\\\(${Object.keys(KQ_MACROS).join("|")})(?![A-Za-z@])(?:\\s*\\[[^\\]]*\\])?\\s*\\{([^{}]*)$`,
);
