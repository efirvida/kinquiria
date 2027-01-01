import { useCallback, useEffect, useRef, useState } from "react";
import type { KernelInfo } from "../../outputs/types";
import { remember, remembered } from "../../ui/project-memory";
import type { CellPlace } from "../../viewers/types";
import type { DocumentStore } from "../files/documents";
import { follow } from "../files/newEntry";
import { type NotebookSession, useNotebooks } from "../notebook/useNotebookSession";
import { type ScriptSession, useScripts } from "../scripts/useScripts";
import { type DocumentKind, isNotebook, isScript, kindOf } from "./kinds";
import { inOrder, neighbour, readTabs, restorable, TABS } from "./tabs";

const isSameKind = (one: string, other: string): boolean =>
  isScript(one) === isScript(other) && isNotebook(one) === isNotebook(other);

export interface AskedCell extends CellPlace {
  readonly path: string;
}

/** The Analysis place: its scripts and its notebooks, and the tabs both are in. */
export interface AnalysisSession {
  readonly notebooks: NotebookSession;
  readonly scripts: ScriptSession;
  /** Every open document, in the order they were opened. */
  readonly tabs: readonly string[];
  /** The one on the screen. */
  readonly active: string | undefined;
  /** Opens a script or a notebook in a tab, or shows the tab it has; it waits until the place knows what the project has. */
  open(path: string, cell?: CellPlace): void;
  /** The cell that was asked for with a notebook: it is shown once, when the notebook is on the screen. */
  readonly asked: AskedCell | undefined;
  shown(): void;
  /** Closes a tab; what was unsaved in it is lost. The tab beside it is shown. */
  close(path: string): void;
  /** A script or a notebook has another name now; its tab, its text and what runs in it go on. */
  moved(from: string, to: string): void;
  isDirty(path: string): boolean;
  /** Closing it would lose text. */
  loses(path: string): boolean;
  /** The project has no environment and the form that makes the first one has the place (ADR-0050). */
  readonly proposing: boolean;
  /** A question about one of the tabs is open. */
  readonly asking: { current: boolean };
}

/**
 * What is open in Analysis, kept above the view for as long as the workbench: leaving it keeps the tabs, the unsaved text and what runs.
 * `enabled` is whether the place has been shown once: nothing is read before that. `documents` are the buffers of Files, which the
 * scripts use too. `project` is what its tabs are remembered by.
 */
