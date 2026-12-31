import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { type Request, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import type { KernelInfo, Notebook, NotebookFile, Row } from "../../outputs/types";
import { unsavedGuard } from "../../unsaved";
import type { Done, Op, Sel } from "./cellops";
import { Docs } from "./docs";
import type { DocIO, OpenDoc, SavedCell } from "./document";
import { notebookUnsaved } from "./unsaved";

export type { SavedCell };

/** What the view and the runs use of the shown notebook, and of the tabs. */
export interface NotebookDoc {
  files: Request<readonly NotebookFile[]>;
  /** The open notebooks, in tab order. */
  tabs: readonly string[];
  /** The shown notebook's path. */
  path: string | undefined;
  /** Opens a notebook in a tab, or shows the tab already open. */
  open(path: string): void;
  /** Shows an open tab. */
  show(path: string): void;
  /** Closes a tab; what was unsaved in it is lost. */
  close(path: string): void;
  /** Whether an open notebook has changes that are not saved (the shown one or not). */
  isDirty(path: string): boolean;
  /** The open notebook a run writes into, shown or not. */
  /** Files have other names now: each open notebook keeps its tab, with what is not saved in it. */
  moved(after: (path: string) => string): void;
  docOf(path: string): OpenDoc | undefined;
  notebook: Notebook | undefined;
  kernel: KernelInfo | undefined;
  rows: readonly Row[];
  dirty: boolean;
  saving: boolean;
  /** Writes the notebook as shown; whether it was written (a conflict or a failure shows and says no). */
  save(overwrite?: string): Promise<boolean>;
  conflict: { revision: string } | undefined;
  failure: string | undefined;
  reload(): Promise<void>;
  /** What its kernel is now is read again; the text stays. */
  refreshKernel(): Promise<void>;
  setText(key: string, text: string): void;
  clearOutput(key: string): void;
  /** Add a cell after `after` (at the end without one); returns the new cell's key. */
  add(kind: "code" | "markdown", after?: string): string | undefined;
  duplicate(key: string): string | undefined;
  /** A cell operation of the keyboard model on the selection (undoable); where the selection goes, or nothing when it did nothing. */
  perform(op: Op, sel: Sel): Done | undefined;
  /** The headings that hide this cell open (it has the focus). */
  reveal(key: string): void;
  undo(): { sel: Sel | undefined } | undefined;
  redo(): { sel: Sel | undefined } | undefined;
  remove(key: string): void;
  move(key: string, by: -1 | 1): void;
}

/**
 * The open notebooks: one document each, so that showing another tab loses nothing of this one.
 * What opens by itself, and what was open the last time, is the place's (`useAnalysis`).
 */
export function useNotebook(
  enabled = true,
  asking?: { current: boolean },
  /** How a notebook is called for the person, where its path here is not the one they know. */
  called?: (path: string) => string,
): NotebookDoc {
  const bridge = useBridge();
  const request = useRequest("notebook.list", enabled ? {} : null);
  const files = useMemo(() => ({ ...request, data: request.data?.notebooks }), [request]);
  const io = useMemo<DocIO>(
    () => ({
      read: (path) => bridge.request("notebook.read", { path }),
      save: (path, notebook, baseRevision) =>
        bridge.request("notebook.save", { path, notebook, baseRevision }),
    }),
    [bridge],
  );
  const store = useMemo(() => new Docs(io), [io]);
  // The guard for switching project and closing the window lists the notebooks with unsaved cells, shown or not.
  useEffect(() => {
    const unregister = unsavedGuard.register({
      documents: () =>
        store.snapshot().tabs.flatMap((path) => {
          const doc = store.get(path);
          return doc?.state.dirty === true ? [notebookUnsaved(doc, called)] : [];
        }),
      asking: () => asking?.current === true,
    });
    const stop = store.subscribe(unsavedGuard.changed);
    return () => {
      stop();
      unregister();
    };
  }, [store, asking, called]);
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot);
  const shown = snapshot.active === undefined ? undefined : store.get(snapshot.active);
  const state = shown?.state;

  // An environment was created or chosen: every open notebook learns what its kernel is now.
  useEvent("environments.changed", () => store.refreshKernels());
  // So does one whose process started or stopped.
  useEvent("notebook.kernel", ({ path, kernel }) => {
    if (kernel === undefined) store.refreshKernels();
    else store.get(path)?.setKernel(kernel);
  });

  const { reload: reloadFiles } = files;
  useEvent("notebook.changed", ({ path, revision }) => {
    reloadFiles();
    store.fileChanged(path, revision);
  });

  const open = useCallback((path: string) => void store.open(path), [store]);
  const show = useCallback((path: string) => store.select(path), [store]);
  const close = useCallback((path: string) => store.close(path), [store]);
  const moved = useCallback((after: (path: string) => string) => store.moved(after), [store]);
  const isDirty = (path: string) => store.get(path)?.state.dirty ?? false;
  const docOf = useCallback((path: string) => store.get(path), [store]);
  const setText = useCallback(
    (key: string, text: string) => store.active?.setText(key, text),
    [store],
  );
  const clearOutput = useCallback((key: string) => store.active?.clearOutput(key), [store]);
  const remove = useCallback((key: string) => store.active?.remove(key), [store]);
  const move = useCallback((key: string, by: -1 | 1) => store.active?.move(key, by), [store]);
  const add = useCallback(
    (kind: "code" | "markdown", after?: string) => store.active?.add(kind, after),
    [store],
  );
  const duplicate = useCallback((key: string) => store.active?.duplicate(key), [store]);
  const perform = useCallback((op: Op, sel: Sel) => store.active?.perform(op, sel), [store]);
  const reveal = useCallback((key: string) => store.active?.reveal(key), [store]);
  const undo = useCallback(() => store.active?.undo(), [store]);
  const redo = useCallback(() => store.active?.redo(), [store]);
  const save = useCallback(
    async (overwrite?: string) => (await store.active?.save(overwrite)) ?? false,
    [store],
  );
  const reload = useCallback(async () => {
    await store.active?.load();
  }, [store]);
  const refreshKernel = useCallback(async () => {
    await store.active?.refreshKernel();
  }, [store]);

  return {
    files,
    tabs: snapshot.tabs,
    path: snapshot.active,
    open,
    show,
    close,
    moved,
    isDirty,
    docOf,
    notebook: state?.disk?.notebook,
    kernel: state?.disk?.kernel,
    rows: state?.rows ?? NONE,
    dirty: state?.dirty ?? false,
    saving: state?.saving ?? false,
    save,
    conflict: state?.conflict,
    failure: state?.failure,
    reload,
    refreshKernel,
    setText,
    clearOutput,
    add,
    duplicate,
    perform,
    reveal,
    undo,
    redo,
    remove,
    move,
  };
}

const NONE: readonly Row[] = [];
