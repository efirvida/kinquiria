import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { go, goFile, HREF } from "../../route";
import { ContextMenu } from "../../ui/ContextMenu";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { useDockDefault } from "../../ui/panels";
import { usePublishStatus } from "../../ui/viewStatus";
import type { Draft } from "../agent/AskBox";
import { cellNumber, type Offer } from "../agent/remember-rows";
import { CellView, type FocusRequest, type Made, type MenuPlace } from "./CellView";
import { agentWaiting, hasErrorOutput, richKind } from "./cellchrome";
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
import { agentCount, isAgentCell } from "./chrome";
import { clipboard } from "./clipboard";
import {
  blockEnd,
  headingCollapsed,
  headingKey,
  hiddenCounts,
  hiding,
  outputsHidden,
  setAllCollapsed,
  setCollapsed,
  toggleOutputs,
  widen,
} from "./collapse";
import { copyImage, type ImageClipboard, isImage, outputData } from "./copyout";
import { createNotebook } from "./create";
import { FirstEnvironment } from "./FirstEnvironment";
import { type KernelAsk, KernelDialog } from "./KernelDialog";
import { KeysDialog } from "./KeysDialog";
import { keptState } from "./keeping";
import { type Command, commandFor, type Pending } from "./keys";
import {
  addMenu,
  cellMenu,
  moreMenu,
  type NotebookActions,
  outputMenu,
  type Place,
  runMenu,
  type Shown,
  type Target,
  whereMenu,
} from "./menus";
import { type DockTab, NotebookDock } from "./NotebookDock";
import { NoteDialog, type NoteSubject } from "./NoteDialog";
import { Notice, type NoticeKind } from "./Notice";
import { notebookPanelId, OpenNotebooks } from "./OpenNotebooks";
import { plotsOf } from "./plots";
import type { RunHow } from "./python";
import { ReferenceDialog } from "./ReferenceDialog";
import { type RestartThen, restartRemembered } from "./restart";
import { cellsToRun, runAll } from "./runAll";
import { runOf } from "./runrecord";
import { SidePanel } from "./SidePanel";
import { sideBySideKeys, toggleSideBySide } from "./sidebyside";
import { Toolbar } from "./Toolbar";
import { baseName, type NotebookFile, notebookName, type Row, type RunInfo } from "./types";
import { useArtifacts } from "./useArtifacts";
import type { NotebookSession } from "./useNotebookSession";
import { clock } from "./when";
import { idleTime, shortVersion, whereabouts, whereText } from "./words";

/** A cell that Run all has not reached yet. */
const QUEUED: RunInfo = { phase: "running", received: 0, waiting: true };

/** An open menu of a cell, or of one of its outputs. */
interface OpenMenu {
  readonly key: string;
  readonly at: MenuPlace;
  readonly output: number | undefined;
}

/** What a note or a reference is being made of. */
interface Making {
  readonly kind: "note" | "reference";
  readonly key: string;
  readonly output: number | undefined;
}

/**
 * The place called Analysis (analysis.html): the side panel lists what the project has to run, the open one is in the middle and the
 * dock has the agent and the results. Notebooks are the only kind of document today; scripts (ADR-0073) join them here.
 */
