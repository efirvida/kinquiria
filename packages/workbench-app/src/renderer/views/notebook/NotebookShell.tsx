import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, useBridge } from "../../bridge/bridge";
import { browserPage } from "../../bridge/native";
import { agentWaiting, hasErrorOutput, richKind } from "../../outputs/cellchrome";
import { outputsOf } from "../../outputs/cells";
import { keptState } from "../../outputs/keeping";
import { notebookName, type Row, type RunInfo } from "../../outputs/types";
import { go, goFile, HREF, noteHref } from "../../route";
import { useLooking, useLookingIn } from "../../shell/looking";
import { copyText, type ImageClipboard } from "../../ui/clipboard";
import { Failure } from "../../ui/Failure";
import { openHelp } from "../../ui/HelpButton";
import { Icon } from "../../ui/Icon";
import { Menu, type MenuPlace } from "../../ui/Menu";
import { NoteDialog } from "../../ui/NoteDialog";
import { usePublishStatus } from "../../ui/viewStatus";
import type { Draft } from "../agent/AskBox";
import { cellNumber, type Offer } from "../agent/remember-rows";
import { Dock, type DockTab } from "../analysis/Dock";
import { type Elsewhere, FarNotice, useFarKernel } from "../analysis/far/FarKernel";
import { farPath, inWords, ownPath } from "../analysis/far/far-bridge";
import { type Fresh, writesElsewhere } from "../analysis/fresh";
import { JobDialog } from "../analysis/JobDialog";
import { Jobs } from "../analysis/Jobs";
import { Notice, type NoticeKind } from "../analysis/Notice";
import { documentPanelId } from "../analysis/OpenTabs";
import { farWhereMenu, whereMenu, whereNote } from "../analysis/placeMenus";
import type { AskedCell } from "../analysis/useAnalysis";
import { useKernel } from "../analysis/useKernel";
import { useSentAgain } from "../analysis/useSentAgain";
import { Results, Variables } from "../analysis/Variables";
import { CellView, type FocusRequest, type Made } from "./CellView";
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
import { copyImage, isImage, outputData } from "./copyout";
import { type Command, commandFor, type Pending } from "./keys";
import { notebookLanguage } from "./language";
import {
  addMenu,
  cellMenu,
  moreMenu,
  type NotebookActions,
  outputMenu,
  runMenu,
  type Shown,
  type Target,
} from "./menus";
import { type NoteSubject, noteWords } from "./noteWords";
import { PlotList } from "./PlotList";
import { plotsOf } from "./plots";
import type { RunHow } from "./python";
import { ReferenceDialog } from "./ReferenceDialog";
import { cellsToRun, runAll } from "./runAll";
import { runOf } from "./runrecord";
import { sideBySideKeys, toggleSideBySide } from "./sidebyside";
import { Toolbar } from "./Toolbar";
import { useArtifacts } from "./useArtifacts";
import type { NotebookSession } from "./useNotebookSession";
import { idleTime, waitsIn, whereabouts, whereText } from "./words";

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

