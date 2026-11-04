import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HREF } from "../../route";
import { Icon, type IconName } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import { unavailableBecause } from "../../ui/Unavailable";
import { CodeEditor, type FocusHandle } from "./CodeEditor";
import {
  agentWaiting,
  cellLabel,
  countOf,
  hasRun,
  type Outcome,
  outcomeOf,
  richKind,
} from "./cellchrome";
import { outputsOf, textOf } from "./cells";
import { isAgentCell } from "./chrome";
import { highlightPython, linesOf } from "./highlight";
import type { Keeping } from "./keeping";
import { NoteDialog, type NoteSubject } from "./NoteDialog";
import { Outputs } from "./Outputs";
import type { Completions } from "./python";
import { ReferenceDialog } from "./ReferenceDialog";
import { duration, runOf, type StoredRun, usageText } from "./runrecord";
import type { Phase, Row, RunInfo } from "./types";

/** Where the focus goes after an action that removed or moved the button that had it. */
export interface FocusRequest {
  key: string;
  target: "editor" | "cell" | "up" | "down";
}

/** The words of a run's state, as the session reports them. */
const WORDS: Record<Phase, string> = {
  running: "Running",
  ok: "Succeeded",
  error: "Failed",
  cancelled: "Cancelled",
  unavailable: "No kernel",
  failed: "Not run",
};

/** Words for a cell that ran in an earlier session: the file says only that it ran, and whether it raised. */
const FILE_WORDS: Record<Outcome, string> = {
  running: "Running",
  ok: "Succeeded",
  fail: "Failed",
  stopped: "Stopped",
  none: "Not run",
};

const ICON: Record<Outcome, IconName> = {
  running: "clock",
  ok: "check",
  fail: "alert",
  stopped: "clock",
  none: "clock",
};

const TONE: Record<Outcome, string> = {
  running: "running",
  ok: "ok",
  fail: "fail",
  stopped: "",
  none: "",
};

/** The phases in which the kernel took the cell. */
const RAN = new Set<Phase>(["running", "ok", "error", "cancelled"]);

/** The gutter's state under the count: the mockup draws the time the run took, which is not recorded. */
function GutterState({
  outcome,
  words,
  stored,
}: {
  outcome: Outcome;
  words: string;
  stored: StoredRun | undefined;
}) {
  if (outcome === "none")
    return (
      <span className="cell-state" title="Not run yet">
        <Icon name="clock" size="sm" />
        <span>not run</span>
      </span>
    );
  return (
    <span
      className={`cell-state${outcome === "ok" ? " is-ok" : outcome === "fail" ? " is-fail" : ""}`}
      title={
        stored === undefined
          ? `${words}; ${unavailableBecause("how long the run took is not recorded")}`
          : `${words} in ${duration(stored.wallSeconds)}`
      }
    >
      <Icon name={ICON[outcome]} size="sm" />
      <span className="tnum">{stored === undefined ? "—" : duration(stored.wallSeconds)}</span>
    </span>
  );
}

/** The Run, its environment and its usage, then the files it touched: drawn, with what is not recorded said so (ADR-0043). */
function RunMeta({
  outcome,
  run,
  words,
  number,
  full,
  stored,
}: {
  outcome: Outcome;
  run: RunInfo | undefined;
  words: string;
  number: number;
  /** The cell ran: otherwise (no kernel, a run that did not start) only the Run and its state are said. */
  full: boolean;
  /** What the cell stored of its last run: its use and where it ran. */
  stored: StoredRun | undefined;
}) {
  const reason = (what: string) => unavailableBecause(what);
  return (
    <>
      <div className="run-meta">
        <span className="run-badge" title={reason("a run's number is not recorded")}>
          <Icon name="cpu" />
          <span className="run-id tnum">Run not recorded</span>
          <span
            className={`state ${TONE[outcome]}`.trim()}
            role={run === undefined ? undefined : "status"}
          >
            <Icon name={ICON[outcome]} />
            <span className="words">{words}</span>
          </span>
        </span>
        {full && (
          <>
            {stored?.environment === undefined ? (
              <span
                className="chip env-chip"
                title={reason("the environment a cell ran in is not recorded")}
              >
                <Icon name="box" />
                environment not recorded
              </span>
            ) : (
              <span
                className="chip env-chip"
                title="No scientific environment: the run used the host toolchain only"
              >
                <Icon name="box" />
                {stored.environment}
              </span>
            )}
            {stored === undefined ? (
              <span
                className="cell-usage tnum"
                title={reason("a run's time, CPU and memory are not recorded")}
              >
                time, CPU and memory not recorded
              </span>
            ) : (
              <span className="cell-usage tnum">{usageText(stored)}</span>
            )}
          </>
        )}
      </div>
      {full && (
        <fieldset className="touched" aria-label="Files this run touched">
          <span
            className="touch"
            title={reason(`the files cell ${number} read and wrote are not recorded`)}
          >
            files read and written not recorded
          </span>
        </fieldset>
      )}
    </>
  );
}

