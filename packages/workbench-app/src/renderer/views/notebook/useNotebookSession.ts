import type { RefObject } from "react";
import { useNotebook } from "./useNotebook";
import { useRuns } from "./useRuns";

/**
 * The open notebooks and their runs, kept above the Analysis place for as long as the workbench: leaving the view for another
 * keeps the tabs, the unsaved cells and the outputs of a run still going (the kernel is the server's, one per notebook, and is
 * not touched), and the guard for switching project and closing the window sees them whichever view is shown (ADR-0066
 * settlement 4). `enabled` is whether the view has been shown once: nothing is read before that. `asking` is whether a question about
 * one of the place's tabs is open: the guard asks nothing meanwhile.
 */
export function useNotebooks(
  enabled: boolean,
  asking?: RefObject<boolean>,
  called?: (path: string) => string,
) {
  const doc = useNotebook(enabled, asking, called);
  const runs = useRuns(doc.path, doc.docOf);
  return { doc, runs };
}

/** What a notebook on the screen uses: the open notebooks, and the form that makes the first environment. */
export type NotebookSession = ReturnType<typeof useNotebooks> & {
  /** Shows the form that makes an environment, or puts it away. */
  propose(shown: boolean): void;
};
