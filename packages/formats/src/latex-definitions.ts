/** The commands that a document defines for itself: what is in them is not in the document until they are used. */
import { balanced } from "./latex-braces.js";
import { maskHidden } from "./latex-macros.js";

export interface Definition {
  /** Without its backslash. */
  readonly name: string;
  readonly body: string;
  /** Its first argument may be left out, and is written between brackets. */
  readonly optional: boolean;
  /** From the backslash of the defining command to just after the last brace. */
  readonly from: number;
  readonly to: number;
}

const DEFINES =
  /\\(?:((?:new|renew|provide)command|DeclareRobustCommand)\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[\d\]\s*)?(\[[^\]]*\]\s*)?|(?:New|Renew|Provide|Declare)DocumentCommand\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}\s*|[gex]?def\s*\\([A-Za-z@]+)[^{}\n]*|(?:re)?newenvironment\*?\s*\{([^{}]*)\}\s*(?:\[\d\]\s*)?(?:\[[^\]]*\]\s*)?)(?=\{)/g;

export function definitionsOf(source: string): Definition[] {
  // One in a comment defines nothing, and its open brace would reach the end of the file.
  const text = maskHidden(source);
  const found: Definition[] = [];
  let past = 0;
  for (const match of text.matchAll(DEFINES)) {
    // A definition inside another one is the other's.
    if (match.index < past) continue;
    const open = match.index + match[0].length + 1;
    let body = balanced(text, open);
    let to = Math.min(text.length, open + body.length + 1);
    const environment = match[8];
    if (environment !== undefined) {
      const next = /^\s*\{/.exec(text.slice(to));
      if (next !== null) {
        const end = balanced(text, to + next[0].length);
        to = Math.min(text.length, to + next[0].length + end.length + 1);
        body += end;
      }
    }
    past = to;
    const name = match[2] ?? match[3] ?? match[5] ?? match[6] ?? match[7] ?? environment ?? "";
    found.push({ name, body, optional: match[4] !== undefined, from: match.index, to });
  }
  return found;
}

/** The text with those definitions turned into spaces: offsets and line breaks are kept. */
export function maskDefinitions(text: string): string {
  const out: string[] = [];
  let at = 0;
  for (const { from, to } of definitionsOf(text)) {
    out.push(text.slice(at, from), text.slice(from, to).replace(/[^\n]/g, " "));
    at = to;
  }
  return out.length === 0 ? text : out.join("") + text.slice(at);
}
