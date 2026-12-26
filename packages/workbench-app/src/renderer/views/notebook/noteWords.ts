import { t } from "@lingui/core/macro";
import { baseName, notebookName } from "../../outputs/types";
import { clock } from "../../ui/when";

/** What a note is made from: a cell, or one output of a cell. */
export type NoteSubject =
  { kind: "cell" } | { kind: "output"; output: number; what: "figure" | "table" | "output" };

/** The words of the note dialog for a cell (counted from one) or an output of it; `ranAt` is when the cell ran (ISO), if it is known. */
export function noteWords(
  notebook: string,
  cell: number,
  ranAt: string | undefined,
  subject: NoteSubject,
): { suggested: string; about: string } {
  const name = notebookName(baseName(notebook));
  const at = ranAt === undefined ? undefined : clock(new Date(ranAt));
  if (subject.kind === "cell")
    return {
      suggested: t`${name}, cell ${cell}`,
      about: at === undefined ? t`About cell ${cell}.` : t`About cell ${cell}, run at ${at}.`,
    };
  if (subject.what === "output")
    return { suggested: t`${name}, cell ${cell}`, about: t`About the output of cell ${cell}.` };
  if (subject.what === "figure")
    return {
      suggested: t`${name}, figure of cell ${cell}`,
      about:
        at === undefined
          ? t`About the figure of cell ${cell}. The figure is kept with it.`
          : t`About the figure of cell ${cell}, run at ${at}. The figure is kept with it.`,
    };
  return {
    suggested: t`${name}, table of cell ${cell}`,
    about:
      at === undefined
        ? t`About the table of cell ${cell}. The table is kept with it.`
        : t`About the table of cell ${cell}, run at ${at}. The table is kept with it.`,
  };
}
