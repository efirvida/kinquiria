import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import type { DocumentStore } from "./documents";
import { registerUnsaved, reportUnsaved } from "./unsaved";
import { useDocuments } from "./useFile";

/** What the Files view has open: the tabs, the one being read, and the buffers behind them. */
export interface FilesSession {
  readonly documents: DocumentStore;
  readonly tabs: readonly string[];
  readonly setTabs: Dispatch<SetStateAction<readonly string[]>>;
  readonly active: string | undefined;
  readonly setActive: Dispatch<SetStateAction<string | undefined>>;
  /** The Files view says whether one of its tabs has a question open (see `UnsavedSource.asking`). */
  readonly asking: { current: boolean };
}

/**
 * The open files live as long as the workbench, not as long as the Files view: going to Library and back keeps the tabs, the active
 * tab and the unsaved text (ADR-0066 settlement 4). The guards for switching project and closing the window read from here, so they
 * see unsaved text whichever view is shown. Outside changes reach the buffers here too.
 */
export function useFilesSession(): FilesSession {
  const documents = useDocuments();
  const [tabs, setTabs] = useState<readonly string[]>([]);
  const [active, setActive] = useState<string>();
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const asking = useRef(false);

  useEvent("files.changed", ({ paths, revisions }) => {
    void documents.changed(paths, revisions);
  });

  useEffect(() => {
    const unregister = registerUnsaved({
      dirty: () => documents.dirtyPaths(tabsRef.current),
      store: documents,
      asking: () => asking.current,
    });
    // Main learns the count when it changes, so a window close can be held.
    let last = -1;
    const report = () => {
      const count = documents.dirtyPaths(tabsRef.current).length;
      if (count === last) return;
      last = count;
      reportUnsaved(count);
    };
    const stop = documents.subscribe(report);
    report();
    return () => {
      stop();
      unregister();
      reportUnsaved(0);
    };
  }, [documents]);
  // A tab opened or closed changes the count without the buffer changing.
  useEffect(() => {
    const count = documents.dirtyPaths(tabs).length;
    reportUnsaved(count);
  }, [documents, tabs]);

  return { documents, tabs, setTabs, active, setActive, asking };
}
