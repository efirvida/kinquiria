/**
 * A small reader of LaTeX structure for the Manuscript view: the sectioning outline and the
 * `\title`. It is not a TeX parser. It strips comments, skips verbatim-like environments and
 * balances braces, which is all the outline needs.
 */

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

/** The text from `start` (just after an opening brace) to its matching brace, or to the end. */
export function balanced(text: string, start: number): string {
  let depth = 1;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (char === "\\") index++;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return text.slice(start, index);
  }
  return text.slice(start);
}

export function outlineOf(text: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  let verbatim: string | undefined;
  text.split(/\r?\n/).forEach((raw, index) => {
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
      HEADING.lastIndex = at;
      const found = HEADING.exec(line);
      const name = found?.[1];
      if (found === null || name === undefined) continue;
      const title = balanced(line, HEADING.lastIndex).trim();
      items.push({
        level: LEVELS.indexOf(name as (typeof LEVELS)[number]),
        title,
        line: index + 1,
      });
      break;
    }
  });
  return items;
}

/** The first `\title{…}`, comments dropped and line breaks read as spaces. */
export function titleOf(text: string): string | undefined {
  const clean = text.split(/\r?\n/).map(stripComment).join("\n");
  const found = /\\title\s*(?:\[[^\]]*\])?\s*\{/.exec(clean);
  if (found === null) return undefined;
  const title = balanced(clean, found.index + found[0].length)
    .replace(/\\\\(\[[^\]]*\])?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return title === "" ? undefined : title;
}
