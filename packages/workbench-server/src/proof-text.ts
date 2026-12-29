/**
 * What the text of a file of proofs says without Lean (ADR-0085): the theorems it declares, the mark of each one, and whether
 * what the last check found still holds in the text as it is now.
 */
import { refusal } from "./errors.js";
import type { CheckedTheorem, LeanCheck } from "./lean-check.js";
import type { ProofMessage, ProofTheorem } from "./proofs-methods.js";
import { lineStarts, offsetOf, type Position } from "./text-places.js";

export interface Range {
  readonly start: Position;
  readonly end: Position;
}
export interface Diagnostic {
  readonly range: Range;
  readonly severity?: number;
  readonly message: string;
}
export interface LeanSymbol {
  readonly name: string;
  readonly kind: number;
  readonly range: Range;
  readonly selectionRange: Range;
  readonly children?: readonly LeanSymbol[];
}

/**
 * The page that documents a name of Lean or of Mathlib, from what Lean says of it: its whole name first, and at the end the
 * module that has it. Mathlib comes compiled, with no text of its own to open.
 */
export function pageOf(said: string): string | undefined {
  const name = /^```lean\n([^\s:({[]+?)(?:\.\{[^}]*\})?[\s:]/.exec(said)?.[1];
  const module = /\*import ([\p{L}\p{N}_.]+)\*\s*$/u.exec(said)?.[1];
  if (
    name === undefined ||
    module === undefined ||
    !/^(?:Mathlib|Init|Std|Lean|Batteries)\b/.test(module)
  )
    return undefined;
  const path = module.split(".").map(encodeURIComponent).join("/");
  return `https://leanprover-community.github.io/mathlib4_docs/${path}.html#${encodeURIComponent(name)}`;
}

/** What is kept of a check. The text is kept whole: it is what the marks are about. */
export interface Kept {
  readonly path: string;
  readonly at: string;
  readonly lean: string;
  readonly text: string;
  readonly result: LeanCheck;
}

export interface Declared {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly line: number;
}

/** The text with its comments and strings blank, every other character where it was. */
export function withoutComments(text: string): string {
  let out = "";
  let at = 0;
  const blank = (to: number) => {
    out += text.slice(at, to).replace(/[^\n]/g, " ");
    at = to;
  };
  while (at < text.length) {
    const two = text.slice(at, at + 2);
    if (two === "--") {
      const end = text.indexOf("\n", at);
      blank(end === -1 ? text.length : end);
    } else if (two === "/-") {
      // They go one inside another.
      let depth = 1;
      let to = at + 2;
      while (to < text.length && depth > 0) {
        const next = text.slice(to, to + 2);
        if (next === "/-") depth++;
        if (next === "-/") depth--;
        to += next === "/-" || next === "-/" ? 2 : 1;
      }
      blank(to);
    } else if (text[at] === '"') {
      let to = at + 1;
      while (to < text.length && text[to] !== '"') to += text[to] === "\\" ? 2 : 1;
      blank(Math.min(to + 1, text.length));
    } else out += text[at++];
  }
  return out;
}

const LEMMA =
  /^[ \t]*((?:@\[[^\]]*\]\s*|(?:protected|private|noncomputable|nonrec)\s+)*)lemma\s+(\S+)/gm;

/**
 * The theorems a text declares, by the names Lean gives them. Lean's own list leaves out what is written with `lemma`, which
 * is a word of Mathlib: those are found in the text, and go on until the next declaration.
 */
export function theoremsOf(text: string, symbols: readonly LeanSymbol[]): Declared[] {
  const starts = lineStarts(text);
  const code = withoutComments(text);
  const every: number[] = [];
  const spaces: { from: number; to: number; within: string }[] = [
    { from: 0, to: text.length, within: "" },
  ];
  const named = (name: string, within: string) =>
    name.startsWith("_root_.") ? name.slice("_root_.".length) : `${within}${name}`;
  const walk = (list: readonly LeanSymbol[], within: string): Declared[] =>
    list.flatMap((symbol) => {
      const from = offsetOf(text, starts, symbol.range.start);
      const to = offsetOf(text, starts, symbol.range.end);
      // A namespace holds others and names them; a section only holds them.
      if (symbol.kind === 3) {
        const inner = symbol.name.startsWith("<") ? within : `${within}${symbol.name}.`;
        every.push(to);
        spaces.push({ from, to, within: inner });
        return walk(symbol.children ?? [], inner);
      }
      every.push(from);
      const before = code.slice(from, offsetOf(text, starts, symbol.selectionRange.start));
      if (!/\btheorem\s+$/.test(before) || /\bprivate\b/.test(before)) return [];
      return [
        {
          name: named(symbol.name, within),
          from,
          to,
          line: symbol.selectionRange.start.line + 1,
        },
      ];
    });
  const listed = walk(symbols, "");
  const lemmas = [...code.matchAll(LEMMA)].filter(
    ([, before]) => !/\bprivate\b/.test(before ?? ""),
  );
  every.push(...lemmas.map(({ index }) => index), text.length);
  const found = lemmas.map(([whole, , name], n): Declared => {
    const from = lemmas[n]?.index ?? 0;
    // The last that holds it is the innermost.
    const within = spaces.findLast((one) => one.from <= from && from < one.to)?.within ?? "";
    const line = text.slice(0, from + whole.length).split(/\r\n|\r|\n/).length;
    return {
      name: named(name as string, within),
      from,
      to: Math.min(...every.filter((one) => one > from)),
      line,
    };
  });
  return [...listed, ...found].sort((a, b) => a.from - b.from);
}

