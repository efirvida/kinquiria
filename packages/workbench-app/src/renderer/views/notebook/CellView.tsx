import { memo, useEffect, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { StatusLabel, type Tone } from "../../ui/StatusLabel";
import { CodeEditor, type FocusHandle } from "./CodeEditor";
import { outputsOf, textOf } from "./cells";
import { Outputs } from "./Outputs";
import type { Row, RunInfo } from "./types";

/** Where the focus goes after an action that removed or moved the button that had it. */
export interface FocusRequest {
  key: string;
  target: "editor" | "up" | "down";
}

const KIND = { code: "Code", markdown: "Markdown", raw: "Raw" } as const;

const PHASE: Record<
  RunInfo["phase"],
  { tone: Tone; icon: "clock" | "check" | "alert" | "x-circle" | "info"; words: string }
> = {
  running: { tone: "on", icon: "clock", words: "Running" },
  ok: { tone: "on", icon: "check", words: "Succeeded" },
  error: { tone: "error", icon: "alert", words: "Failed" },
  cancelled: { tone: "off", icon: "x-circle", words: "Cancelled" },
  unavailable: { tone: "off", icon: "info", words: "No kernel" },
  failed: { tone: "error", icon: "alert", words: "Not run" },
};

function RunState({ run }: { run: RunInfo }) {
  const { tone, icon, words } = PHASE[run.phase];
  const text = run.message === undefined ? words : `${words}: ${run.message}`;
  return (
    <span className="nb-cell-status" role="status">
      <StatusLabel tone={tone} icon={icon}>
        {text}
      </StatusLabel>
    </span>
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
  onCancel,
  onMove,
  onClear,
  onDelete,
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
  onCancel(row: Row): void;
  onMove(key: string, by: -1 | 1): void;
  onClear(key: string): void;
  onDelete(key: string, index: number): void;
}) {
  const { cell } = row;
  const number = index + 1;
  const kind = KIND[cell.cell_type];
  const editor = useRef<FocusHandle>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const up = useRef<HTMLButtonElement>(null);
  const down = useRef<HTMLButtonElement>(null);
  const outputs = outputsOf(cell);
  const running = run?.phase === "running";

  useEffect(() => {
    if (focus?.key !== row.key) return;
    const target =
      focus.target === "up" ? up.current : focus.target === "down" ? down.current : undefined;
    // A button at the end of the list is disabled; the other one is where the person was going.
    const usable = target && !target.disabled ? target : (up.current?.disabled ? down : up).current;
    if (focus.target === "editor") (editor.current ?? text.current)?.focus();
    else usable?.focus();
    onFocused();
  }, [focus, row.key, onFocused]);

  const source = textOf(cell);
  return (
    <section
      className={`cell cell-${cell.cell_type === "code" ? "code" : "md"}${selected ? " is-selected" : ""}`}
      aria-label={`${kind} cell ${number}`}
      onFocus={() => onSelect(row.key)}
    >
      <div className="cell-gutter">
        {cell.cell_type === "code" ? (
          <>
            {running ? (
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
            )}
            <span className="count tnum">[{cell.execution_count ?? " "}]</span>
          </>
        ) : (
          <span className="cell-kind">{kind}</span>
        )}
      </div>
      <div className="cell-main">
        <div className="cell-tools nb-tools" role="toolbar" aria-label="Cell actions">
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
          {outputs.length > 0 && (
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label="Clear output"
              title="Clear output"
              onClick={() => onClear(row.key)}
            >
              <Icon name="eye-off" />
            </button>
          )}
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
        {cell.cell_type === "code" ? (
          <CodeEditor
            text={source}
            label={`Python source of cell ${number}`}
            onChange={(text) => onText(row.key, text)}
            handle={editor}
          />
        ) : (
          <textarea
            className="nb-md"
            ref={text}
            rows={Math.max(2, source.split("\n").length)}
            aria-label={`${kind} source of cell ${number}`}
            value={source}
            onChange={(event) => onText(row.key, event.target.value)}
          />
        )}
        {run !== undefined && <RunState run={run} />}
        <Outputs outputs={outputs} cell={number} />
        {row.ran && dirty && outputs.length > 0 && (
          <p className="meta nb-note">Outputs are kept when you save</p>
        )}
      </div>
    </section>
  );
});
