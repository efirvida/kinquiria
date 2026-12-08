import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import type { ViewStatus } from "../../ui/StatusBar";
import "./chrome.css";
import { ConflictCard } from "../../ui/ConflictCard";
import { CellView, type FocusRequest } from "./CellView";
import { agentWaiting } from "./cellchrome";
import {
  changeType,
  copyOf,
  deleteCells,
  extend,
  extendTo,
  extendToEdge,
  heading,
  insertCell,
  mergeAbove,
  mergeBelow,
  mergeSelected,
  moveActive,
  moveBlock,
  type Op,
  pasteCells,
  type Sel,
  selectAll,
  selectedKeys,
  selectedRows,
  single,
  splitAt,
  valid,
} from "./cellops";
import { outputsOf } from "./cells";
import {
  agentCount,
  isAgentCell,
  kernelLine,
  kernelState,
  languageOf,
  notebookStatus,
  runCount,
} from "./chrome";
import { clipboard } from "./clipboard";
import {
  blockEnd,
  headingCollapsed,
  headingKey,
  hiddenCounts,
  hiding,
  setAllCollapsed,
  setCollapsed,
  toggleOutputs,
  widen,
} from "./collapse";
import { NO_KERNEL_TO_RESTART } from "./controls";
import { createNotebook } from "./create";
import { FirstEnvironment } from "./FirstEnvironment";
import { type Command, commandFor, type Pending } from "./keys";
import { NotebookDock } from "./NotebookDock";
import { notebookPanelId, OpenNotebooks } from "./OpenNotebooks";
import type { RunHow } from "./python";
import { type RestartThen, restartAsk, restartRemembered } from "./restart";
import { cellsToRun, runAll } from "./runAll";
import { SidePanel } from "./SidePanel";
import { sideBySideKeys, toggleSideBySide } from "./sidebyside";
import { Toolbar } from "./Toolbar";
import { baseName, notebookName, type Row } from "./types";
import { useArtifacts } from "./useArtifacts";
import type { NotebookSession } from "./useNotebookSession";

