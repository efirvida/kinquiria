import { useEffect, useRef } from "react";
import { Icon } from "../../ui/Icon";
import type { FindOptions } from "./sheet";

export interface FindState extends FindOptions {
  readonly replacement: string;
}

/** Find and replace in the table (the `#find` state of files-csv-sheet.html). The count is of the cells shown. */
export function FindBar({
  state,
  onChange,
  count,
  current,
  error,
  canReplace,
  focus,
  onStep,
  onReplace,
  onReplaceAll,
  onClose,
}: {
  state: FindState;
  onChange(next: FindState): void;
  count: number;
  /** The match the table is on, 0-based; -1 when there is none. */
  current: number;
  error: string | undefined;
  canReplace: boolean;
  /** Bumped when the bar is asked for again (Ctrl+F, Ctrl+H) so its field takes the focus. */
  focus: { readonly n: number; readonly field: "find" | "replace" };
  onStep(direction: 1 | -1): void;
  onReplace(): void;
  onReplaceAll(): void;
  onClose(): void;
}) {
  const find = useRef<HTMLInputElement>(null);
  const replace = useRef<HTMLInputElement>(null);
  useEffect(() => {
    (focus.field === "replace" ? replace : find).current?.focus();
  }, [focus]);
  const toggle = (key: "matchCase" | "wholeCell" | "regex") => ({
    "aria-pressed": state[key],
    onClick: () => onChange({ ...state, [key]: !state[key] }),
  });
  const status =
    error !== undefined
      ? error
      : state.query === ""
        ? ""
        : count === 0
          ? "No matches"
          : `${current + 1} of ${count}`;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the find bar as a div with role="search"
    <div
      className="find-bar"
      role="search"
      aria-label="Find and replace in table"
      onKeyDown={(pressed) => {
        if (pressed.key === "Escape") {
          pressed.preventDefault();
          pressed.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="field">
        <input
          ref={find}
          className="input"
          type="text"
          aria-label="Find in cells"
          placeholder="Find"
          value={state.query}
          onChange={(changed) => onChange({ ...state, query: changed.target.value })}
          onKeyDown={(pressed) => {
            if (pressed.key === "Enter") {
              pressed.preventDefault();
              onStep(pressed.shiftKey ? -1 : 1);
            }
          }}
        />
      </div>
      <div className="field">
        <input
          ref={replace}
          className="input"
          type="text"
          aria-label="Replace with"
          placeholder="Replace with"
          value={state.replacement}
          onChange={(changed) => onChange({ ...state, replacement: changed.target.value })}
          onKeyDown={(pressed) => {
            if (pressed.key === "Enter" && canReplace) {
              pressed.preventDefault();
              onReplace();
            }
          }}
        />
      </div>
      <button
        className="btn btn-sm btn-ghost"
        type="button"
        title="Match case"
        {...toggle("matchCase")}
      >
        Aa
      </button>
      <button
        className="btn btn-sm btn-ghost"
        type="button"
        title="Whole cell"
        {...toggle("wholeCell")}
      >
        Whole cell
      </button>
      <button
        className="btn btn-sm btn-ghost"
        type="button"
        title="Regular expression"
        {...toggle("regex")}
      >
        .*
      </button>
      <span className="find-count tnum" role="status" title={error}>
        {status}
      </span>
      <button
        className="btn btn-sm btn-icon"
        type="button"
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        onClick={() => onStep(-1)}
      >
        <Icon name="arrow-up" />
      </button>
      <button
        className="btn btn-sm btn-icon"
        type="button"
        aria-label="Next match"
        title="Next match (Enter)"
        onClick={() => onStep(1)}
      >
        <Icon name="arrow-down" />
      </button>
      <button
        className="btn btn-sm"
        type="button"
        aria-disabled={canReplace && count > 0 ? undefined : true}
        title={canReplace ? undefined : "The table is only read: this file is above the edit limit"}
        onClick={() => {
          if (canReplace && count > 0) onReplace();
        }}
      >
        Replace
      </button>
      <button
        className="btn btn-sm"
        type="button"
        aria-disabled={canReplace && count > 0 ? undefined : true}
        title={canReplace ? undefined : "The table is only read: this file is above the edit limit"}
        onClick={() => {
          if (canReplace && count > 0) onReplaceAll();
        }}
      >
        Replace all
      </button>
      <span className="grow" />
      <button
        className="btn btn-sm btn-icon btn-ghost"
        type="button"
        aria-label="Close find"
        title="Close (Esc)"
        onClick={onClose}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}
