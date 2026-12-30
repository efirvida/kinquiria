import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { agentWaiting, countOf, type Outcome, outcomeOf } from "../../outputs/cellchrome";
import { outputsOf, textOf } from "../../outputs/cells";
import type { Keeping } from "../../outputs/keeping";
import { Outputs } from "../../outputs/Outputs";
import type { Row, RunInfo } from "../../outputs/types";
import { Icon } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import type { MenuPlace } from "../../ui/Menu";
import { tipNow } from "../../ui/own-keys";
import { StdinField } from "../analysis/StdinField";
import { AgentNote } from "./AgentNote";
import { CodeEditor, type FocusHandle } from "./CodeEditor";
import { agentWroteAt, agentWroteIn, isAgentCell } from "./chrome";
import { headingLevel, outputsHidden } from "./collapse";
import { highlightCode, linesOf } from "./highlight";
import { languageName } from "./language";
import type { Completions, HelpAnswer, RunHow } from "./python";
import { RunDetails } from "./RunDetails";
import { duration, runOf, type StoredRun } from "./runrecord";
import { textMark } from "./textmark";
import { cellName, endedIn } from "./words";

/** Where the focus goes after an action that removed or moved the button that had it. */
export interface FocusRequest {
  key: string;
  target: "editor" | "cell";
  /** The editor opens on this line. */
  line?: number;
}

/** What was made from a cell or one of its outputs, for the line that says so. */
export interface Made {
  readonly title: string;
  readonly href: string;
  readonly kind: "note" | "reference";
  /** The output it was made from; none for the cell itself. */
  readonly output: number | undefined;
}

/** Where a menu was asked for: at the pointer, or under the button that opens it. */

/** How long the running cell has been going. Not read out each second. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="cell-state tnum" role="status" aria-live="off">
      {duration(Math.max(1, Math.round((now - since) / 1000)))}
    </span>
  );
}

/** The line under a cell's number: how its last run ended, which opens its record, or what it does now. */
function GutterState({
  outcome,
  run,
  stored,
  empty,
  asked,
  stale,
  open,
  detailsId,
  onDetails,
}: {
  outcome: Outcome;
  run: RunInfo | undefined;
  stored: StoredRun | undefined;
  empty: boolean;
  /** The agent asks to run or change this cell. */
  asked: boolean;
  /** The text is not the one that ran. */
  stale: boolean;
  open: boolean;
  detailsId: string;
  onDetails(): void;
}) {
  const { t } = useLingui();
  if (outcome === "running") {
    if (run?.input !== undefined)
      return (
        <span className="cell-state">
          <Trans>asking</Trans>
        </span>
      );
    if (run?.waiting === true || run?.since === undefined)
      return (
        <span className="cell-state">
          <Trans>waiting</Trans>
        </span>
      );
    return <Elapsed since={run.since} />;
  }
  if (outcome === "none" || run?.phase === "unavailable" || run?.phase === "failed")
    return empty ? null : <span className="cell-state">{asked ? t`asking` : t`not run`}</span>;
  if (stored === undefined) return null;
  const ended = endedIn(outcome, stored.wallSeconds);
  const label = t`${ended}. Run details`;
  return (
    <>
      <button
        className={`cell-time${outcome === "fail" ? " is-fail" : ""} tnum`}
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        aria-label={label}
        title={label}
        onClick={onDetails}
      >
        <Icon name={outcome === "fail" ? "alert" : outcome === "stopped" ? "stop" : "check"} />
        {duration(stored.wallSeconds)}
      </button>
      {stale && (
        <span
          className="cell-stale"
          title={t`The cell changed after it ran, so this output is from an earlier text`}
        >
          <Trans>changed since</Trans>
        </span>
      )}
    </>
  );
}

