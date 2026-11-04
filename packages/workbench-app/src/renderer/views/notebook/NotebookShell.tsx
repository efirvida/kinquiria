import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import type { ViewStatus } from "../../ui/StatusBar";
import "./chrome.css";
import { ConflictCard } from "../manuscript/ConflictCard";
import { CellView, type FocusRequest } from "./CellView";
import { outputsOf } from "./cells";
import {
  agentCount,
  kernelLine,
  kernelState,
  languageOf,
  notebookStatus,
  runCount,
} from "./chrome";
import { NO_KERNEL_TO_RESTART } from "./controls";
import { createNotebook } from "./create";
import { FirstEnvironment } from "./FirstEnvironment";
import { NotebookDock } from "./NotebookDock";
import { notebookPanelId, OpenNotebooks } from "./OpenNotebooks";
import { cellsToRun, runAll } from "./runAll";
import { SidePanel } from "./SidePanel";
import { Toolbar } from "./Toolbar";
import { baseName, notebookName, type Row } from "./types";
import { useArtifacts } from "./useArtifacts";
import { useNotebook } from "./useNotebook";
import { useRuns } from "./useRuns";

/** The Notebooks activity: the project's notebooks beside the open one, cells full width. */
export function NotebookShell({ onStatus }: { onStatus(status: ViewStatus): void }) {
  const doc = useNotebook();
  const runs = useRuns(doc.path, doc.docOf);
  const artifacts = useArtifacts(doc.path, doc.dirty);
  const [selected, setSelected] = useState<string>();
  const [focus, setFocus] = useState<FocusRequest>();
  const [leaving, setLeaving] = useState<string>();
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

  const add = (kind: "code" | "markdown") => {
    const key = doc.add(kind, selected);
    if (key !== undefined) {
      setSelected(key);
      setFocus({ key, target: "editor" });
    }
  };

  const { remove: removeRow, move, setText } = doc;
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
   * Ctrl/⌘+Enter runs the cell where it is; Shift+Enter runs it and goes to the next, or adds one at the end
   * (as Jupyter does). A Markdown cell "runs" by being read again.
   */
  const runCell = useCallback(
    (row: Row, advance: boolean) => {
      if (row.cell.cell_type === "code") void run(row);
      if (!advance) {
        setFocus({ key: row.key, target: "cell" });
        return;
      }
      const rows = rowsRef.current;
      const next = rows[rows.findIndex((candidate) => candidate.key === row.key) + 1];
      if (next !== undefined) {
        setSelected(next.key);
        setFocus({ key: next.key, target: "cell" });
        return;
      }
      const added = doc.add("code", row.key);
      if (added !== undefined) {
        setSelected(added);
        setFocus({ key: added, target: "editor" });
      }
    },
    [run, doc.add],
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
  const restartKernel = useCallback(async () => {
    if (restartPath === undefined) return;
    stopRunAll.current = true;
    setRestarting(true);
    setRestartFailure(undefined);
    try {
      await bridge.request("notebook.restart", { path: restartPath });
    } catch (error) {
      setRestartFailure(messageOf(error));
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
      move(key, by);
      setFocus({ key, target: by < 0 ? "up" : "down" });
    },
    [move],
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
    [copyRow],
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
              <div className="nb">
                {doc.rows.length === 0 && (
                  <p className="empty">This notebook has no cells. Add one above.</p>
                )}
                {doc.rows.map((row, index) => (
                  <CellView
                    key={row.key}
                    row={row}
                    index={index}
                    count={doc.rows.length}
                    selected={row.key === selected}
                    dirty={doc.dirty}
                    run={runs.of(row)}
                    focus={focus?.key === row.key ? focus : undefined}
                    onFocused={onFocused}
                    onSelect={setSelected}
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
                  />
                ))}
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
