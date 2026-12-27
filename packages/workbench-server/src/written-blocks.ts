/** Text written from the records of the project, before it has a form: a window draws it, and a manuscript has it as LaTeX. */
import { texEscape } from "@kinquiria/formats";
import type { Methods } from "./methods.js";

export type Block = Methods["manuscript.records"]["result"]["parts"][number]["blocks"][number];

const inLatex = ({ text, quote, items }: Block): string => {
  if (items !== undefined) return latexItems(items.map(texEscape));
  if (quote !== undefined) return `\\begin{quote}\n${texEscape(quote)}\n\\end{quote}`;
  return texEscape(text ?? "");
};
/** A list, of items that are LaTeX already. */
export const latexItems = (items: readonly string[]): string =>
  ["\\begin{itemize}", ...items.map((one) => `  \\item ${one}`), "\\end{itemize}"].join("\n");
export const blocksInLatex = (blocks: readonly Block[]): string[] => blocks.map(inLatex);
