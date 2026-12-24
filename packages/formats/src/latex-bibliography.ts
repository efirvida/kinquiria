/**
 * Where a manuscript has to name `refs.bib`, the bibliography that the application writes from the libraries.
 *
 * A citation put in from the library prints as "[?]" when the manuscript names only another `.bib`, or none at all. What is
 * missing is written in the same edit as the citation.
 */
import { maskHidden, scanLatex } from "./latex-macros.js";

export interface MissingBibliography {
  readonly offset: number;
  readonly text: string;
}

const isOurs = (file: string) => file.replace(/^\.\//, "") === "refs.bib";

/**
 * What to add so that `refs.bib` is read, or nothing: it is named already, the list is written by hand, or this file is a
 * part of a manuscript and its main file is the one that names it.
 */
export function bibliographyPlace(text: string): MissingBibliography | undefined {
  const { bibliographies } = scanLatex(text);
  const last = bibliographies.at(-1);
  if (last !== undefined) {
    if (bibliographies.some(({ files }) => files.some(isOurs))) return undefined;
    // `\bibliography{a,b}` is written once and takes a list; biblatex has one command for each file.
    return last.command === "bibliography"
      ? { offset: last.end - 1, text: last.files.length === 0 ? "refs" : ",refs" }
      : { offset: last.end, text: "\n\\addbibresource{refs.bib}" };
  }
  const visible = maskHidden(text);
  const end = visible.lastIndexOf("\\end{document}");
  if (end < 0 || visible.includes("\\begin{thebibliography}")) return undefined;
  const style = /\\bibliographystyle\s*\{/.test(visible) ? "" : "\\bibliographystyle{plain}\n";
  return { offset: end, text: `${style}\\bibliography{refs}\n\n` };
}