/** One cell: its source, its tools, its run and its outputs. Nothing here writes; the shell holds the cells. */
export const CellView = memo(function CellView({
  row,
  index,
  selected,
  active,
  numbers,
  scroll,
  language,
  run,
  focus,
  onFocused,
  onSelect,
  onExtend,
  onCollapse,
  onText,
  onRun,
  onRunCell,
  onSplit,
  onMenu,
  menuOpen,
  complete,
  help,
  keeping,
  environment,
  made,
  asked,
  details,
  onDetails,
  onNote,
  onAsk,
  onDiscard,
  collapsed,
  hiding,
  side,
  onToggleHeading,
  onShowOutputs,
  caret,
}: {
  row: Row;
  index: number;
  /** In the selection (one cell, or several: Shift+arrows, Shift+click, Ctrl/⌘+A). */
  selected: boolean;
  /** The selection's active cell: the one with the keyboard, its tools and its editor. */
  active: boolean;
  /** Line numbers are shown in the cells that are read (Shift+L); the editor always has them. */
  numbers: boolean;
  /** Long outputs scroll in their own box (Shift+O). */
  scroll: boolean;
  /** The language of its code, in lower case. */
  language: string;
  run: RunInfo | undefined;
  focus: FocusRequest | undefined;
  onFocused(): void;
  /** The cell took the focus: it is the selection, unless it is the active cell already. */
  onSelect(key: string): void;
  /** Shift+click: the selection extends to this cell. */
  onExtend(key: string): void;
  /** The cell is being edited: a selection of several is only this cell now. */
  onCollapse(key: string): void;
  onText(key: string, text: string): void;
  onRun(row: Row): void;
  /** Ctrl/⌘+Enter (stay), Shift+Enter (advance) or Alt+Enter (insert below) on a cell: it runs, and the person goes where the key says. */
  onRunCell(row: Row, how: RunHow): void;
  /** Ctrl+Shift+- in the editor, at this offset of the text. */
  onSplit(row: Row, offset: number): void;
  /** The menu of the cell, or of the output the pointer is on. */
  onMenu(key: string, at: MenuPlace, output?: number): void;
  /** The menu under this cell's "…" is open. */
  menuOpen: boolean;
  complete?(source: string, cursor: number): Promise<Completions | undefined>;
  /** What the name at the cursor is (Shift+Tab). */
  help?(source: string, cursor: number): Promise<HelpAnswer | undefined>;
  /** What this cell's outputs can keep as files, and what is kept. */
  keeping: Keeping | undefined;
  environment: string | undefined;
  /** The note or the reference just made from this cell. */
  made: Made | undefined;
  /** The agent asks, in its tab, to run or change this cell. */
  asked: boolean;
  /** The record of the last run is open. */
  details: boolean;
  onDetails(key: string): void;
  /** Without these, what the cell makes is not of the project: it is not kept, written about or asked about. */
  onNote: ((key: string, output: number | undefined) => void) | undefined;
  onAsk: ((key: string, what: "fix") => void) | undefined;
  /** The agent's cell is not wanted. */
  onDiscard(key: string): void;
  /** A heading whose section is folded (JupyterLab's `heading_collapsed`), and how many cells it hides. */
  collapsed: boolean;
  hiding: number;
  /** A Markdown cell drawn beside its source (Shift+R). */
  side: boolean;
  /** The chevron of a heading. */
  onToggleHeading(key: string): void;
  /** The line that stands for hidden outputs (`O`): shows them. */
  onShowOutputs(key: string): void;
  /** Where the cursor is in the text of the cell being written, for "Split at the cursor" of the menus. */
  caret: { current: (() => { key: string; offset: number } | undefined) | undefined };
}) {
  const { t } = useLingui();
  const { cell, key: rowKey } = row;
  const number = index + 1;
  const isCode = cell.cell_type === "code";
  const editor = useRef<FocusHandle>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const section = useRef<HTMLElement>(null);
  const outputs = outputsOf(cell);
  // `O` hides the outputs (JupyterLab's `outputs_hidden`); a cell that asks for input() shows its field.
  const hideOutputs = outputsHidden(cell) && outputs.length > 0 && run?.input === undefined;
  const running = run?.phase === "running";
  const agent = isAgentCell(cell);
  // A run in this session, or outputs the file holds, mean the agent's cell has been run even when the file keeps no count.
  const waiting = agentWaiting(agent, cell, row.ran) && run === undefined && outputs.length === 0;
  const wrote = waiting ? agentWroteAt(cell) : undefined;
  const outcome = outcomeOf(cell, row.ran, outputs, run?.phase);
  const ranCount = countOf(cell);
  const stored = runOf(cell);
  const source = textOf(cell);
  const empty = source.trim() === "";
  const heading = headingLevel(cell) !== undefined;
  const detailsId = `details-${number}`;
  const stale = stored?.source !== undefined && stored.source !== textMark(source);
  const label = cellName({
    kind: cell.cell_type,
    number,
    heading,
    side,
    agent,
    empty,
    count: ranCount,
    outcome,
    waiting: run?.waiting === true,
    asking: run?.input !== undefined,
    selected,
  });

  // A cell is read until the person edits it: Enter on the cell, a double click, or Edit on the agent's cell.
  const [editing, setEditing] = useState(false);
  const [toEdit, setToEdit] = useState<{ line?: number }>();
  const edit = useCallback(
    (line?: number) => {
      setEditing(true);
      setToEdit(line === undefined ? {} : { line });
      onCollapse(rowKey);
    },
    [onCollapse, rowKey],
  );
  // The editor exists only once the cell is edited: the focus, or the line, is given when it is there.
  useEffect(() => {
    if (toEdit === undefined || !editing) return;
    setToEdit(undefined);
    if (toEdit.line !== undefined) editor.current?.goTo?.(toEdit.line);
    else if (editor.current) editor.current.focus();
    else if (text.current) {
      // The caret follows the text, as in a new heading ("# " and then the title).
      text.current.focus();
      text.current.setSelectionRange(text.current.value.length, text.current.value.length);
    }
  }, [toEdit, editing]);
  useEffect(() => {
    if (!active) setEditing(false);
  }, [active]);
  // The menus split the cell where the cursor is, which only its editor knows.
  useEffect(() => {
    if (!editing) return;
    const where = () => {
      const offset = editor.current?.offset?.() ?? text.current?.selectionStart;
      return offset === undefined ? undefined : { key: rowKey, offset };
    };
    caret.current = where;
    return () => {
      if (caret.current === where) caret.current = undefined;
    };
  }, [editing, caret, rowKey]);

  useEffect(() => {
    if (focus?.key !== row.key) return;
    // Moving to a cell shows it only as far as it needs (never a jump of the view the person did not ask for).
    if (focus.target === "editor") edit(focus.line);
    else section.current?.focus({ preventScroll: true });
    section.current?.scrollIntoView({ block: "nearest" });
    onFocused();
  }, [focus, row.key, onFocused, edit]);

  /**
   * A control of the cell is being pressed. Selecting a cell shows its actions and hides those of another, which
   * moves the page: it waits for the click, or the control would leave from under the pointer and the click be lost.
   */
  const pressing = useRef(false);

  /** The line under what a note or a reference was made from. */
  const madeLine = (output: number | undefined) =>
    made === undefined || made.output !== output ? null : (
      <p className="saved-line" role="status">
        <Icon name="check" />
        <span>
          {made.kind === "note" ? t`Note created:` : t`Reference created:`}{" "}
          <a className="cite" href={made.href}>
            {made.title}
          </a>
        </span>
      </p>
    );
  // The Markdown or raw cell's source field.
  const sourceField = (
    <textarea
      className="nb-md"
      ref={text}
      rows={Math.max(2, source.split("\n").length)}
      aria-label={t`Text source`}
      value={source}
      onChange={(event) => onText(row.key, event.target.value)}
    />
  );
  const lines = useMemo(
    () => (isCode ? linesOf(highlightCode(source, language)) : []),
    [isCode, source, language],
  );
  const languageLabel = languageName(language);
  return (
    <section
      ref={section}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a cell takes the focus as a unit (ADR-0033 decision 5): Enter edits its source, Escape leaves it
      tabIndex={active ? 0 : -1}
      className={`cell cell-${isCode ? "code" : "md"}${active ? " is-selected" : selected ? " is-also" : ""}${waiting ? " is-agent" : ""}${running && run?.waiting !== true ? " is-running" : ""}`}
      aria-label={label}
      onFocus={() => {
        if (!pressing.current) onSelect(row.key);
      }}
      onClickCapture={() => {
        if (!pressing.current) return;
        pressing.current = false;
        onSelect(row.key);
      }}
      onContextMenu={(event) => {
        // The text being written has the editor's own menu; everything else has the cell's.
        if ((event.target as HTMLElement).closest(".src-host, textarea, input")) return;
        event.preventDefault();
        const on = (event.target as HTMLElement).closest<HTMLElement>("[data-output]");
        onMenu(
          row.key,
          { x: event.clientX, y: event.clientY },
          on === null ? undefined : Number(on.dataset.output),
        );
      }}
      onKeyDownCapture={(event) => {
        // Ctrl+M leaves the editor for command mode, as Escape does (JupyterLab); the editor's own keys must not take it first.
        if (
          editing &&
          event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          event.key.toLowerCase() === "m"
        ) {
          event.preventDefault();
          event.stopPropagation();
          setEditing(false);
          section.current?.focus();
        }
      }}
      onMouseDown={(event) => {
        if (event.button === 0 && (event.target as HTMLElement).closest("button, a, summary")) {
          pressing.current = true;
          // Let go outside the button: there is no click, and the cell holds the focus all the same.
          const release = () =>
            setTimeout(() => {
              if (pressing.current) onSelect(row.key);
              pressing.current = false;
            });
          window.addEventListener("pointerup", release, { once: true });
        }
        // Shift+click on the cell (not on a control or in the editor) extends the selection to it.
        if (!event.shiftKey || event.button !== 0) return;
        if ((event.target as HTMLElement).closest("button, a, input, textarea, select, .src-host"))
          return;
        event.preventDefault();
        onExtend(row.key);
      }}
      onKeyDown={(event) => {
        // The editor already took what it handles (a completion's Escape, its own Ctrl+Enter).
        if (event.defaultPrevented) return;
        if (
          event.key === "Enter" &&
          (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
        ) {
          event.preventDefault();
          setEditing(false);
          onRunCell(row, event.altKey ? "insert" : event.shiftKey ? "advance" : "stay");
          return;
        }
        // Escape leaves the editor for command mode on this cell (JupyterLab).
        if (event.key === "Escape" && editing) {
          event.preventDefault();
          setEditing(false);
          section.current?.focus();
        } else if (event.key === "Enter" && event.target === event.currentTarget) {
          event.preventDefault();
          edit();
        }
      }}
    >
      <div className="cell-gutter">
        {isCode ? (
          <>
            <div className="cell-no">
              <button
                className="cell-run"
                type="button"
                aria-label={t`Run cell`}
                title={tipNow(t`Run cell (Ctrl+Enter)`)}
                onClick={() => onRun(row)}
              >
                <Icon name="play" />
              </button>
              <span className="count tnum">[{running ? "*" : (ranCount ?? "\u00a0")}]</span>
            </div>
            <GutterState
              outcome={outcome}
              run={run}
              stored={stored}
              empty={empty}
              asked={asked}
              stale={stale}
              open={details}
              detailsId={detailsId}
              onDetails={() => onDetails(row.key)}
            />
          </>
        ) : (
          heading && (
            <button
              className="btn btn-ghost btn-icon btn-sm heading-toggle"
              type="button"
              aria-expanded={!collapsed}
              aria-label={collapsed ? t`Unfold this section` : t`Fold this section`}
              title={collapsed ? t`Unfold this section` : t`Fold this section`}
              onClick={() => onToggleHeading(rowKey)}
            >
              <Icon name="chevron-right" className="twisty" />
            </button>
          )
        )}
      </div>
      <div className="cell-main">
        {active && (
          <div className="cell-tools">
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={t`Cell actions`}
              title={t`Cell actions, also with the right button of the mouse`}
              onClick={(event) => onMenu(row.key, { opener: event.currentTarget })}
            >
              <Icon name="more" />
            </button>
          </div>
        )}
        {waiting && (
          <div className="agent-bar">
            <span className="chip chip-agent">
              <Icon name="sparkle" />
              <Trans>Written by the agent</Trans>
            </span>
            <AgentNote at={wrote} session={agentWroteIn(cell)} />
            {!asked && (
              <span className="agent-actions">
                <button className="btn btn-sm btn-primary" type="button" onClick={() => onRun(row)}>
                  <Icon name="play" />
                  <Trans>Run</Trans>
                </button>
                <button className="btn btn-sm" type="button" onClick={() => edit()}>
                  <Trans>Edit</Trans>
                </button>
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  onClick={() => onDiscard(row.key)}
                >
                  <Trans>Discard</Trans>
                </button>
              </span>
            )}
          </div>
        )}
        {editing ? (
          isCode ? (
            <CodeEditor
              text={source}
              language={language}
              label={t`${languageLabel} source`}
              onChange={(text) => onText(row.key, text)}
              onRun={(how) => {
                setEditing(false);
                onRunCell(row, how);
              }}
              onSplit={(offset) => onSplit(row, offset)}
              {...(complete === undefined ? {} : { complete })}
              {...(help === undefined ? {} : { help })}
              handle={editor}
            />
          ) : side && cell.cell_type === "markdown" ? (
            <div className="md-side">
              {sourceField}
              <MarkdownText text={source} math />
            </div>
          ) : (
            sourceField
          )
        ) : isCode ? (
          // biome-ignore lint/a11y/noStaticElementInteractions: the pointer's way into the editor; the keyboard's is Enter on the cell
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the read source this way (notebook.html, `pre.src`)
          <pre
            className={`src${numbers ? " show-lines" : ""}`}
            aria-label={t`${languageLabel} source`}
            onDoubleClick={() => edit()}
          >
            <code>
              {lines.map((line, number) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a line has no identity but its number
                <span key={number} className="line">
                  {line.map((piece, at) =>
                    piece.cls === undefined ? (
                      // biome-ignore lint/suspicious/noArrayIndexKey: the pieces are recomputed whole from the text and have no identity
                      <Fragment key={at}>{piece.text}</Fragment>
                    ) : (
                      // biome-ignore lint/suspicious/noArrayIndexKey: as above
                      <span key={at} className={piece.cls}>
                        {piece.text}
                      </span>
                    ),
                  )}
                </span>
              ))}
            </code>
          </pre>
        ) : cell.cell_type === "markdown" ? (
          // biome-ignore lint/a11y/noStaticElementInteractions: the pointer's way into the editor; the keyboard's is Enter on the cell
          <div onDoubleClick={() => edit()}>
            {side ? (
              <div className="md-side">
                {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: named like the mockup's `pre.src` */}
                <pre className="src" aria-label={t`Text source`}>
                  <code>{source}</code>
                </pre>
                <MarkdownText text={source} math />
              </div>
            ) : (
              <MarkdownText text={source} math />
            )}
            {collapsed && hiding > 0 && headingLevel(cell) !== undefined && (
              <p className="meta heading-hidden">
                <Plural value={hiding} one="# cell hidden" other="# cells hidden" />
              </p>
            )}
          </div>
        ) : (
          // biome-ignore lint/a11y/noStaticElementInteractions: as above
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: named like the mockup's `pre.src`
          <pre className="src" aria-label={t`Text source`} onDoubleClick={() => edit()}>
            <code>{source}</code>
          </pre>
        )}
        {madeLine(undefined)}
        {hideOutputs ? (
          <div className="out-hidden">
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              aria-expanded="false"
              onClick={() => onShowOutputs(rowKey)}
            >
              <Trans>Show output</Trans>
            </button>
            <span className="meta">
              <Plural value={outputs.length} one="# output hidden" other="# outputs hidden" />
            </span>
          </div>
        ) : (
          <Outputs
            asking={
              running && run?.runId !== undefined && run.input !== undefined ? (
                <StdinField runId={run.runId} asked={run.input} cell={number} />
              ) : undefined
            }
            outputs={outputs}
            cell={number}
            keeping={keeping}
            scroll={scroll}
            environment={environment}
            lineCount={source.split("\n").length}
            onNote={onNote === undefined ? undefined : (output) => onNote(rowKey, output)}
            onGoTo={(line) => edit(line)}
            onFix={onAsk === undefined ? undefined : () => onAsk(rowKey, "fix")}
            after={madeLine}
          />
        )}
        {run?.message !== undefined && (
          <div className="out">
            <div className="notice is-warn" role="status">
              <Icon name="alert" />
              <div className="conflict-body">
                <h3 className="conflict-title">
                  {running ? t`The cell was not stopped` : t`This cell did not run`}
                </h3>
                <p>{run.message}</p>
              </div>
            </div>
          </div>
        )}
        {details && stored !== undefined && (
          <RunDetails id={detailsId} cell={number} run={stored} />
        )}
      </div>
    </section>
  );
});
