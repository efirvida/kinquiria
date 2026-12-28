import type { MethodName, Methods } from "@kinquiria/workbench-server/protocol";
import abbreviations from "@leanprover/unicode-input/dist/abbreviations.json" with { type: "json" };

type Answer<M extends MethodName> = Methods[M]["result"];
export type LeanRead = Answer<"proofs.read">;
export type LeanGoals = Answer<"proofs.goals">;
export type LeanTheorem = Extract<LeanRead, { state: "read" }>["theorems"][number];
export type LeanMessage = Extract<LeanRead, { state: "read" }>["messages"][number];
export type LeanCheck = NonNullable<Extract<LeanRead, { state: "read" }>["check"]>;

/** The line and column, from 1, of an offset. */
export function placeOf(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, offset);
  const line = before.split("\n").length;
  return { line, column: offset - before.lastIndexOf("\n") };
}

/** A goal in its hypotheses and what is to be proved, which is the last part. */
export function partsOf(goal: string): { given: string; target: string } {
  const at = goal.lastIndexOf("\n⊢");
  if (at !== -1) return { given: goal.slice(0, at + 1), target: goal.slice(at + 1) };
  return goal.startsWith("⊢") ? { given: "", target: goal } : { given: goal, target: "" };
}

/** What Lean knows of a name, as its hover says it: a statement, and what its authors wrote. */
export function hoverParts(markdown: string): { states: string; about: string } {
  const code = /```lean\n([\s\S]*?)\n```/.exec(markdown);
  const about = (code === null ? markdown : markdown.replace(code[0], ""))
    .split(/^\*{3}$/m)
    .map((part) => part.trim())
    // The file of Mathlib it comes from is not for a reader.
    .filter((part) => part !== "" && !/^\*import [\w.]+\*$/.test(part))
    .join("\n\n");
  return { states: code?.[1] ?? "", about };
}

const TABLE = Object.entries(abbreviations as Record<string, string>).sort(
  ([a], [b]) => a.length - b.length || (a < b ? -1 : 1),
);

/**
 * The symbol of an abbreviation before the caret (`\R` is ℝ), as Lean's own editor writes them: the one named so, or the
 * shortest that begins so.
 */
export function symbolBefore(before: string): { length: number; symbol: string } | undefined {
  const typed = /\\([^\\\s]+)$/.exec(before)?.[1];
  if (typed === undefined) return undefined;
  const found =
    TABLE.find(([name]) => name === typed) ?? TABLE.find(([name]) => name.startsWith(typed));
  return found && { length: typed.length + 1, symbol: found[1].replace("$CURSOR", "") };
}

/** Where the name before the caret begins: after its last dot, for Lean offers what follows it. */
export const nameStart = (before: string): number =>
  before.length - (/[^\s()[\]{}⟨⟩,:;.|@¬]*$/.exec(before)?.[0].length ?? 0);