/** One cell: its source, its tools, its run and its outputs. Nothing here writes; the shell holds the cells. */
export const CellView = memo(function CellView({
  row,
  index,
  count,
  selected,
  dirty,
  run,
  focus,
  onFocused,
  onSelect,
  onText,
  onRun,
  onRunCell,
  complete,
  notebook,
  project,
  keeping,
  onCancel,
  onMove,
  onDelete,
  onDuplicate,
}: {
  row: Row;
  index: number;
  count: number;
  selected: boolean;
  dirty: boolean;
  run: RunInfo | undefined;
  focus: FocusRequest | undefined;
  onFocused(): void;
  onSelect(key: string): void;
  onText(key: string, text: string): void;
  onRun(row: Row): void;
  /** Ctrl/⌘+Enter (advance: false) or Shift+Enter (advance: true) on a cell: it runs, and the next one is where the person goes. */
  onRunCell(row: Row, advance: boolean): void;
  complete?(source: string, cursor: number): Promise<Completions | undefined>;
  /** The shown notebook's path, and the project's name: a note made here says where it came from. */
  notebook: string | undefined;
  project: string | undefined;
  /** What this cell's outputs can keep as files, and what is kept. */
  keeping: Keeping | undefined;
  onCancel(row: Row): void;
  onMove(key: string, by: -1 | 1): void;
  onDelete(key: string, index: number): void;
  onDuplicate(key: string): void;
}) {
  const { cell } = row;
  const number = index + 1;
  const isCode = cell.cell_type === "code";
  const editor = useRef<FocusHandle>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const up = useRef<HTMLButtonElement>(null);
  const down = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  // A note being made from this cell or one of its outputs, and the one that was just made.
  const [making, setMaking] = useState<NoteSubject>();
  // `output` is the output it was made from; none for the cell itself.
  const [made, setMade] = useState<{
    title: string;
    path: string;
    reference?: boolean;
    output?: number;
  }>();
  // A reference being made from a kept output of this cell (ADR-0063): the output's place.
  const [referencing, setReferencing] = useState<number>();
  const outputs = outputsOf(cell);
  const running = run?.phase === "running";
  const agent = isAgentCell(cell);
  // A run in this session, or outputs the file holds, mean the agent's cell has been run even when the file keeps no count.
  const waiting = agentWaiting(agent, cell, row.ran) && run === undefined && outputs.length === 0;
  const outcome = outcomeOf(cell, row.ran, outputs, run?.phase);
  const ranCount = countOf(cell);
  const stored = runOf(cell);
  const words = run === undefined ? FILE_WORDS[outcome] : WORDS[run.phase];
  const stated = run?.message === undefined ? words : `${words}: ${run.message}`;
  const label = cellLabel({
    kind: cell.cell_type,
    agent,
    count: ranCount,
    ran: row.ran,
    outcome,
    selected,
  });

  // A cell is read until the person edits it: Enter on the cell, a double click, or Edit on the agent's cell.
  const [editing, setEditing] = useState(false);
  const [asked, setAsked] = useState<{ line?: number }>();
  const edit = useCallback((line?: number) => {
    setEditing(true);
    setAsked(line === undefined ? {} : { line });
  }, []);
  // The editor exists only once the cell is edited: the focus, or the line, is given when it is there.
  useEffect(() => {
    if (asked === undefined || !editing) return;
    setAsked(undefined);
    if (asked.line !== undefined) editor.current?.goTo?.(asked.line);
    else (editor.current ?? text.current)?.focus();
  }, [asked, editing]);
  useEffect(() => {
    if (!selected) setEditing(false);
  }, [selected]);

  useEffect(() => {
    if (focus?.key !== row.key) return;
    if (focus.target === "editor") {
      edit();
      onFocused();
      return;
    }
    if (focus.target === "cell") {
      section.current?.focus();
      onFocused();
      return;
    }
    const target =
      focus.target === "up" ? up.current : focus.target === "down" ? down.current : undefined;
    // A button at the end of the list is disabled; the other one is where the person was going.
    const usable = target && !target.disabled ? target : (up.current?.disabled ? down : up).current;
    usable?.focus();
    onFocused();
  }, [focus, row.key, onFocused, edit]);

  /** The note dialog, where it belongs: under the source for a cell, at the end for an output. */
  const noteDialog = (shown: boolean) =>
    shown && making !== undefined && notebook !== undefined ? (
      <NoteDialog
        notebook={notebook}
        cellIndex={index}
        run={countOf(cell)}
        subject={making}
        project={project}
        onCancel={() => setMaking(undefined)}
        onMade={(result) => {
          setMaking(undefined);
          setMade({ ...result, ...(making.kind === "output" ? { output: making.output } : {}) });
        }}
      />
    ) : null;
  /** The line under what a note or a reference was made from (notebook-note-artifact.html). */
  const savedLine = (shown: typeof made) =>
    shown === undefined ? null : (
      <p className="saved-line" role="status">
        <Icon name="check-circle" />
        <span>
          Created{" "}
          <a className="cite" href={HREF.map}>
            {shown.title}
          </a>{" "}
          in Notes{project === undefined ? "" : ` · ${project}`}
          {shown.reference === true ? (
            ""
          ) : (
            <>
              , <code>{shown.path}</code>
            </>
          )}
          .
        </span>
        <a className="btn btn-sm btn-ghost" href={HREF.map}>
          {shown.reference === true ? "Open reference" : "Open note"}
        </a>
      </p>
    );
  const source = textOf(cell);
  const lines = useMemo(() => (isCode ? linesOf(highlightPython(source)) : []), [isCode, source]);
  const runButton = running ? (
    <button
      className="cell-run"
      type="button"
      aria-label="Cancel run"
      title="Cancel run"
      disabled={run?.runId === undefined}
      onClick={() => onCancel(row)}
    >
      <Icon name="square" />
    </button>
  ) : (
    <button
      className="cell-run"
      type="button"
      aria-label="Run cell"
      title="Run cell"
      onClick={() => onRun(row)}
    >
      <Icon name="play" />
    </button>
  );
  return (
    <section
      ref={section}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a cell takes the focus as a unit (ADR-0033 decision 5): Enter edits its source, Escape leaves it
      tabIndex={0}
      className={`cell cell-${isCode ? "code" : "md"}${selected ? " is-selected" : ""}${waiting ? " is-agent" : ""}`}
      aria-label={label}
      // Pressing Run, Edit or Discard must not select the cell: its tools would open over those buttons.
      onFocus={(event) => {
        if (!(event.target as HTMLElement).closest(".agent-actions")) onSelect(row.key);
      }}
      onKeyDown={(event) => {
        // The editor already took what it handles (a completion's Escape, its own Ctrl+Enter).
        if (event.defaultPrevented) return;
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey || event.shiftKey)) {
          event.preventDefault();
          setEditing(false);
          onRunCell(row, event.shiftKey);
          return;
        }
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
            {runButton}
            <span className="count tnum">[{ranCount ?? " "}]</span>
            <GutterState outcome={outcome} words={words} stored={stored} />
          </>
        ) : (
          <span className="cell-kind">{cell.cell_type === "markdown" ? "Markdown" : "Raw"}</span>
        )}
      </div>
      <div className="cell-main">
        {selected && (
          <div className="cell-tools" role="toolbar" aria-label="Cell actions">
            {isCode && !running && (
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label="Run cell"
                title="Run cell"
                onClick={() => onRun(row)}
              >
                <Icon name="play" />
              </button>
            )}
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              ref={up}
              aria-label="Move cell up"
              title="Move cell up"
              disabled={index === 0}
              onClick={() => onMove(row.key, -1)}
            >
              <Icon name="arrow-up" />
            </button>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              ref={down}
              aria-label="Move cell down"
              title="Move cell down"
              disabled={index === count - 1}
              onClick={() => onMove(row.key, 1)}
            >
              <Icon name="arrow-down" />
            </button>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label="Duplicate cell"
              title="Duplicate cell"
              onClick={() => onDuplicate(row.key)}
            >
              <Icon name="copy" />
            </button>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              aria-label="Make a note from this cell"
              title="Make a note from this cell"
              onClick={() => {
                setMade(undefined);
                setReferencing(undefined);
                setMaking({ kind: "cell" });
              }}
            >
              <Icon name="pencil" />
              Make a note
            </button>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label="Delete cell"
              title="Delete cell"
              onClick={() => onDelete(row.key, index)}
            >
              <Icon name="trash" />
            </button>
          </div>
        )}
        {waiting && (
          <div className="agent-bar">
            <span className="chip chip-agent">
              <Icon name="sparkle" />
              Written by the agent
            </span>
            <span className="agent-note">
              Runs in this notebook's kernel. Nothing is kept until you keep it.
            </span>
            <span className="agent-actions">
              <button className="btn btn-sm btn-primary" type="button" onClick={() => onRun(row)}>
                <Icon name="play" />
                Run
              </button>
              <button className="btn btn-sm" type="button" onClick={() => edit()}>
                <Icon name="pencil" />
                Edit
              </button>
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                onClick={() => onDelete(row.key, index)}
              >
                <Icon name="trash" />
                Discard
              </button>
            </span>
          </div>
        )}
        {editing ? (
          isCode ? (
            <CodeEditor
              text={source}
              label={waiting ? "Python source, proposed by the agent" : "Python source"}
              onChange={(text) => onText(row.key, text)}
              onRun={(advance) => {
                setEditing(false);
                onRunCell(row, advance);
              }}
              {...(complete === undefined ? {} : { complete })}
              handle={editor}
            />
          ) : (
            <textarea
              className="nb-md"
              ref={text}
              rows={Math.max(2, source.split("\n").length)}
              aria-label={cell.cell_type === "markdown" ? "Markdown source" : "Raw source"}
              value={source}
              onChange={(event) => onText(row.key, event.target.value)}
            />
          )
        ) : isCode ? (
          // biome-ignore lint/a11y/noStaticElementInteractions: the pointer's way into the editor; the keyboard's is Enter on the cell
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the read source this way (notebook.html, `pre.src`)
          <pre
            className="src has-lines"
            aria-label={waiting ? "Python source, proposed by the agent" : "Python source"}
            onDoubleClick={() => edit()}
          >
            <code>
              {lines.map((line, number) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a line has no identity but its number
                <span key={number} className="line">
                  <span className="ln" aria-hidden="true">
                    {number + 1}
                  </span>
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
            <MarkdownText text={source} />
          </div>
        ) : (
          // biome-ignore lint/a11y/noStaticElementInteractions: as above
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: named like the mockup's `pre.src`
          <pre className="src" aria-label="Raw source" onDoubleClick={() => edit()}>
            <code>{source}</code>
          </pre>
        )}
        {isCode && (hasRun(cell, row.ran) || run !== undefined) && (
          <RunMeta
            outcome={outcome}
            run={run}
            words={stated}
            number={number}
            stored={stored}
            full={hasRun(cell, row.ran) || RAN.has(run?.phase as Phase)}
          />
        )}
        {noteDialog(making?.kind === "cell")}
        {made !== undefined && made.output === undefined && savedLine(made)}
        <Outputs
          outputs={outputs}
          cell={number}
          notebook={notebook}
          keeping={keeping}
          onReference={(output) => {
            setMade(undefined);
            setMaking(undefined);
            setReferencing(output);
          }}
          onNote={(output) => {
            setReferencing(undefined);
            const rich = richKind(outputs[output] as never);
            const artifact = keeping?.kept.find(
              (item) => item.cellIndex === index && item.output === output,
            )?.name;
            setMade(undefined);
            setMaking({
              kind: "output",
              output,
              what: rich ?? "output",
              ...(artifact === undefined ? {} : { artifact }),
            });
          }}
          beforeKept={(output) => (
            <>
              {making?.kind === "output" && making.output === output && noteDialog(true)}
              {made?.output === output && made.reference !== true && savedLine(made)}
            </>
          )}
          afterKept={(output) => (
            <>
              {referencing === output &&
                notebook !== undefined &&
                (() => {
                  const artifact = keeping?.kept.find(
                    (item) => item.cellIndex === index && item.output === referencing,
                  );
                  const what = richKind(outputs[referencing] as never);
                  return artifact === undefined ||
                    (what !== "figure" && what !== "table") ? null : (
                    <ReferenceDialog
                      notebook={notebook}
                      cellIndex={index}
                      what={what}
                      artifact={artifact}
                      project={project}
                      onCancel={() => setReferencing(undefined)}
                      onMade={(result) => {
                        setReferencing(undefined);
                        setMade({ ...result, reference: true, output });
                      }}
                    />
                  );
                })()}
              {made?.output === output && made.reference === true && savedLine(made)}
            </>
          )}
          lineCount={source.split("\n").length}
          onGoTo={(line) => edit(line)}
        />
        {row.ran && dirty && outputs.length > 0 && (
          <p className="meta nb-note">Outputs are kept when you save</p>
        )}
      </div>
    </section>
  );
});