/** A notebook of Analysis (notebook.html): its cells in the middle, and the agent and the results in the dock. */
export function NotebookShell({
  session,
  tabs,
  fresh,
  asked,
  onShown,
  dockTab,
  onDockTab,
  elsewhere,
}: {
  /** The open notebooks and their runs, kept above this view: leaving the view does not drop them. */
  session: NotebookSession;
  /** The tabs of what is open in the place. */
  tabs: ReactNode;
  /** The notebook just made, if any: its first cell is where the person writes. */
  fresh: { current: Fresh | undefined };
  /** The cell that was asked for with a notebook (the one that made a kept result): it is the selected one, once. */
  asked?: AskedCell | undefined;
  onShown?(): void;
  /** The tab of the dock, which stays from one document to another. */
  dockTab: DockTab;
  onDockTab(tab: DockTab): void;
  /** It is in a folder of another computer: what needs the project is not there. */
  elsewhere?: Elsewhere;
}) {
  const { t } = useLingui();
  const { doc, runs } = session;
  const { save } = doc;
  const dirtyRef = useRef(doc.dirty);
  dirtyRef.current = doc.dirty;
  const saved = useCallback(async () => !dirtyRef.current || (await save()), [save]);
  const [labStarting, setLabStarting] = useState(false);
  /** What went wrong the last time JupyterLab was asked for, and for which notebook. */
  const [labFailure, setLabFailure] = useState<{ path: string; words: string }>();
  const artifacts = useArtifacts(doc.path, saved);
  useLooking(
    elsewhere !== undefined
      ? undefined
      : doc.path === undefined
        ? {}
        : { file: { path: doc.path } },
  );
  // The selection (ADR-0064): the active cell, which has the keyboard, and the range Shift+arrows made. Cells are selected
  // by key; a selection whose cells are gone (a reload of the file) is no selection.
  const [selection, setSelection] = useState<Sel>();
  const [numbers, setNumbers] = useState(false);
  const [scrollLong, setScrollLong] = useState(true);
  const [focus, setFocus] = useState<FocusRequest>();
  const onFocused = useCallback(() => setFocus(undefined), []);

  const kernelState = whereabouts(doc.kernel, runs.running);
  const language = notebookLanguage(doc.notebook);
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
  const first = doc.rows.findIndex(({ key }) => key === live?.from);
  useLookingIn(
    doc.path,
    first < 0 ? undefined : { cells: { from: first, to: first + marked.size - 1 } },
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

  const bridge = useBridge();
  // A new notebook has one empty cell, and the person is writing in it.
  useEffect(() => {
    const made = fresh.current;
    if (made === undefined || made.path !== doc.path || firstKey === undefined) return;
    fresh.current = undefined;
    if (!writesElsewhere(made)) setFocus({ key: firstKey, target: "editor" });
  }, [doc.path, firstKey, fresh]);
  // The notebook was opened from a result it made: the cell that made it is the one selected and on the screen.
  useEffect(() => {
    if (asked === undefined || asked.path !== doc.path || firstKey === undefined) return;
    const rows = rowsRef.current;
    const row =
      (asked.id === undefined ? undefined : rows.find(({ cell }) => cell.id === asked.id)) ??
      (asked.number === undefined ? undefined : rows[asked.number - 1]);
    onShown?.();
    if (row === undefined) return;
    setSelection(single(row.key));
    requestAnimationFrame(() =>
      document.querySelector(".an-main .cell.is-selected")?.scrollIntoView({ block: "nearest" }),
    );
  }, [asked, doc.path, firstKey, onShown]);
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
  const { run: runNow, cancel, discard, runToEnd } = runs;
  const far = useFarKernel(elsewhere, doc.kernel, doc.refreshKernel);
  const ready = useRef(far.ready);
  ready.current = far.ready;
  /** Runs a cell; on another computer, what its kernel asks for is said before the first one. */
  const run = useCallback(
    async (row: Row) => {
      if (await ready.current()) await runNow(row);
    },
    [runNow],
  );

  // Run all (ADR-0051), and every run of several cells: one after another through each cell's own Run. Interrupt and
  // Restart raise `stopRunAll`, which ends the sequence after the cell that is running.
  const [queued, setQueued] = useState<readonly string[]>([]);
  const stopRunAll = useRef(false);
  const inSequence = useRef(false);
  const [sequence, setSequence] = useState(false);
  const runKeys = useCallback(
    async (keys: readonly string[]) => {
      if (inSequence.current || keys.length === 0) return;
      if (!(await ready.current())) return;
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

  const clearAllRef = useRef<() => void>(() => undefined);
  const source = useMemo(
    () => (doc.path === undefined ? undefined : { path: doc.path }),
    [doc.path],
  );
  const control = useKernel({
    source,
    kernel: doc.kernel,
    running: runs.running,
    onStop: () => {
      stopRunAll.current = true;
    },
    go: async (then, restart) => {
      if (!(await restart())) return;
      if (then === "runAll") await runAllNotebook();
      else if (then === "clearOutputs") clearAllRef.current();
    },
  });
  const { none: noKernel, blocked: restartBlocked, want: wantRestart } = control;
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
  const [jobsStarted, setJobsStarted] = useState(0);
  /** The cell a job is being made of, by its place. */
  const [jobOf, setJobOf] = useState<number>();
  const again = useSentAgain(doc.path, (job) => setJobOf((job.cells ?? 1) - 1));
  const [draft, setDraft] = useState<Draft>();
  const [offer, setOffer] = useState<Offer>();
  const askedCell =
    offer !== undefined &&
    (offer.there === undefined ? offer.notebook : farPath(offer.there.folder, offer.notebook)) ===
      doc.path
      ? cellNumber(offer)
      : undefined;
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
      now !== undefined && now.key === key && "opener" in at ? undefined : { key, at, output },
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
  const askAbout = useCallback(
    (key: string, what: "explain" | "fix" | "other") => {
      setSelection((prev) => (prev?.active === key ? prev : single(key)));
      onDockTab("agent");
      setDraft({
        text:
          what === "explain"
            ? askWords.current.explain
            : what === "fix"
              ? askWords.current.fix
              : "",
      });
    },
    [onDockTab],
  );
  const askWords = useRef({ explain: "", fix: "" });
  askWords.current = {
    explain: t`Explain this cell and its output.`,
    fix: t`Fix the error of this cell.`,
  };
  const onDiscard = useCallback(
    (key: string) => {
      const at = rowsRef.current.findIndex((row) => row.key === key);
      const row = rowsRef.current[at];
      if (row === undefined || shownPath === undefined) return;
      discard(row);
      const done = perform(deleteCells, single(key));
      setSelection(done?.sel);
      setGone({ path: shownPath, at });
    },
    [perform, discard, shownPath],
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
        jobBlocked: t`The notebook has no code to run`,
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
      jobBlocked:
        runAllBlocked ?? (row.cell.cell_type === "code" ? undefined : t`This is not a code cell`),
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
  /** What only a notebook of the project can do. */
  const project = (act: () => void) => (elsewhere === undefined ? act : undefined);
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
      asJob: project(() => index >= 0 && setJobOf(index)),
      restartAnd: wantRestart,
      stopKernel: control.stop,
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
      showInFiles: project(() => {
        goFile(doc.path);
        go("files");
      }),
      openLab: project(() => void openLab()),
      keys: openHelp,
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

  const { kernel } = doc;
  const labPlace = kernel?.environment ?? "";
  const noLab =
    kernel === undefined || kernel.needsEnvironment === true
      ? noKernel
      : labStarting
        ? t`JupyterLab is starting`
        : kernel.jupyterLab !== true
          ? labPlace === ""
            ? t`JupyterLab is opened from an environment`
            : t`JupyterLab is not in ${labPlace}. Add the package jupyterlab in Environments`
          : undefined;
  /** What is written is saved first: JupyterLab reads the file. */
  const openLab = async () => {
    const { path } = doc;
    if (path === undefined) return;
    const page = browserPage(bridge);
    setLabFailure(undefined);
    setLabStarting(true);
    try {
      if (await saved()) page.go((await bridge.request("notebook.openLab", { path })).url);
      else page.drop();
    } catch (error) {
      page.drop();
      setLabFailure({ path, words: messageOf(error) });
    } finally {
      setLabStarting(false);
    }
  };
  const where = () => {
    const both = {
      own: [
        {
          label: t`Restart and clear outputs…`,
          run: () => wantRestart("clearOutputs"),
          reason: restartBlocked,
        },
      ],
      blocked: restartBlocked,
      onRestart: () => wantRestart("restart"),
      onStop: control.stop,
    };
    return kernel?.computer !== undefined
      ? farWhereMenu({ ...both, kernel, key: "0  0", onAsks: far.change })
      : whereMenu({
          ...both,
          note: whereNote(kernel, noKernel),
          key: "0  0",
          places: control.places,
          stopped: kernel?.running !== true,
          onUse: control.use,
        });
  };

  // The status bar says only that cells run (ADR-0075).
  const runInfo = (row: Row): RunInfo | undefined => {
    const own = runs.of(row, kernelState === "waiting");
    return own?.phase !== "running" && queued.includes(row.key) ? QUEUED : own;
  };
  const phases = doc.rows.map(runInfo);
  const busyAt = phases.findIndex((run) => run?.phase === "running" && run.waiting !== true);
  const waitingCells = phases.filter((run) => run?.waiting === true).length;
  const busyCell = busyAt + 1;
  const { computer = "" } = kernel ?? {};
  const status =
    kernelState === "waiting"
      ? waitsIn(computer, kernel?.waitsFor)
      : busyAt < 0
        ? labStarting
          ? t`JupyterLab is starting`
          : undefined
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

  const failure =
    doc.failure ??
    control.failure ??
    artifacts.problem ??
    (labFailure?.path === doc.path ? labFailure?.words : undefined);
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
  const troubled =
    kernel?.missingPackage !== undefined ||
    kernelState === "away" ||
    (kernel?.waitsFor ?? "") !== "";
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
  /** The figure or the table a note is about is kept with it. */
  const makeNote = async (note: { title: string; text: string; tags: string[] }) => {
    const artifact =
      subject.kind === "output" && subject.what !== "output"
        ? await keepOutput(subject.output)
        : undefined;
    return bridge.request("references.create", {
      from: "notebook",
      ...note,
      anchor: {
        notebook: doc.path ?? "",
        cellIndex: makingIndex,
        ...(subject.kind === "output"
          ? { output: subject.output, ...(artifact === undefined ? {} : { artifact }) }
          : {}),
      },
    });
  };
  const name = notebookName(doc.path ?? "");
  const doneMaking = ({ title, path }: { title: string; path: string }) => {
    if (making === undefined) return;
    setMade({
      key: making.key,
      made: {
        kind: making.kind,
        title,
        output: making.output,
        href: noteHref(path),
      },
    });
    setMaking(undefined);
    toActive(single(making.key));
  };

  // Ctrl+S or ⌘S saves wherever the focus is: a cell removed with the focus on its button leaves the focus on the page.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      } else if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "h") {
        event.preventDefault();
        openHelp();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [save]);

  return (
    <>
      <main
        className="main an-main"
        id={elsewhere?.panel ?? (doc.path === undefined ? undefined : documentPanelId(doc.path))}
        aria-label={doc.path === undefined ? t`Notebook` : t`Notebook ${notebookName(doc.path)}`}
      >
        <h1 className="sr-only">{doc.path === undefined ? t`Notebook` : notebookName(doc.path)}</h1>
        {tabs}
        {doc.path === undefined || doc.notebook === undefined ? (
          <>
            {doc.failure !== undefined && <Failure>{doc.failure}</Failure>}
            <p className="empty">
              <Trans>Loading…</Trans>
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
                more: () => moreMenu(actionsOn(selected), targetOf(selected), shown, noLab),
              }}
              onRunAll={() => void runAllNotebook()}
              onInterrupt={interruptKernel}
              onRestart={() => wantRestart("restart")}
            />
            {elsewhere !== undefined &&
              kernel !== undefined &&
              notice === undefined &&
              troubled && (
                <FarNotice
                  of="notebook"
                  kernel={kernel}
                  onStop={control.stopNow}
                  onTerminal={elsewhere.onTerminal}
                />
              )}
            {notice !== undefined && (
              <Notice
                of="notebook"
                kind={notice}
                failure={failure}
                idle={idleTime(kernel?.stoppedAfterSeconds ?? 0)}
                busy={doc.saving}
                onReload={() => void doc.reload()}
                onOverwrite={() => void saveAndReturn(doc.conflict?.revision)}
                onRun={runAllBlocked === undefined ? () => void runAllNotebook() : undefined}
                onCreate={() => session.propose(true)}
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
                        language={language}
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
                        menuOpen={menu?.key === row.key && "opener" in menu.at}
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
        {elsewhere?.under}
      </main>
      <Dock
        bridge={elsewhere?.project}
        path={doc.path}
        placeholder={t`Ask about this notebook`}
        about={place === undefined ? name : t`Cell ${place} of ${name}`}
        here={place === undefined ? undefined : t`cell ${place}`}
        subject={`About the notebook ${elsewhere === undefined ? doc.path : ownPath(doc.path ?? "")}${place === undefined ? "" : `, cell ${place}`}${elsewhere === undefined ? "" : `,${inWords(elsewhere.folder)}`}`}
        notRun={agent.notRun}
        tab={dockTab}
        onTab={onDockTab}
        draft={draft}
        onAsked={setOffer}
      >
        <Results label={t`Results of the kernel`}>
          <Variables key={doc.path} source={source} state={kernelState} language={language} />
          <PlotList
            plots={plots}
            onPlot={(plot) => {
              if (hidden.has(plot.key)) doc.reveal(plot.key);
              toActive(single(plot.key));
            }}
          />
          {doc.path !== undefined && elsewhere === undefined && (
            <Jobs key={`j${doc.path}`} path={doc.path} of="notebook" started={jobsStarted} />
          )}
        </Results>
      </Dock>
      {menu !== undefined && (
        <Menu
          key={`${menu.key}-${menu.output ?? ""}`}
          look="analysis"
          label={menu.output === undefined ? t`Cell` : t`Output`}
          at={menu.at}
          rows={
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
          {control.dialog}
          {far.dialog}
          {jobOf !== undefined && doc.path !== undefined && (
            <JobDialog
              path={doc.path}
              cell={jobOf + 1}
              ready={saved}
              again={again.job}
              onClose={(started) => {
                setJobOf(undefined);
                again.clear();
                if (!started) return;
                setJobsStarted((many) => many + 1);
                onDockTab("results");
              }}
            />
          )}
          {making !== undefined &&
            makingRow !== undefined &&
            doc.path !== undefined &&
            (making.kind === "note" ? (
              <NoteDialog
                {...noteWords(doc.path, makingIndex + 1, runOf(makingRow.cell)?.at, subject)}
                create={makeNote}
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
        </>,
        document.body,
      )}
    </>
  );
}

const focusNow = (button: HTMLButtonElement | null) => button?.focus();