/** What begins another declaration, so that the one before it has ended. */
const NEXT =
  /^\s*(?:$|(?:theorem|lemma|def|abbrev|example|instance|structure|inductive|class|axiom|opaque|noncomputable|private|protected|namespace|section|end|variable|universe|attribute|macro|syntax|notation|local|scoped|omit|include)\b|@\[|#|(?:open|set_option)\b(?![^\n]*\bin\b))/;

/** Whether a theorem that ended at `end` in the text that was checked is the same, and ends there, in this one. */
function holds(checked: string, end: number, text: string): boolean {
  if (checked.slice(0, end) !== text.slice(0, end)) return false;
  const rest = withoutComments(text.slice(end));
  // Something begins at the edge of the page, or nothing more is written.
  return /^\s*$/.test(rest) || (/^\s*\n\S/.test(rest) && NEXT.test(rest));
}

/** Whether what a check found of a theorem is still so in the text as it is now. */
function stillHolds(checked: string, { end }: CheckedTheorem, text: string): boolean {
  if (end === undefined) return false;
  const place = { line: end.line - 1, character: end.column };
  return holds(checked, offsetOf(checked, lineStarts(checked), place), text);
}

/** The mark of each theorem: what Lean says of the text now, and what the last check found where it still holds. */
export function markTheorems(
  text: string,
  declared: readonly Declared[],
  messages: readonly ProofMessage[],
  kept: Pick<Kept, "text" | "result"> | undefined,
): ProofTheorem[] {
  const found = new Map<string, CheckedTheorem>(
    kept?.result.state === "checked" ? kept.result.theorems.map((one) => [one.name, one]) : [],
  );
  const still = (one: CheckedTheorem): boolean =>
    kept !== undefined && stillHolds(kept.text, one, text);
  return declared.map(({ name, from, to, line }) => {
    const inside = messages.filter((one) => one.from >= from && one.from <= to);
    const error = inside.find(({ severity }) => severity === "error");
    if (error !== undefined) return { name, line, state: "error", errorLine: error.line };
    const known = found.get(name);
    if (known !== undefined && still(known))
      return {
        name,
        line,
        state: known.state,
        ...(known.through.length === 0 ? {} : { through: known.through }),
        ...(known.axioms.length === 0 ? {} : { axioms: known.axioms }),
        ...(known.states === undefined ? {} : { states: known.states }),
      };
    if (inside.some(({ text: said }) => said.startsWith("declaration uses `sorry`")))
      return { name, line, state: "gap" };
    return { name, line, state: known === undefined ? "none" : "changed" };
  });
}

/** A theorem as the last check left it, against the file as it is saved now. */
export interface ProofStanding {
  /** `lost`: the file, or the theorem in it, is not there. `refused`: the last check did not accept the file. */
  readonly state: "proved" | "gap" | "rests" | "assumes" | "changed" | "refused" | "lost";
  readonly lean?: string;
  readonly through?: readonly string[];
  readonly meaning?: string;
  readonly states?: string;
  readonly terms?: readonly string[];
  /** Where it is in the file now. */
  readonly line?: number;
  /** When its file last changed, or when it was checked if the file is not there. */
  readonly at?: string;
}

/** How a theorem stands for what took it when it meant `meaning`. */
export const standingNow = ({ state, ...now }: ProofStanding, meaning: string) => ({
  ...now,
  state:
    state === "rests"
      ? ("gap" as const)
      : state === "proved" && now.meaning !== meaning
        ? ("other" as const)
        : state,
});

/** What is used under a claim or beside an equation: it is refused when it is not proved now. */
export function provedNow(
  { path, name }: { readonly path: string; readonly name: string },
  { state, meaning, lean = "", states = "", terms = [] }: ProofStanding,
) {
  if (state !== "proved" || meaning === undefined)
    throw refusal(
      "rejected",
      "{name} is not proved in {file} as it is now. Check the file with Lean first.",
      { name, file: path },
    );
  return { meaning, lean, states, terms };
}

/** The line that begins a theorem, by the last part of its name: the rest may be of a namespace. */
export function lineOf(text: string, name: string): number | undefined {
  const own = name.split(".").at(-1) as string;
  const code = withoutComments(text);
  for (const match of code.matchAll(/\b(?:theorem|lemma)\s+([^\s:({[]+)/g))
    if (match[1] === own || match[1]?.endsWith(`.${own}`))
      return code.slice(0, match.index).split("\n").length;
  return undefined;
}

/** A theorem that Lean accepts; with no `axioms` it is proved. */
export interface AcceptedTheorem {
  readonly path: string;
  readonly name: string;
  readonly states: string;
  readonly terms: readonly string[];
  readonly lean: string;
  readonly axioms: readonly string[];
}

export function standingOf(
  kept: Kept | undefined,
  name: string,
  text: string | undefined,
): ProofStanding {
  if (text === undefined) return { state: "lost" };
  if (kept === undefined) return { state: "changed" };
  if (kept.result.state !== "checked")
    return { state: kept.text === text ? "refused" : "changed", lean: kept.lean };
  const found = kept.result.theorems.find((one) => one.name === name);
  if (found === undefined)
    return { state: kept.text === text ? "lost" : "changed", lean: kept.lean };
  const { state, through, meaning, states, terms } = found;
  const same = kept.text === text || stillHolds(kept.text, found, text);
  return {
    state: same ? state : "changed",
    lean: kept.lean,
    ...(through.length === 0 ? {} : { through }),
    ...(meaning === undefined ? {} : { meaning }),
    ...(states === undefined ? {} : { states }),
    ...(terms === undefined ? {} : { terms }),
  };
}
