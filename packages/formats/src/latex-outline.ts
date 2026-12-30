/**
 * A small reader of LaTeX structure for the Manuscript view: the sectioning outline and the
 * `\title`. It is not a TeX parser. It strips comments, skips verbatim-like environments and
 * balances braces, which is all the outline needs.
 */

import { balanced } from "./latex-braces.js";
import { type Definition, definitionsOf, maskDefinitions } from "./latex-definitions.js";
import { readableLatex } from "./latex-text.js";

export interface OutlineItem {
  /** 0 `\part`, 1 `\chapter`, 2 `\section`, 3 `\subsection`, 4 `\subsubsection`. */
  readonly level: number;
  readonly title: string;
  /** 1-based. */
  readonly line: number;
}

const LEVELS = ["part", "chapter", "section", "subsection", "subsubsection"] as const;
const VERBATIM = /^\s*\\begin\{(verbatim\*?|lstlisting|minted|comment)\}/;
const HEADING =
  /\\(part|chapter|section|subsection|subsubsection)(?![A-Za-z@])\*?\s*(\[[^\]]*\])?\s*\{/y;

/** The line without its comment: a `%` starts one unless a backslash escapes it. */
function stripComment(line: string): string {
  for (let index = 0; index < line.length; index++) {
    if (line[index] === "\\") index++;
    else if (line[index] === "%") return line.slice(0, index);
  }
  return line;
}

/** A command of the person that prints a title: the level of it, and which of its arguments the title is. */
export interface OwnHeading {
  readonly level: number;
  readonly argument: number;
  /** LaTeX gives it a number. */
  readonly numbered: boolean;
}
export type OwnHeadings = ReadonlyMap<string, OwnHeading>;

const MADE =
  /\\(?:(part|chapter|section|subsection|subsubsection)(?![A-Za-z@])(\*?)\s*(?:\[[^\]]*\])?|addcontentsline\s*\{toc\}\s*\{(part|chapter|section|subsection|subsubsection)\})\s*\{[^{}#]*#(\d)[^{}#]*\}/;

/** The commands among these definitions that print a title, also through another of them. */
export function ownHeadings(
  definitions: readonly Pick<Definition, "name" | "body" | "optional">[],
  known: OwnHeadings = new Map(),
): OwnHeadings {
  const own = new Map(known);
  for (const { name, body, optional } of definitions) {
    const made = MADE.exec(body);
    if (made === null) continue;
    own.set(name, {
      level: LEVELS.indexOf((made[1] ?? made[3]) as (typeof LEVELS)[number]),
      argument: Number(made[4]) - (optional ? 1 : 0),
      numbered: made[1] !== undefined && made[2] === "",
    });
  }
  return own;
}

/** The argument of a command, counted from 1, from just after its name; optional ones are not counted. */
function argumentAt(line: string, from: number, which: number): string | undefined {
  let at = from;
  for (let n = 1; ; n++) {
    const open = /^\*?\s*(?:\[[^\]]*\]\s*)?\{/.exec(line.slice(at));
    if (open === null) return undefined;
    at += open[0].length;
    const value = balanced(line, at);
    if (n === which) return value;
    at += value.length + 1;
  }
}

/** A title of the document, and whether LaTeX numbers it. */
export interface Heading extends OutlineItem {
  readonly numbered: boolean;
}

/** The titles in order. `known` are the commands of the person defined in other files; those of the text itself are found here. */
export function headingsOf(text: string, known: OwnHeadings = new Map()): Heading[] {
  const own = ownHeadings(definitionsOf(text), known);
  const items: Heading[] = [];
  let verbatim: string | undefined;
  maskDefinitions(text)
    .split(/\r?\n/)
    .forEach((raw, index) => {
      if (verbatim !== undefined) {
        if (raw.includes(`\\end{${verbatim}}`)) verbatim = undefined;
        return;
      }
      const opened = VERBATIM.exec(raw)?.[1];
      if (opened !== undefined) {
        if (!raw.includes(`\\end{${opened}}`)) verbatim = opened;
        return;
      }
      const line = stripComment(raw);
      for (let at = line.indexOf("\\"); at >= 0; at = line.indexOf("\\", at + 2)) {
        const add = (level: number, title: string, numbered: boolean) =>
          items.push({ level, title: readableLatex(title), line: index + 1, numbered });
        HEADING.lastIndex = at;
        const found = HEADING.exec(line);
        const name = found?.[1];
        if (found !== null && name !== undefined) {
          add(
            LEVELS.indexOf(name as (typeof LEVELS)[number]),
            balanced(line, HEADING.lastIndex),
            !/^\\[a-z]+\*/.test(found[0]),
          );
          break;
        }
        const command = /^\\([A-Za-z@]+)/.exec(line.slice(at));
        const heading = own.get(command?.[1] ?? "");
        if (command === null || heading === undefined) continue;
        const title = argumentAt(line, at + command[0].length, heading.argument);
        if (title === undefined) continue;
        add(heading.level, title, heading.numbered);
        break;
      }
    });
  return items;
}

export function outlineOf(text: string): OutlineItem[] {
  return headingsOf(text).map(({ level, title, line }) => ({ level, title, line }));
}

/** The first `\title{…}`, comments dropped and line breaks read as spaces. */
export function titleOf(text: string): string | undefined {
  const clean = text.split(/\r?\n/).map(stripComment).join("\n");
  const found = /\\title\s*(?:\[[^\]]*\])?\s*\{/.exec(clean);
  if (found === null) return undefined;
  const title = readableLatex(balanced(clean, found.index + found[0].length));
  return title === "" ? undefined : title;
}
