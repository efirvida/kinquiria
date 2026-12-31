import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBridge, useEvent } from "../../bridge/bridge";
import { forgetPasts } from "../../ui/editorPast";
import { forgetProject } from "../../ui/of-project";
import { remember, remembered } from "../../ui/project-memory";
import { stillThere } from "../../ui/still-there";
import { unsavedGuard } from "../../unsaved";
import type { DocumentPlace, DocumentStore } from "./documents";
import { type Layout, ONE_GROUP, onlyThese, opened, openIn, readLayout } from "./file-groups";
import { isFileTab } from "./page-tab";
import { createTabHistory, type TabHistory } from "./tab-history";
import { filesUnsaved } from "./unsaved";
import { useDocuments } from "./useFile";

const TABS = "files.tabs";

/** What the Files view has open: the tabs, the one being read, and the buffers behind them. */
export interface FilesSession {
  /** The buffers, which Analysis shares for its scripts. */
  readonly documents: DocumentStore;
  /** Files as one of the places that have these buffers open. */
  readonly place: DocumentPlace;
  /** The open files, in one group of tabs or in two. */
  readonly layout: Layout;
  /** The layout with every change so far, also before the next drawing. */
  now(): Layout;
  change(next: (layout: Layout) => Layout): void;
  /** What was read and closed, in its order. */
  readonly history: TabHistory;
  /** The Files view says whether one of its tabs has a question open (see `UnsavedSource.asking`). */
  readonly asking: { current: boolean };
}

/**
 * The open files live as long as the workbench, not as long as the Files view: going to Library and back keeps the tabs, the active
 * tab and the unsaved text (ADR-0066 settlement 4). The guards for switching project and closing the window read from here, so they
 * see unsaved text whichever view is shown. Outside changes reach the buffers here too. The next time the project is open, its tabs
 * are there again, as in VS Code (ADR-0109).
 */
export function useFilesSession(project: string | undefined): FilesSession {
  const bridge = useBridge();
  const documents = useDocuments();
  const [layout, setLayout] = useState<Layout>(ONE_GROUP);
  const latest = useRef(layout);
  const now = useCallback(() => latest.current, []);
  const change = useCallback((next: (layout: Layout) => Layout) => {
    latest.current = next(latest.current);
    setLayout(latest.current);
  }, []);
  const asking = useRef(false);
  const history = useMemo(createTabHistory, []);
  const place = useMemo<DocumentPlace>(() => ({ paths: () => openIn(latest.current) }), []);
  useEffect(() => documents.place(place), [documents, place]);
  useEffect(
    () => () => {
      forgetPasts();
      forgetProject();
    },
    [],
  );

  // The tabs of the last time, without the files that are gone. What was opened meanwhile stays, and is the one on screen.
  const [back, setBack] = useState(false);
  useEffect(() => {
    if (project === undefined) return;
    let current = true;
    const kept = readLayout(remembered(project, TABS)) ?? ONE_GROUP;
    void stillThere(bridge, openIn(kept)).then((there) => {
      if (!current) return;
      change((now) =>
        now.groups
          .flatMap(({ tabs, active }) => [...tabs.filter((tab) => tab !== active), active])
          .reduce<Layout>(
            (all, tab) => (tab === undefined ? all : opened(all, tab)),
            onlyThese(kept, (tab) => there.has(tab)),
          ),
      );
      setBack(true);
    });
    return () => {
      current = false;
    };
  }, [bridge, project, change]);
  useEffect(() => {
    // Nothing is kept before those of the last time are back, or an empty list would erase them. A page about a file is asked for again.
    if (project !== undefined && back) remember(project, TABS, onlyThese(layout, isFileTab));
  }, [project, back, layout]);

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
  // biome-ignore lint/correctness/useExhaustiveDependencies: `layout` is the trigger.
  useEffect(() => unsavedGuard.changed(), [layout]);

  return { documents, place, layout, now, change, history, asking };
}