export function useAnalysis(
  enabled: boolean,
  documents: DocumentStore,
  project: string | undefined,
): AnalysisSession {
  const asking = useRef(false);
  const notebook = useNotebooks(enabled, asking);
  const scripts = useScripts(enabled, documents);
  const { doc, runs } = notebook;
  const [front, setFront] = useState<DocumentKind>("notebook");
  const [order, setOrder] = useState<readonly string[]>([]);

  const tabs = inOrder(order, [...doc.tabs, ...scripts.tabs]);
  const active = front === "script" ? (scripts.active ?? doc.path) : (doc.path ?? scripts.active);

  const { open: openNotebook, close: closeNotebook } = doc;
  const { open: openScript, close: closeScript } = scripts;
  const { closeNotebook: dropRuns } = runs;
  const show = useCallback(
    (path: string) => {
      const kind = kindOf(path);
      setOrder((now) => (now.includes(path) ? now : [...now, path]));
      setFront(kind);
      if (kind === "script") openScript(path);
      else openNotebook(path);
    },
    [openScript, openNotebook],
  );
  const now = useRef({ tabs, active });
  now.current = { tabs, active };
  const close = useCallback(
    (path: string) => {
      const next = path === now.current.active ? neighbour(now.current.tabs, path) : undefined;
      if (kindOf(path) === "script") closeScript(path);
      else {
        dropRuns(path);
        closeNotebook(path);
      }
      setOrder((order) => order.filter((other) => other !== path));
      if (next !== undefined) show(next);
    },
    [closeScript, closeNotebook, dropRuns, show],
  );

  // A file can be renamed here or in Files: the buffers tell every place, and the notebooks open here are one more.
  const { moved: moveNotebooks } = doc;
  const { moved: moveRuns } = runs;
  const moved = useCallback((from: string, to: string) => documents.moved(from, to), [documents]);
  useEffect(
    () =>
      documents.place({
        paths: () => [],
        moved(from, to) {
          const after = (path: string) => follow(path, from, to);
          // With another ending it is not what was open here: its tab goes, and Files has it.
          for (const path of now.current.tabs)
            if (after(path) !== path && !isSameKind(path, after(path))) close(path);
          moveRuns(after);
          moveNotebooks(after);
          setOrder((order) => order.map(after));
        },
      }),
    [documents, moveNotebooks, moveRuns, close],
  );

  // The first time the place is shown: the tabs the person had open come back, the shown one last so that it is shown; a project never
  // shown before opens one document, unless one was asked for. What was asked to open before that comes after, so that it is the one on the screen.
  const [started, setStarted] = useState(false);
  const wanted = useRef<string[]>([]);
  const { list: scriptList } = scripts;
  const notebooksKnown = doc.files.data !== undefined || doc.files.error !== undefined;
  const scriptsKnown = scriptList.data !== undefined || scriptList.error !== undefined;
  useEffect(() => {
    if (started || !enabled || project === undefined || !notebooksKnown || !scriptsKnown) return;
    const notebooks = doc.files.data ?? [];
    const files = scriptList.data?.scripts ?? [];
    const kept = remembered(project, TABS);
    const saved = readTabs(kept);
    const back = restorable(
      saved,
      [...notebooks, ...files].map((file) => file.path),
    );
    for (const path of back) show(path);
    // Tabs were kept and the person closed them all: that is how it stays. Only a project never shown opens one.
    const asked = wanted.current.length > 0;
    if (back.length === 0 && !asked && (kept === null || saved.tabs.length > 0)) {
      const first =
        notebooks.find((file) => file.problem === undefined) ?? files[0] ?? notebooks[0];
      if (first !== undefined) show(first.path);
    }
    for (const path of wanted.current.splice(0)) show(path);
    setStarted(true);
  }, [
    started,
    enabled,
    project,
    notebooksKnown,
    scriptsKnown,
    doc.files.data,
    scriptList.data,
    show,
  ]);
  const tabList = JSON.stringify({ tabs, ...(active === undefined ? {} : { active }) });
  useEffect(() => {
    // Nothing is written before the first restore, or an empty list would erase what is kept.
    if (started && project !== undefined) remember(project, TABS, JSON.parse(tabList));
  }, [started, project, tabList]);
  const [asked, setAsked] = useState<AskedCell>();
  const open = useCallback(
    (path: string, cell?: CellPlace) => {
      setAsked(cell === undefined ? undefined : { path, ...cell });
      if (started) show(path);
      else wanted.current.push(path);
    },
    [started, show],
  );
  const shown = useCallback(() => setAsked(undefined), []);

  // Before the project has an environment, the place shows the form that makes one (ADR-0050); "Not now" shows the document.
  const [notNow, setNotNow] = useState(false);
  const consoleId = active === undefined ? undefined : scripts.consoleOf(active);
  const kernel: KernelInfo | undefined =
    active === undefined || kindOf(active) === "notebook"
      ? doc.kernel
      : consoleId === undefined
        ? undefined
        : scripts.consoles.state(consoleId).kernel;
  const needsEnvironment = kernel?.needsEnvironment === true;
  // A document that is still being read says nothing of the environment: the answer of the person stands.
  const hasEnvironment = kernel !== undefined && !needsEnvironment;
  useEffect(() => {
    if (hasEnvironment) setNotNow(false);
  }, [hasEnvironment]);
  const propose = useCallback((shown: boolean) => setNotNow(!shown), []);

  return {
    notebooks: { ...notebook, propose },
    scripts,
    tabs,
    active,
    open,
    asked,
    shown,
    close,
    moved,
    isDirty: (path) => (kindOf(path) === "script" ? scripts.isDirty(path) : doc.isDirty(path)),
    loses: (path) => (kindOf(path) === "script" ? scripts.loses(path) : doc.isDirty(path)),
    proposing: needsEnvironment && !notNow,
    asking,
  };
}
