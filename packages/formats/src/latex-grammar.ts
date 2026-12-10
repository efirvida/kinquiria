/**
 * What the grammar checker (LTeX+) is told about this application's LaTeX (M8b), as the `ltex.latex.commands` setting
 * reads it: a command written as its signature (`\cite{}`, `\cite[]{}`) mapped to what the checker does with its arguments.
 *
 * - `dummy`: the command stands for a word in the sentence (a citation is a number or a name, a reference a number), so
 *   the sentence around it is checked as a sentence and the key inside is not spelled.
 * - `ignore`: the command and its arguments are not text at all (a label, a kept figure or table).
 *
 * The citation commands are the ones the scanner reads (`CITE_NAME` of `latex-macros.ts`), and every `kq` macro of
 * `KQ_MACROS` is here (a test fails when a macro is added there and not here), so what the build resolves, the checker
 * does not read as prose.
 */
import { KQ_MACROS, type KqMacroName } from "./latex-macros.js";

export type GrammarCommandAction = "dummy" | "ignore";

const CITATIONS = [
  "cite",
  "citep",
  "citet",
  "citealp",
  "citealt",
  "citeauthor",
  "citeyear",
  "citeyearpar",
  "citenum",
  "citetitle",
  "citeurl",
  "citedate",
  "Cite",
  "Citep",
  "Citet",
  "parencite",
  "Parencite",
  "textcite",
  "Textcite",
  "autocite",
  "Autocite",
  "footcite",
  "Footcite",
  "footcitetext",
  "smartcite",
  "Smartcite",
  "supercite",
  "fullcite",
  "nocite",
] as const;
const REFERENCES = [
  "ref",
  "eqref",
  "autoref",
  "cref",
  "Cref",
  "pageref",
  "nameref",
  "vref",
  "Vref",
] as const;

/** What each `kq` macro is in a sentence. A `Record` over `KqMacroName`, so a macro added to the scanner must be placed here. */
const KQ_ACTIONS: Record<KqMacroName, GrammarCommandAction> = {
  kqcite: "dummy",
  kqfigure: "ignore",
  kqtable: "ignore",
  kqcaption: "dummy",
  kqvalue: "dummy",
};

/** `\name{}` and, for a command that takes an optional argument, `\name[]{}` and `\name[][]{}`. */
function signatures(name: string, optional: boolean): string[] {
  return optional ? [`\\${name}{}`, `\\${name}[]{}`, `\\${name}[][]{}`] : [`\\${name}{}`];
}

export const GRAMMAR_COMMANDS: Readonly<Record<string, GrammarCommandAction>> = (() => {
  const out: Record<string, GrammarCommandAction> = {};
  for (const name of CITATIONS) for (const s of signatures(name, true)) out[s] = "dummy";
  for (const name of REFERENCES) for (const s of signatures(name, false)) out[s] = "dummy";
  out["\\label{}"] = "ignore";
  for (const name of Object.keys(KQ_MACROS) as KqMacroName[])
    for (const s of signatures(name, KQ_MACROS[name].optional)) out[s] = KQ_ACTIONS[name];
  // The ledger value of the mockups' own macro, `\gsval{entity/field}`.
  out["\\gsval{}"] = "dummy";
  return out;
})();

/** Environments whose content is not prose: the checker skips them. */
export const GRAMMAR_ENVIRONMENTS: Readonly<Record<string, "ignore">> = {
  lstlisting: "ignore",
  minted: "ignore",
  Verbatim: "ignore",
  tikzpicture: "ignore",
};