export function NotebookShell({
  session,
}: {
  /** The open notebooks and their runs, kept above this view (`useNotebookSession`): leaving the view does not drop them. */
  session: NotebookSession;
}) {
  const { t } = useLingui();
  const { doc, runs, asking, proposing, propose } = session;
  const { save } = doc;
  const dirtyRef = useRef(doc.dirty);
  dirtyRef.current = doc.dirty;
  const saved = useCallback(async () => !dirtyRef.current || (await save()), [save]);
  const artifacts = useArtifacts(doc.path, saved);
  // The selection (ADR-0064): the active cell, which has the keyboard, and the range Shift+arrows made. Cells are selected
  // by key; a selection whose cells are gone (a reload of the file) is no selection.
  const [selection, setSelection] = useState<Sel>();
  const [numbers, setNumbers] = useState(false);
  const [scrollLong, setScrollLong] = useState(true);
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

  const [dockTab, setDockTab] = useState<DockTab>("results");
  const info = useRequest("app.info", {});
  const kernelState = whereabouts(doc.kernel, runs.running);
  const agent = agentCount(doc.rows);
  const firstKey = doc.rows[0]?.key;
  // One cell is always the selected one: the first, until the person chooses.
  const live = useMemo(
    () =>
      selection !== undefined && valid(doc.rows, selection) === selection
        ? selection
        : firstKey === undefined
          ? undefined
          : single(firstKey),
    [selection, doc.rows, firstKey],
  );
  const selected = live?.active;
  const marked = useMemo(
    () => new Set(live === undefined ? [] : selectedKeys(doc.rows, live)),
    [doc.rows, live],
  );
  // Cells under a collapsed heading are not drawn (ADR-0064); they stay in the notebook, and Run all still runs them.
  const hidden = useMemo(() => hiding(doc.rows), [doc.rows]);
  const hiddenCount = useMemo(() => hiddenCounts(doc.rows), [doc.rows]);
  const position = doc.rows.findIndex((row) => row.key === selected);
  const place = position < 0 ? undefined : position + 1;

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
  useDockDefault(380);
  const { reload: reloadFiles } = doc.files;
  const { open: openDoc } = doc;
  /** The '+' of the side list: a new notebook, listed and open in a tab. */
  const fresh = useRef<string>(undefined);
  const newNotebook = useCallback(async () => {
    setCreateFailure(
      await createNotebook({
        create: () => bridge.request("notebook.create", {}),
        reload: reloadFiles,
        open: (path) => {
          fresh.current = path;
          openDoc(path);
        },
      }),
    );
  }, [bridge, reloadFiles, openDoc]);
  // A new notebook has one empty cell, and the person is writing in it.
  useEffect(() => {
    if (fresh.current === undefined || fresh.current !== doc.path || firstKey === undefined) return;
    fresh.current = undefined;
    setFocus({ key: firstKey, target: "editor" });
  }, [doc.path, firstKey]);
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
  const add = (kind: "code" | "markdown", after = afterBlock(selected)) => {
    setGone(undefined);
    const key = doc.add(kind, after);
    if (key !== undefined) {
      setSelected(key);
      setFocus({ key, target: "editor" });
    }
  };

  const addAtEnd = (kind: "code" | "markdown") => add(kind, doc.rows.at(-1)?.key);

  const { setText } = doc;
  const { run, cancel, discard, runToEnd } = runs;

  // Run all (ADR-0051), and every run of several cells: one after another through each cell's own Run. Interrupt and
  // Restart raise `stopRunAll`, which ends the sequence after the cell that is running.
  const [queued, setQueued] = useState<readonly string[]>([]);
  const stopRunAll = useRef(false);
  const inSequence = useRef(false);
  const [sequence, setSequence] = useState(false);
  const runKeys = useCallback(
    async (keys: readonly string[]) => {
      if (inSequence.current || keys.length === 0) return;
      inSequence.current = true;
      stopRunAll.current = false;
      setSequence(true);
      setQueued(keys);
      try {
        await runAll({
          keys,
          rowOf: (key) => rowsRef.current.find((row) => row.key === key),
          run: (row) => {
            setQueued((rest) => rest.slice(rest.indexOf(row.key) + 1));
            return runToEnd(row);
          },
          stopped: () => stopRunAll.current,
        });
      } finally {
        inSequence.current = false;
        setSequence(false);
        setQueued([]);
      }
    },
    [runToEnd],
  );
  const runAllNotebook = useCallback(() => runKeys(cellsToRun(rowsRef.current)), [runKeys]);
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
        void runKeys(keys);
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
    [run, runKeys, doc.add, setSelected],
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
  /** What the name at the cursor is (Shift+Tab). */
  const help = useCallback(
    async (source: string, cursor: number) => {
      if (shownPath === undefined) return undefined;
      const answer = await bridge.request("notebook.help", { path: shownPath, source, cursor });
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
  const [kernelFailure, setKernelFailure] = useState<string>();
  const restartPath = doc.path;
  /** Whether the kernel was restarted: Restart and run all goes on only when it was. */
  const restartKernel = useCallback(async (): Promise<boolean> => {
    if (restartPath === undefined) return false;
    stopRunAll.current = true;
    setRestarting(true);
    setKernelFailure(undefined);
    try {
      await bridge.request("notebook.restart", { path: restartPath });
      return true;
    } catch (error) {
      setKernelFailure(messageOf(error));
      return false;
    } finally {
      setRestarting(false);
    }
  }, [bridge, restartPath]);
  const noKernel =
    doc.kernel?.available === true
      ? undefined
      : doc.kernel?.needsEnvironment === true || doc.kernel === undefined
        ? t`This project has no environment`
        : (doc.kernel.reason ?? t`There is no kernel`);
  const restartBlocked = noKernel ?? (restarting ? t`The kernel is restarting` : undefined);
  // Every restart asks first (ADR-0064), unless the person ticked "Do not ask me again"; to stop the kernel always asks.
  const [asked, setAsked] = useState<KernelAsk>();
  const remembered = useRequest("notebook.permissions.list", {});
  const clearAllRef = useRef<() => void>(() => undefined);
  const restartThen = useCallback(
    async (then: RestartThen) => {
      if (!(await restartKernel())) return;
      if (then === "runAll") await runAllNotebook();
      else if (then === "clearOutputs") clearAllRef.current();
    },
    [restartKernel, runAllNotebook],
  );
  const wantRestart = useCallback(
    (then: RestartThen) => {
      if (restartRemembered(remembered.data?.permissions ?? [])) void restartThen(then);
      else setAsked(then);
    },
    [remembered.data, restartThen],
  );
  // The environment the person chose while a process was running: it is used once they agree to stop that process.
  const moveTo = useRef<string>(undefined);
  const moveToEnvironment = async (name: string, stop: boolean) => {
    if (restartPath === undefined) return;
    setKernelFailure(undefined);
    try {
      await bridge.request("environments.setDefault", { name });
      if (stop) await bridge.request("notebook.shutdown", { path: restartPath });
    } catch (error) {
      setKernelFailure(messageOf(error));
    }
  };
  const confirmKernel = async (ask: KernelAsk, never: boolean) => {
    setAsked(undefined);
    if (ask === "stop") {
      stopRunAll.current = true;
      const to = moveTo.current;
      moveTo.current = undefined;
      if (to !== undefined) return moveToEnvironment(to, true);
      if (restartPath === undefined) return;
      try {
        await bridge.request("notebook.shutdown", { path: restartPath });
      } catch (error) {
        setKernelFailure(messageOf(error));
      }
      return;
    }
    if (never) {
      try {
        await bridge.request("notebook.permissions.grant", { kind: "restart" });
        remembered.reload();
      } catch (error) {
        setKernelFailure(messageOf(error));
      }
    }
    await restartThen(ask);
  };
  const environments = useRequest("environments.status", {});
  useEvent("environments.changed", () => environments.reload());
  // Shift+R: the Markdown cells shown beside their source. A view's state, not the file's.
  const [sideKeys, setSideKeys] = useState<ReadonlySet<string>>(new Set());

  // Command mode (ADR-0064): the keys of JupyterLab 4 act on the selection when the focus is on a cell and not in a field.
  const { undo, redo } = doc;
  // The agent's cell that was discarded a moment ago, by its place: the line there takes it back.
  const [gone, setGone] = useState<{ path: string; at: number }>();
  const { perform: performDoc } = doc;
  const perform = useCallback(
    (op: Op, sel: Sel) => {
      setGone(undefined);
      return performDoc(op, sel);
    },
    [performDoc],
  );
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
          setGone(undefined);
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
        case "scrollOutputs":
          return setScrollLong((on) => !on);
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
        "input, textarea, select, [contenteditable], .src-host, dialog, [role='dialog'], [role='menu'], form",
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
    noKernel ??
    (doc.conflict !== undefined
      ? t`The file changed outside the application`
      : cellsToRun(doc.rows).length === 0
        ? t`The notebook has no code to run`
        : sequence || runs.running
          ? t`Cells are running`
          : undefined);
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
    if (selected !== undefined) setFocus({ key: selected, target: "cell" });
    await doc.save(overwrite);
  };

  const { clearOutput: clearCell } = doc;
  const clearAll = () => {
    for (const row of rowsRef.current) if (outputsOf(row.cell).length > 0) clearCell(row.key);
  };
  clearAllRef.current = clearAll;

  // The menus of cells and outputs, what is made from them, and the records that are open.
  const caret = useRef<(() => { key: string; offset: number } | undefined) | undefined>(undefined);
  const caretAt = useRef<{ key: string; offset: number }>(undefined);
  const [menu, setMenu] = useState<OpenMenu>();
  const [making, setMaking] = useState<Making>();
  const [made, setMade] = useState<{ key: string; made: Made }>();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [showKeys, setShowKeys] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [offer, setOffer] = useState<Offer>();
  const askedCell =
    offer !== undefined && offer.notebook === doc.path ? cellNumber(offer) : undefined;
  // The cell that the agent asks about is shown, unless the person is writing in another one.
  const askedKey = askedCell === undefined ? undefined : doc.rows[askedCell - 1]?.key;
  useEffect(() => {
    if (askedKey === undefined || document.activeElement?.closest(".src-host") != null) return;
    setSelection(single(askedKey));
    requestAnimationFrame(() =>
      document.querySelector(".an-main .cell.is-selected")?.scrollIntoView({ block: "nearest" }),
    );
  }, [askedKey]);
  const onMenu = useCallback((key: string, at: MenuPlace, output?: number) => {
    // The menu takes the focus, and with it the cursor of the cell being written.
    caretAt.current = caret.current?.();
    setSelection((prev) => (prev?.active === key ? prev : single(key)));
    setMenu((now) =>
      now !== undefined && now.key === key && "anchor" in at ? undefined : { key, at, output },
    );
  }, []);
  const onDetails = useCallback((key: string) => {
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);
  const onNote = useCallback((key: string, output: number | undefined) => {
    setMaking({ kind: "note", key, output });
  }, []);
  const askAbout = useCallback((key: string, what: "explain" | "fix" | "other") => {
    setSelection((prev) => (prev?.active === key ? prev : single(key)));
    setDockTab("agent");
    setDraft({
      text:
        what === "explain" ? askWords.current.explain : what === "fix" ? askWords.current.fix : "",
    });
  }, []);
  const askWords = useRef({ explain: "", fix: "" });
  askWords.current = {
    explain: t`Explain this cell and its output.`,
    fix: t`Fix the error of this cell.`,
  };
  const onDiscard = useCallback(
    (key: string) => {
      const at = rowsRef.current.findIndex((row) => row.key === key);
      const row = rowsRef.current[at];
      if (row === undefined || restartPath === undefined) return;
      discard(row);
      const done = perform(deleteCells, single(key));
      setSelection(done?.sel);
      setGone({ path: restartPath, at });
    },
    [perform, discard, restartPath],
  );
  /** The outputs the menus act on: the one that was pointed at, else the last that can be kept, else the last. */
  const outputOf = (row: Row, index: number, output: number | undefined): number | undefined => {
    if (output !== undefined) return output;
    const outputs = outputsOf(row.cell);
    const keeping = artifacts.forCell(index);
    const kept = outputs.findLastIndex(
      (item, at) => richKind(item) !== undefined && keptState(keeping, at) !== "kept",
    );
    const rich = kept >= 0 ? kept : outputs.findLastIndex((item) => richKind(item) !== undefined);
    return rich >= 0 ? rich : outputs.length > 0 ? outputs.length - 1 : undefined;
  };
  const shown: Shown = { numbers, scrollLong };
  const targetOf = (key: string | undefined, output?: number): Target => {
    const index = doc.rows.findIndex((row) => row.key === key);
    const row = doc.rows[index];
    if (row === undefined)
      return {
        kind: "raw",
        running: false,
        runBlocked: t`The notebook has no code to run`,
        hasOutput: false,
        hidden: false,
        canKeep: false,
        canRefer: false,
        hasImage: false,
        hasRecord: false,
        failed: false,
        beside: false,
        writing: false,
      };
    const outputs = outputsOf(row.cell);
    const at = outputOf(row, index, output);
    const one = at === undefined ? undefined : outputs[at];
    const keeping = artifacts.forCell(index);
    return {
      kind: row.cell.cell_type,
      running: runs.of(row)?.phase === "running",
      runBlocked: runAllBlocked,
      hasOutput: outputs.length > 0,
      hidden: outputsHidden(row.cell),
      canKeep:
        one !== undefined &&
        at !== undefined &&
        (richKind(one) !== undefined ||
          keeping.candidates.some((candidate) => candidate.output === at)) &&
        keptState(keeping, at) !== "kept",
      canRefer: one !== undefined && richKind(one) !== undefined,
      hasImage: isImage(one),
      hasRecord: runOf(row.cell) !== undefined,
      failed: hasErrorOutput(outputs),
      beside: sideKeys.has(row.key),
      writing: caretAt.current?.key === row.key,
    };
  };
  /** The actions of the menus, on one cell and, when the pointer was on one, its output. */
  const actionsOn = (key: string | undefined, output?: number): NotebookActions => {
    const index = doc.rows.findIndex((row) => row.key === key);
    const row = doc.rows[index];
    const at = row === undefined ? undefined : outputOf(row, index, output);
    const one = row === undefined || at === undefined ? undefined : outputsOf(row.cell)[at];
    const make = (kind: Making["kind"]) =>
      key !== undefined &&
      setMaking({ kind, key, output: output ?? (kind === "reference" ? at : undefined) });
    return {
      command,
      edit: () => key !== undefined && setFocus({ key, target: "editor" }),
      run: (how) => row !== undefined && runCell(row, how),
      runAbove: () => void runKeys(cellsToRun(doc.rows.slice(0, Math.max(0, index)))),
      runBelow: () => void runKeys(cellsToRun(doc.rows.slice(Math.max(0, index)))),
      restartAnd: wantRestart,
      stopKernel: () => setAsked("stop"),
      cancelRun: () => row !== undefined && cancel(row),
      addPlain: () => apply(insertCell("below", "raw")),
      addText: () => add("markdown"),
      duplicate: () => {
        const copy = key === undefined ? undefined : doc.duplicate(key);
        if (copy !== undefined) toActive(single(copy));
      },
      split: () => {
        const cursor = caretAt.current;
        if (row !== undefined && cursor?.key === row.key) split(row, cursor.offset);
      },
      clearAll,
      clearOutput: () => key !== undefined && clearCell(key),
      scrollLong: () => setScrollLong((on) => !on),
      showInFiles: () => {
        goFile(doc.path);
        go("files");
      },
      keys: () => setShowKeys(true),
      details: () => key !== undefined && onDetails(key),
      keep: () => at !== undefined && void artifacts.keep(index, at),
      note: () => make("note"),
      reference: () => make("reference"),
      copyImage: () =>
        one !== undefined &&
        void copyImage(one, bridge as unknown as ImageClipboard).catch(() => undefined),
      copyData: () => one !== undefined && void copyText(outputData(one)),
      ask: (what) => key !== undefined && askAbout(key, what),
    };
  };

  const places: Place[] = (environments.data?.environments ?? [])
    .filter((env) => env.ready)
    .map((env) => ({
      name: env.name,
      version: env.pythonVersion === undefined ? undefined : shortVersion(env.pythonVersion),
      current: env.name === doc.kernel?.environment,
    }));
  const kernel = doc.kernel;
  const idle = idleTime(kernel?.idleSeconds ?? kernel?.stoppedAfterSeconds ?? 1800);
  const where = () => {
    const name = kernel?.environment;
    const version = kernel?.python === undefined ? undefined : shortVersion(kernel.python);
    const since =
      kernel?.running === true && kernel.startedAt !== undefined
        ? clock(new Date(kernel.startedAt))
        : undefined;
    const language = version === undefined ? "Python" : `Python ${version}`;
    return whereMenu(
      actionsOn(selected),
      noKernel !== undefined ? (
        `${noKernel}.`.replace(/\.\.$/, ".")
      ) : name === undefined ? (
        <Trans>
          {language}. The code runs with your own permissions, and stops by itself after {idle}{" "}
          without use.
        </Trans>
      ) : since === undefined ? (
        <Trans>
          {language} in the environment <b>{name}</b>. The code runs with your own permissions, and
          stops by itself after {idle} without use.
        </Trans>
      ) : (
        <Trans>
          {language} in the environment <b>{name}</b>, since {since}. The code runs with your own
          permissions, and stops by itself after {idle} without use.
        </Trans>
      ),
      places,
      (to) => {
        if (to === name) return;
        if (kernel?.running === true) {
          moveTo.current = to;
          setAsked("stop");
        } else void moveToEnvironment(to, false);
      },
      { none: restartBlocked, stopped: kernel?.running !== true },
    );
  };

  // The status bar says only that cells run (ADR-0075).
  const runInfo = (row: Row): RunInfo | undefined => {
    const own = runs.of(row);
    return own?.phase !== "running" && queued.includes(row.key) ? QUEUED : own;
  };
  const phases = doc.rows.map(runInfo);
  const busyAt = phases.findIndex((run) => run?.phase === "running" && run.waiting !== true);
  const waitingCells = phases.filter((run) => run?.waiting === true).length;
  const busyCell = busyAt + 1;
  const status =
    busyAt < 0
      ? undefined
      : waitingCells === 0
        ? t`Cell ${busyCell} is running`
        : plural(waitingCells, {
            one: `Cell ${busyCell} is running, # is waiting`,
            other: `Cell ${busyCell} is running, # are waiting`,
          });
  usePublishStatus(
    status === undefined
      ? { items: [], end: [] }
      : { items: [{ icon: "clock", text: status, title: status, href: HREF.notebook }], end: [] },
    status ?? "",
  );

  const failure = doc.failure ?? kernelFailure ?? artifacts.problem;
  const notice: NoticeKind | undefined =
    failure !== undefined
      ? "failure"
      : doc.conflict !== undefined
        ? "conflict"
        : kernel?.needsEnvironment === true
          ? "no-environment"
          : kernel?.stoppedAfterSeconds !== undefined && kernelState === "stopped"
            ? "stopped"
            : undefined;
  const plots = useMemo(() => plotsOf(doc.rows), [doc.rows]);
  const agentLeft = (file: NotebookFile): boolean =>
    file.path === doc.path && doc.notebook !== undefined
      ? agent.notRun > 0
      : (file.agentCells ?? 0) > 0;
  const makingIndex = doc.rows.findIndex((row) => row.key === making?.key);
  const makingRow = doc.rows[makingIndex];
  const makingOutput =
    making?.output === undefined || makingRow === undefined
      ? undefined
      : outputsOf(makingRow.cell)[making.output];
  const subject: NoteSubject =
    making?.output === undefined || makingOutput === undefined
      ? { kind: "cell" }
      : { kind: "output", output: making.output, what: richKind(makingOutput) ?? "output" };
  const keepOutput = (output: number) => artifacts.keep(makingIndex, output);
  const doneMaking = ({ title }: { title: string }) => {
    if (making === undefined) return;
    setMade({
      key: making.key,
      made: {
        kind: making.kind,
        title,
        output: making.output,
        href: HREF.map,
      },
    });
    setMaking(undefined);
    toActive(single(making.key));
  };
  const leavingName = baseName(leaving ?? "");

  // Ctrl+S or ⌘S saves wherever the focus is: a cell removed with the focus on its button leaves the focus on the page.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      } else if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "h") {
        event.preventDefault();
        setShowKeys(true);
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
        waiting={agentLeft}
        onCreate={() => void newNotebook()}
        onSelect={openNotebook}
      />
      <main
        className="main an-main"
        id={doc.path === undefined ? undefined : notebookPanelId(doc.path)}
        aria-label={
          proposing
            ? t`Create an environment`
            : doc.path === undefined
              ? t`Notebook`
              : t`Notebook ${notebookName(doc.path)}`
        }
      >
        <h1 className="sr-only">
          {proposing
            ? t`Create an environment`
            : doc.path === undefined
              ? t`Notebook`
              : notebookName(doc.path)}
        </h1>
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
          <FirstEnvironment project={info.data?.projectName} onNotNow={() => propose(false)} />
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
                ? t`Loading…`
                : doc.files.data !== undefined && doc.files.data.length > 0
                  ? t`Choose a notebook in the list to open it here.`
                  : t`Press + in the side panel to make the first notebook.`}
            </p>
          </>
        ) : (
          <>
            <Toolbar
              state={kernelState}
              where={whereText(doc.kernel, runs.running)}
              interruptible={runs.interruptible}
              runAllBlocked={runAllBlocked}
              restartBlocked={restartBlocked}
              menus={{
                run: () => runMenu(actionsOn(selected), targetOf(selected), restartBlocked),
                add: () => addMenu(actionsOn(selected)),
                where,
                more: () => moreMenu(actionsOn(selected), targetOf(selected), shown),
              }}
              onRunAll={() => void runAllNotebook()}
              onInterrupt={interruptKernel}
              onRestart={() => wantRestart("restart")}
            />
            {notice !== undefined && (
              <Notice
                kind={notice}
                failure={failure}
                idle={idleTime(kernel?.stoppedAfterSeconds ?? 0)}
                busy={doc.saving}
                onReload={() => void doc.reload()}
                onOverwrite={() => void saveAndReturn(doc.conflict?.revision)}
                onRunAll={runAllBlocked === undefined ? () => void runAllNotebook() : undefined}
                onCreate={() => propose(true)}
              />
            )}
            <div className="nb-scroll">
              {/* biome-ignore lint/a11y/noStaticElementInteractions: command mode (Jupyter's keys) listens for the keys of the cells inside */}
              <div className="nb" onKeyDown={onCommandKey}>
                {doc.rows.length === 0 && gone === undefined && (
                  <p className="empty">
                    <Trans>This notebook has no cells.</Trans>
                  </p>
                )}
                {[...doc.rows, undefined].map((row, index) => (
                  <Fragment key={row?.key ?? "end"}>
                    {gone !== undefined && gone.path === doc.path && gone.at === index && (
                      <p className="saved-line" role="status">
                        <Trans>Cell discarded.</Trans>{" "}
                        <button
                          className="btn btn-sm"
                          type="button"
                          ref={focusNow}
                          onClick={() => {
                            setGone(undefined);
                            toActive(undo()?.sel);
                          }}
                        >
                          <Trans>Undo</Trans>
                        </button>
                      </p>
                    )}
                    {row === undefined || hidden.has(row.key) ? null : (
                      <CellView
                        row={row}
                        index={index}
                        selected={marked.has(row.key)}
                        active={row.key === selected}
                        numbers={numbers}
                        scroll={scrollLong}
                        run={phases[index]}
                        focus={focus?.key === row.key ? focus : undefined}
                        onFocused={onFocused}
                        onSelect={onSelect}
                        onExtend={onExtend}
                        onCollapse={onCollapse}
                        onSplit={split}
                        onText={setText}
                        onRun={run}
                        onRunCell={runCell}
                        onMenu={onMenu}
                        menuOpen={menu?.key === row.key && "anchor" in menu.at}
                        complete={complete}
                        help={help}
                        keeping={artifacts.forCell(index)}
                        environment={kernel?.environment}
                        made={made?.key === row.key ? made.made : undefined}
                        asked={askedCell === index + 1}
                        details={open.has(row.key)}
                        onDetails={onDetails}
                        onNote={onNote}
                        onAsk={askAbout}
                        onDiscard={onDiscard}
                        collapsed={headingCollapsed(row.cell)}
                        hiding={hiddenCount.get(row.key) ?? 0}
                        side={sideKeys.has(row.key)}
                        onToggleHeading={onToggleHeading}
                        onShowOutputs={onShowOutputs}
                        caret={caret}
                      />
                    )}
                  </Fragment>
                ))}
                <div className="add-cell">
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    onClick={() => addAtEnd("code")}
                  >
                    <Icon name="plus" />
                    <Trans>Code</Trans>
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    onClick={() => addAtEnd("markdown")}
                  >
                    <Icon name="plus" />
                    <Trans>Text</Trans>
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </main>
      {!proposing && (
        <NotebookDock
          path={doc.path}
          cell={place}
          notRun={agent.notRun}
          state={kernelState}
          plots={plots}
          onPlot={(plot) => {
            if (hidden.has(plot.key)) doc.reveal(plot.key);
            toActive(single(plot.key));
          }}
          tab={dockTab}
          onTab={setDockTab}
          draft={draft}
          onAsked={setOffer}
        />
      )}
      {menu !== undefined && (
        <ContextMenu
          key={`${menu.key}-${menu.output ?? ""}`}
          look="actions"
          label={menu.output === undefined ? t`Cell` : t`Output`}
          {...("anchor" in menu.at ? { anchor: menu.at.anchor, x: 0, y: 0 } : menu.at)}
          align="end"
          items={
            menu.output === undefined
              ? cellMenu(actionsOn(menu.key), targetOf(menu.key))
              : outputMenu(actionsOn(menu.key, menu.output), targetOf(menu.key, menu.output))
          }
          onClose={(restore) => {
            if (restore) setFocus({ key: menu.key, target: "cell" });
            setMenu(undefined);
          }}
        />
      )}
      {createPortal(
        <>
          {asked !== undefined && doc.path !== undefined && (
            <KernelDialog
              ask={asked}
              path={doc.path}
              running={runs.running}
              onCancel={() => {
                moveTo.current = undefined;
                setAsked(undefined);
              }}
              onConfirm={(never) => void confirmKernel(asked, never)}
            />
          )}
          {showKeys && <KeysDialog onClose={() => setShowKeys(false)} />}
          {making !== undefined &&
            makingRow !== undefined &&
            doc.path !== undefined &&
            (making.kind === "note" ? (
              <NoteDialog
                notebook={doc.path}
                cellIndex={makingIndex}
                ranAt={runOf(makingRow.cell)?.at}
                subject={subject}
                keep={keepOutput}
                onCancel={() => setMaking(undefined)}
                onMade={doneMaking}
              />
            ) : (
              <ReferenceDialog
                notebook={doc.path}
                cellIndex={makingIndex}
                output={making.output ?? 0}
                what={subject.kind === "output" && subject.what === "table" ? "table" : "figure"}
                keep={keepOutput}
                onCancel={() => setMaking(undefined)}
                onMade={doneMaking}
              />
            ))}
          {leaving !== undefined && (
            <Modal title={t`Leave without saving?`} alert onCancel={() => setLeaving(undefined)}>
              <p className="dialog-message">
                <Trans>
                  {leavingName} has changes that are not saved. Closing it discards them.
                </Trans>
              </p>
              <div className="dialog-actions">
                <button
                  className="btn"
                  type="button"
                  data-autofocus
                  onClick={() => setLeaving(undefined)}
                >
                  <Trans>Keep editing</Trans>
                </button>
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => {
                    closeTab(leaving);
                    setLeaving(undefined);
                  }}
                >
                  <Trans>Discard changes</Trans>
                </button>
              </div>
            </Modal>
          )}
        </>,
        document.body,
      )}
    </>
  );
}

const focusNow = (button: HTMLButtonElement | null) => button?.focus();
