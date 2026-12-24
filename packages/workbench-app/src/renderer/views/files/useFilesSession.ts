import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { unsavedGuard } from "../../unsaved";
import type { DocumentPlace, DocumentStore } from "./documents";
import { filesUnsaved } from "./unsaved";
import { useDocuments } from "./useFile";

/** What the Files view has open: the tabs, the one being read, and the buffers behind them. */
export interface FilesSession {
  /** The buffers, which Analysis shares for its scripts. */
  readonly documents: DocumentStore;
  /** Files as one of the places that have these buffers open. */
  readonly place: DocumentPlace;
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
  const place = useMemo<DocumentPlace>(() => ({ paths: () => tabsRef.current }), []);
  useEffect(() => documents.place(place), [documents, place]);

  useEvent("files.changed", ({ paths, revisions }) => {
    void documents.changed(paths, revisions);
  });

  useEffect(() => {
    const unregister = unsavedGuard.register({
      // Once each, also a file that Analysis has open too.
      documents: () => filesUnsaved(documents, documents.dirtyPaths(documents.openPaths())),
      asking: () => asking.current,
    });
    // The guard tells main the total when it changes, so a window close can be held.
    const stop = documents.subscribe(unsavedGuard.changed);
    return () => {
      stop();
      unregister();
    };
  }, [documents]);
  // A tab opened or closed changes what is unsaved without the buffer changing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tabs` is the trigger.
  useEffect(() => unsavedGuard.changed(), [tabs]);

  return { documents, place, tabs, setTabs, active, setActive, asking };
}
