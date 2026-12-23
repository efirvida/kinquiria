import { useCallback, useEffect, useRef, useState } from "react";
import { useNotebook } from "./useNotebook";
import { useRuns } from "./useRuns";

/**
 * The open notebooks and their runs, kept above the Analysis place for as long as the workbench: leaving the view for another
 * keeps the tabs, the unsaved cells and the outputs of a run still going (the kernel is the server's, one per notebook, and is
 * not touched), and the guard for switching project and closing the window sees them whichever view is shown (ADR-0066
 * settlement 4). `enabled` is whether the view has been shown once: nothing is read before that.
 */
export function useNotebookSession(enabled: boolean) {
  /** A question about one of the view's own tabs is open (the view says so): the guard asks nothing meanwhile. */
  const asking = useRef(false);
  const doc = useNotebook(enabled, asking);
  const runs = useRuns(doc.path, doc.docOf);
  // Before the project has an environment, the place shows the form that makes one (ADR-0050); "Not now" shows the notebook.
  const [notNow, setNotNow] = useState(false);
  const needsEnvironment = doc.kernel?.needsEnvironment === true;
  // A notebook that is still being read says nothing of the environment: the answer of the person stands.
  const hasEnvironment = doc.kernel !== undefined && !needsEnvironment;
  useEffect(() => {
    if (hasEnvironment) setNotNow(false);
  }, [hasEnvironment]);
  const propose = useCallback((shown: boolean) => setNotNow(!shown), []);
  const proposing = doc.notebook !== undefined && needsEnvironment && !notNow;
  return { doc, runs, asking, proposing, propose };
}

export type NotebookSession = ReturnType<typeof useNotebookSession>;