/** The Notebooks activity: the project's notebooks beside the open one, cells full width. */
export function NotebookShell({
  session,
  onStatus,
}: {
  /** The open notebooks and their runs, kept above this view (`useNotebookSession`): leaving the view does not drop them. */
  session: NotebookSession;
  onStatus(status: ViewStatus): void;
}) {
  const { doc, runs, asking } = session;
  const artifacts = useArtifacts(doc.path, doc.dirty);
  // The selection (ADR-0064): the active cell, which has the keyboard, and the range Shift+arrows made. Cells are selected
  // by key; a selection whose cells are gone (a reload of the file) is no selection.
  const [selection, setSelection] = useState<Sel>();
  const [numbers, setNumbers] = useState(true);
  const [focus, setFocus] = useState<FocusRequest>();
  const [leaving, setLeaving] = useState<string>();
  // The guard for switching project and closing the window asks nothing while this view's own question is open.
  useEffect(() => {
    asking.current = leaving !== undefined;
    return () => {
      asking.current = false;
    };
  }, [asking, leaving]);
  const onFocused = useCallback(() => setFocus(undefined), []);

  // No environment: the notebook offers to create one instead of showing cells that cannot run (ADR-0050).
  const [notNow, setNotNow] = useState(false);
  const [dockTab, setDockTab] = useState<"variables" | "agent" | "review" | "claim">("variables");
  const info = useRequest("app.info", {});
  const needsEnvironment = doc.kernel?.needsEnvironment === true;
  useEffect(() => {
    if (!needsEnvironment) setNotNow(false);
  }, [needsEnvironment]);
  const proposing = doc.notebook !== undefined && needsEnvironment && !notNow;
  const kernel = kernelLine(doc.kernel, runs.running);
  const state = kernelState(doc.kernel, runs.running);
  const counts = runCount(doc.rows, (row) => {
    const phase = runs.of(row)?.phase;
    return phase === "ok" || phase === "error";
  });
  const agent = agentCount(doc.rows);
  const cells = doc.rows.length;
  const live =
    selection !== undefined && valid(doc.rows, selection) === selection ? selection : undefined;
  const selected = live?.active;
  const marked = useMemo(
    () => new Set(live === undefined ? [] : selectedKeys(doc.rows, live)),
    [doc.rows, live],
  );
  // Cells under a collapsed heading are not drawn (ADR-0064); they stay in the notebook, and Run all still runs them.
  const hidden = useMemo(() => hiding(doc.rows), [doc.rows]);
  const hiddenCount = useMemo(() => hiddenCounts(doc.rows), [doc.rows]);
  const open = doc.notebook !== undefined;
  const position = doc.rows.findIndex((row) => row.key === selected);
  const place = position < 0 ? undefined : position + 1;
  const language = languageOf(doc.notebook, doc.kernel);
  const status = useMemo(
    () =>
      notebookStatus({
        state,
        line: kernel,
        open,
        cells,
        position: place,
        agentNotRun: agent.notRun,
        language,
        info: doc.kernel,
      }),
    [state, kernel, open, cells, place, agent.notRun, language, doc.kernel],
  );
  useEffect(() => onStatus(status), [status, onStatus]);

  const rowsRef = useRef(doc.rows);
  rowsRef.current = doc.rows;
  const selectionRef = useRef(live);
  selectionRef.current = live;
  const setSelected = useCallback((key: string) => setSelection(single(key)), []);
  // The active cell is under a collapsed heading (a cell was added in the section): the heading opens, as in JupyterLab.
  const owner = selected === undefined ? undefined : hidden.get(selected);
  const { reveal } = doc;
  useEffect(() => {
    if (selected !== undefined && owner !== undefined) reveal(selected);
  }, [owner, selected, reveal]);
  /** A cell took the focus: it is the selection, unless it is the active cell already (then a range stays). */
  const onSelect = useCallback(
    (key: string) => setSelection((prev) => (prev?.active === key ? prev : single(key))),
    [],
  );
  const onExtend = useCallback(
    (key: string) =>
      setSelection((prev) =>
        prev === undefined ? single(key) : extendTo(rowsRef.current, prev, key),
      ),
    [],
  );
  /** A cell is edited: the range of a selection of several is only that cell now. */
  const onCollapse = useCallback(
    (key: string) => setSelection((prev) => (prev?.from === prev?.to ? prev : single(key))),
    [],
  );

  /** A notebook of the side list: opens a tab, or shows the one already open. */
  const openNotebook = (path: string) => {
    if (path !== doc.path) doc.open(path);
  };
  const [createFailure, setCreateFailure] = useState<string>();
  const bridge = useBridge();
  const { reload: reloadFiles } = doc.files;
  const { open: openDoc } = doc;
  /** The '+' of the side list: a new notebook, listed and open in a tab. */
  const newNotebook = useCallback(async () => {
    setCreateFailure(
      await createNotebook({
        create: () => bridge.request("notebook.create", {}),
        reload: reloadFiles,
        open: openDoc,
      }),
    );
  }, [bridge, reloadFiles, openDoc]);
  const { close: closeDoc } = doc;
  const { closeNotebook } = runs;
  const closeTab = useCallback(
    (path: string) => {
      closeNotebook(path);
      closeDoc(path);
    },
    [closeNotebook, closeDoc],
  );
  /** A tab with changes that are not saved asks first. */
  const askClose = (path: string) => {
    if (doc.isDirty(path)) setLeaving(path);
    else closeTab(path);
  };

  /** The key a new cell goes after: the cell, or the last cell of the section it hides when it is a collapsed heading. */
  const afterBlock = (key: string | undefined): string | undefined => {
    const rows = rowsRef.current;
    const at = rows.findIndex((row) => row.key === key);
    return at < 0 ? key : rows[blockEnd(rows, at)]?.key;
  };
  const add = (kind: "code" | "markdown") => {
    const key = doc.add(kind, afterBlock(selected));
    if (key !== undefined) {
      setSelected(key);
      setFocus({ key, target: "editor" });
    }
  };

  const { remove: removeRow, setText } = doc;
  const { run, cancel, discard, runToEnd } = runs;

  // Run all (ADR-0051): the cells run one after another through each cell's own Run. Interrupt and
  // Restart raise `stopRunAll`, which ends the sequence after the cell that is running.
  const [runningAll, setRunningAll] = useState(false);
  const stopRunAll = useRef(false);
  const runningAllRef = useRef(false);
  const runAllNotebook = useCallback(async () => {
    if (runningAllRef.current) return;
    runningAllRef.current = true;
    stopRunAll.current = false;
    setRunningAll(true);
    try {
      await runAll({
        keys: cellsToRun(rowsRef.current),
        rowOf: (key) => rowsRef.current.find((row) => row.key === key),
        run: runToEnd,
        stopped: () => stopRunAll.current,
      });
    } finally {
      runningAllRef.current = false;
      setRunningAll(false);
    }
  }, [runToEnd]);
  /**
   * Ctrl/⌘+Enter runs where it is, Shift+Enter goes to the next cell (or adds one at the end, as Jupyter does) and
   * Alt+Enter adds one below. With several cells selected they all run, in order, and the move is past the last.
   * A Markdown cell "runs" by being read again. A cell the agent wrote and nobody has run is run only by the person
   * on that cell (ADR-0052): a run of a selection leaves it for its own Run.
   */
  const runCell = useCallback(
    (row: Row, how: RunHow) => {
      const rows = rowsRef.current;
      const picked = selectionRef.current;
      // A collapsed heading is its whole section: what it hides runs with it.
      const current = picked === undefined ? undefined : widen(rows, picked);
      const group =
        current !== undefined && current.from !== current.to ? selectedRows(rows, current) : [row];
      const last = group[group.length - 1] ?? row;
      if (group.length === 1) {
        if (row.cell.cell_type === "code") void run(row);
      } else {
        const keys = group
          .filter(
            (candidate) =>
              candidate.cell.cell_type === "code" &&
              !agentWaiting(isAgentCell(candidate.cell), candidate.cell, candidate.ran),
          )
          .map((candidate) => candidate.key);
        if (keys.length > 0) {
          stopRunAll.current = false;
          void runAll({
            keys,
            rowOf: (key) => rowsRef.current.find((candidate) => candidate.key === key),
            run: runToEnd,
            stopped: () => stopRunAll.current,
          });
        }
      }
      if (how === "stay") {
        setFocus({ key: row.key, target: "cell" });
        return;
      }
      const next =
        how === "advance" ? rows[rows.findIndex((c) => c.key === last.key) + 1] : undefined;
      if (next !== undefined) {
        setSelected(next.key);
        setFocus({ key: next.key, target: "cell" });
        return;
      }
      const added = doc.add("code", last.key);
      if (added !== undefined) {
        setSelected(added);
        setFocus({ key: added, target: "editor" });
      }
    },
    [run, runToEnd, doc.add, setSelected],
  );
  const { path: shownPath } = doc;
  /** What the kernel offers at the cursor of a cell of the shown notebook. */
  const complete = useCallback(
    async (source: string, cursor: number) => {
      if (shownPath === undefined) return undefined;
      const answer = await bridge.request("notebook.complete", { path: shownPath, source, cursor });
      return answer.busy === true ? undefined : answer;
    },
    [bridge, shownPath],
  );
  const { interrupt } = runs;
  const interruptKernel = useCallback(() => {
    stopRunAll.current = true;
    interrupt();
  }, [interrupt]);

  const [restarting, setRestarting] = useState(false);
  const [restartFailure, setRestartFailure] = useState<string>();
  const restartPath = doc.path;
  /** Whether the kernel was restarted: Restart and run all goes on only when it was. */
  const restartKernel = useCallback(async (): Promise<boolean> => {
    if (restartPath === undefined) return false;
    stopRunAll.current = true;
    setRestarting(true);
    setRestartFailure(undefined);
    try {
      await bridge.request("notebook.restart", { path: restartPath });
      return true;
    } catch (error) {
      setRestartFailure(messageOf(error));
      return false;
    } finally {
      setRestarting(false);
    }
  }, [bridge, restartPath]);
  const restartBlocked =
    doc.kernel === undefined || !doc.kernel.available
      ? NO_KERNEL_TO_RESTART
      : restarting
        ? "the kernel is restarting"
        : undefined;
  // `0 0`, Restart and run all and Restart and clear outputs ask before they restart (ADR-0064, notebook-keys.html), unless the person
  // ticked "Do not ask me again"; the toolbar's and the side panel's Restart act at once, as before.
  const [askRestart, setAskRestart] = useState<RestartThen>();
  const [doNotAsk, setDoNotAsk] = useState(false);
  const remembered = useRequest("notebook.permissions.list", {});
  const restartThen = useCallback(
    async (then: RestartThen) => {
      if (!(await restartKernel())) return;
      if (then === "runAll") await runAllNotebook();
      else if (then === "clearOutputs") clearAllRef.current();
    },
    [restartKernel, runAllNotebook],
  );
  const clearAllRef = useRef<() => void>(() => undefined);
  const wantRestart = useCallback(
    (then: RestartThen) => {
      if (restartRemembered(remembered.data?.permissions ?? [])) void restartThen(then);
      else {
        setDoNotAsk(false);
        setAskRestart(then);
      }
    },
    [remembered.data, restartThen],
  );
  const confirmRestart = async (then: RestartThen) => {
    setAskRestart(undefined);
    if (doNotAsk) {
      try {
        await bridge.request("notebook.permissions.grant", { kind: "restart" });
        remembered.reload();
      } catch (error) {
        setRestartFailure(messageOf(error));
      }
    }
    await restartThen(then);
  };
  // Shift+R: the Markdown cells shown beside their source. A view's state, not the file's.
  const [sideKeys, setSideKeys] = useState<ReadonlySet<string>>(new Set());

  // Command mode (ADR-0064): the keys of JupyterLab 4 act on the selection when the focus is on a cell and not in a field.
  const { perform, undo, redo } = doc;
  const toActive = useCallback((to: Sel | undefined, edit = false) => {
    setSelection(to);
    if (to !== undefined) setFocus({ key: to.active, target: edit ? "editor" : "cell" });
  }, []);
  const apply = useCallback(
    (op: Op) => {
      const current = selectionRef.current;
      if (current === undefined) return;
      const done = perform(op, widen(rowsRef.current, current));
      if (done !== undefined) toActive(done.sel, done.edit === true);
    },
    [perform, toActive],
  );
  /** Ctrl+Shift+- in an editor: the cell ends at the cursor and the rest is a new cell, edited. */
  const split = useCallback(
    (row: Row, offset: number) => {
      const done = perform(splitAt(offset), single(row.key));
      if (done !== undefined) toActive(done.sel, true);
    },
    [perform, toActive],
  );
  const removeSelected = useCallback(
    (op: Op, current: Sel) => {
      for (const gone of selectedRows(rowsRef.current, widen(rowsRef.current, current)))
        discard(gone);
      apply(op);
    },
    [apply, discard],
  );
  const command = useCallback(
    (name: Command) => {
      const rows = rowsRef.current;
      const current = selectionRef.current;
      if (current === undefined) return;
      const choose = (to: Sel) => toActive(to);
      switch (name) {
        case "up":
          return choose(moveActive(rows, current, -1));
        case "down":
          return choose(moveActive(rows, current, 1));
        case "extendUp":
          return choose(extend(rows, current, -1));
        case "extendDown":
          return choose(extend(rows, current, 1));
        case "extendTop":
          return choose(extendToEdge(rows, current, "top"));
        case "extendBottom":
          return choose(extendToEdge(rows, current, "bottom"));
        case "selectAll":
          return choose(selectAll(rows, current));
        case "insertAbove":
          return apply(insertCell("above"));
        case "insertBelow":
          return apply(insertCell("below"));
        case "headingAbove":
          return apply(insertCell("above", "markdown", "# "));
        case "headingBelow":
          return apply(insertCell("below", "markdown", "# "));
        case "delete":
          return removeSelected(deleteCells, current);
        case "cut":
          clipboard.hold(copyOf(rows, widen(rows, current)));
          return removeSelected(deleteCells, current);
        case "copy":
          clipboard.hold(copyOf(rows, widen(rows, current)));
          return;
        case "pasteBelow":
          return apply(pasteCells(clipboard.cells, "below"));
        case "pasteAbove":
          return apply(pasteCells(clipboard.cells, "above"));
        case "undo": {
          const back = undo();
          return back && toActive(back.sel);
        }
        case "redo": {
          const again = redo();
          return again && toActive(again.sel);
        }
        case "toMarkdown":
          return apply(changeType("markdown"));
        case "toCode":
          return apply(changeType("code"));
        case "toRaw":
          return apply(changeType("raw"));
        case "heading1":
        case "heading2":
        case "heading3":
        case "heading4":
        case "heading5":
        case "heading6":
          return apply(heading(Number(name.slice(-1))));
        case "merge":
          return apply(mergeSelected);
        case "mergeAbove":
          return apply(mergeAbove);
        case "mergeBelow":
          return apply(mergeBelow);
        case "moveUp":
          return apply(moveBlock(-1));
        case "moveDown":
          return apply(moveBlock(1));
        case "lineNumbers":
          return setNumbers((on) => !on);
        case "interrupt":
          if (runs.interruptible) interruptKernel();
          return;
        case "restart":
          // `0 0` asks first, as JupyterLab does: the kernel's variables are lost.
          if (restartBlocked === undefined) wantRestart("restart");
          return;
        case "collapseAll":
          return apply(setAllCollapsed(true));
        case "expandAll":
          return apply(setAllCollapsed(false));
        case "sideBySide":
          return setSideKeys((now) => toggleSideBySide(rows, current, sideBySideKeys(rows, now)));
        case "toggleOutputs":
          return apply(toggleOutputs);
        case "headingLeft":
        case "headingRight": {
          const answer = headingKey(
            rows,
            current.active,
            name === "headingLeft" ? "left" : "right",
          );
          if (answer === undefined) return;
          if ("go" in answer) return choose(single(answer.go));
          return apply(setCollapsed(answer.collapse));
        }
      }
    },
    [
      apply,
      removeSelected,
      toActive,
      undo,
      redo,
      runs.interruptible,
      interruptKernel,
      restartBlocked,
      wantRestart,
    ],
  );
  const chord = useRef<Pending | undefined>(undefined);
  const onCommandKey = (event: React.KeyboardEvent) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    // Edit mode, and anything that takes text or is a dialog, is not command mode.
    if (
      (event.target as HTMLElement).closest(
        "input, textarea, select, [contenteditable], .src-host, dialog, [role='dialog'], form",
      )
    )
      return;
    const mapped = commandFor(event, chord.current, Date.now());
    chord.current = mapped.pending;
    if (!mapped.taken) return;
    event.preventDefault();
    if (mapped.command !== undefined) command(mapped.command);
  };

  const runAllBlocked =
    doc.kernel === undefined || !doc.kernel.available
      ? (doc.kernel?.reason ?? "no kernel is attached")
      : counts.code === 0 || cellsToRun(doc.rows).length === 0
        ? "the notebook has no code cell to run"
        : runningAll || runs.running
          ? "cells are running"
          : undefined;
  const remove = useCallback(
    (key: string, index: number) => {
      // The focus goes to the cell that takes its place, or the one before it.
      const rows = rowsRef.current;
      const next = rows[index + 1] ?? rows[index - 1];
      const gone = rows[index];
      if (gone) discard(gone);
      removeRow(key);
      if (next) setFocus({ key: next.key, target: "editor" });
    },
    [removeRow, discard],
  );
  const onMove = useCallback(
    (key: string, by: -1 | 1) => {
      // A collapsed heading moves with what it hides, and past a collapsed section whole.
      perform(moveBlock(by), widen(rowsRef.current, single(key)));
      setFocus({ key, target: by < 0 ? "up" : "down" });
    },
    [perform],
  );
  /** The chevron of a heading, or the `O` bar of an output: the same operations as the keys, on that cell. */
  const onToggleHeading = useCallback(
    (key: string) => {
      const row = rowsRef.current.find((candidate) => candidate.key === key);
      if (row === undefined) return;
      perform(setCollapsed(!headingCollapsed(row.cell)), single(key));
      setSelection(single(key));
    },
    [perform],
  );
  const onShowOutputs = useCallback(
    (key: string) => {
      perform(toggleOutputs, single(key));
      setSelection(single(key));
    },
    [perform],
  );
  const { duplicate: copyRow } = doc;
  const onDuplicate = useCallback(
    (key: string) => {
      const copy = copyRow(key);
      if (copy !== undefined) {
        setSelected(copy);
        setFocus({ key: copy, target: "editor" });
      }
    },
    [copyRow, setSelected],
  );
  /** A button that disables itself drops the focus; the cell the person was in is where they were working. */
  const saveAndReturn = async (overwrite?: string) => {
    if (selected !== undefined) setFocus({ key: selected, target: "editor" });
    await doc.save(overwrite);
  };

  const { clearOutput: clearCell } = doc;
  const clearAll = () => {
    for (const row of rowsRef.current) if (outputsOf(row.cell).length > 0) clearCell(row.key);
  };
  clearAllRef.current = clearAll;

  // Ctrl+S or ⌘S saves wherever the focus is: a cell removed with the focus on its button leaves the focus on the page.
  const { save } = doc;
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [save]);

  return (
    <>
      <SidePanel
        notebooks={doc.files.data}
        active={doc.path}
        error={createFailure ?? doc.files.error}
        onCreate={() => void newNotebook()}
        kernel={state}
        kernelInfo={doc.kernel}
        interruptible={runs.interruptible}
        restartBlocked={restartBlocked}
        onSelect={openNotebook}
        onInterrupt={interruptKernel}
        onRestart={() => void restartKernel()}
      />
      <main
        className="main"
        id={doc.path === undefined ? undefined : notebookPanelId(doc.path)}
        aria-label={
          proposing
            ? "Create an environment"
            : doc.path === undefined
              ? "Notebook"
              : `Notebook ${notebookName(doc.path)}`
        }
      >
        {!proposing && doc.tabs.length > 0 && (
          <OpenNotebooks
            paths={doc.tabs}
            active={doc.path}
            onSelect={doc.show}
            onClose={askClose}
            isDirty={doc.isDirty}
          />
        )}
        {proposing ? (
          <FirstEnvironment project={info.data?.projectName} onNotNow={() => setNotNow(true)} />
        ) : doc.path === undefined || doc.notebook === undefined ? (
          <>
            {doc.failure !== undefined && (
              <p className="notice is-error" role="alert">
                <Icon name="alert" />
                {doc.failure}
              </p>
            )}
            <p className="empty">
              {doc.files.loading || doc.path !== undefined
                ? "Loading…"
                : doc.files.data !== undefined && doc.files.data.length > 0
                  ? "Choose a notebook in the list to open it here."
                  : "Add a .ipynb file to the project to open it here."}
            </p>
          </>
        ) : (
          <>
            <Toolbar
              runs={counts}
              kernel={kernel}
              interruptible={runs.interruptible}
              runAllBlocked={runAllBlocked}
              restartBlocked={restartBlocked}
              onRunAll={() => void runAllNotebook()}
              onInterrupt={interruptKernel}
              onRestart={() => void restartKernel()}
              onRestartRunAll={() => wantRestart("runAll")}
              onRestartClearAll={() => wantRestart("clearOutputs")}
              onAdd={add}
              onClearAll={clearAll}
            />
            {(doc.failure ?? restartFailure ?? artifacts.problem) !== undefined && (
              <p className="notice is-error nb-notice" role="alert">
                <Icon name="alert" />
                {doc.failure ?? restartFailure ?? artifacts.problem}
              </p>
            )}
            {doc.conflict && (
              <div className="nb-notice">
                <ConflictCard
                  busy={doc.saving}
                  onReload={() => void doc.reload()}
                  onOverwrite={() => void saveAndReturn(doc.conflict?.revision)}
                />
              </div>
            )}
            <div className="nb-scroll">
              {/* biome-ignore lint/a11y/noStaticElementInteractions: command mode (Jupyter's keys) listens for the keys of the cells inside */}
              <div className="nb" onKeyDown={onCommandKey}>
                {doc.rows.length === 0 && (
                  <p className="empty">This notebook has no cells. Add one above.</p>
                )}
                {doc.rows.map((row, index) =>
                  hidden.has(row.key) ? null : (
                    <CellView
                      key={row.key}
                      row={row}
                      index={index}
                      count={doc.rows.length}
                      selected={marked.has(row.key)}
                      active={row.key === selected}
                      numbers={numbers}
                      dirty={doc.dirty}
                      run={runs.of(row)}
                      focus={focus?.key === row.key ? focus : undefined}
                      onFocused={onFocused}
                      onSelect={onSelect}
                      onExtend={onExtend}
                      onCollapse={onCollapse}
                      onSplit={split}
                      onText={setText}
                      onRun={run}
                      onRunCell={runCell}
                      complete={complete}
                      notebook={doc.path}
                      project={info.data?.projectName}
                      keeping={artifacts.forCell(index)}
                      onCancel={cancel}
                      onMove={onMove}
                      onDelete={remove}
                      onDuplicate={onDuplicate}
                      collapsed={headingCollapsed(row.cell)}
                      hiding={hiddenCount.get(row.key) ?? 0}
                      side={sideKeys.has(row.key)}
                      onToggleHeading={onToggleHeading}
                      onShowOutputs={onShowOutputs}
                    />
                  ),
                )}
                <div className="add-cell">
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    onClick={() => add("code")}
                  >
                    <Icon name="plus" />
                    Code
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    onClick={() => add("markdown")}
                  >
                    <Icon name="plus" />
                    Markdown
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </main>
      <NotebookDock
        path={doc.path}
        cell={place}
        waiting={agent.notRun}
        tab={dockTab}
        onTab={setDockTab}
      />
      {askRestart !== undefined &&
        (() => {
          const words = restartAsk(askRestart, baseName(doc.path ?? ""));
          return (
            <Modal
              title={words.title}
              alert
              className="restart-ask"
              onCancel={() => setAskRestart(undefined)}
            >
              <p className="dialog-note">{words.note}</p>
              <label className="ask-remember">
                <input
                  type="checkbox"
                  checked={doNotAsk}
                  onChange={(event) => setDoNotAsk(event.target.checked)}
                />
                <span>Do not ask me again</span>
              </label>
              <div className="dialog-actions">
                <button className="btn" type="button" onClick={() => setAskRestart(undefined)}>
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  type="button"
                  data-autofocus
                  onClick={() => void confirmRestart(askRestart)}
                >
                  {words.confirm}
                </button>
              </div>
            </Modal>
          );
        })()}
      {leaving !== undefined && (
        <Modal title="Leave without saving?" alert onCancel={() => setLeaving(undefined)}>
          <p className="dialog-message">
            {baseName(leaving)} has changes that are not saved. Closing it discards them.
          </p>
          <div className="dialog-actions">
            <button
              className="btn"
              type="button"
              data-autofocus
              onClick={() => setLeaving(undefined)}
            >
              Keep editing
            </button>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => {
                closeTab(leaving);
                setLeaving(undefined);
              }}
            >
              Discard changes
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
