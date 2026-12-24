import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import type { FindOptions } from "./sheet";

export interface FindState extends FindOptions {
  readonly replacement: string;
}

/** Find and replace in the table (files.html #find). The count is of the cells shown. */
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
  /** Why the pattern cannot be read. */
  error: string | undefined;
  canReplace: boolean;
  /** Bumped when the bar is asked for again (Ctrl+F, Ctrl+H) so its field takes the focus. */
  focus: { readonly n: number; readonly field: "find" | "replace" };
  onStep(direction: 1 | -1): void;
  onReplace(): void;
  onReplaceAll(): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const find = useRef<HTMLInputElement>(null);
  const replace = useRef<HTMLInputElement>(null);
  useEffect(() => {
    (focus.field === "replace" ? replace : find).current?.focus();
  }, [focus]);
  const option = (key: "matchCase" | "wholeCell" | "regex", label: string) => ({
    label,
    checked: state[key],
    run: () => onChange({ ...state, [key]: !state[key] }),
  });
  const at = current + 1;
  const status =
    state.query === ""
      ? ""
      : count > 0
        ? t`${at} of ${count}`
        : state.regex
          ? t`No match`
          : t`Not found`;
  const still = !canReplace || count === 0;
  const reason = canReplace ? undefined : t`This table is read only.`;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the find bar as a div with role="search"
    <div
      className="find-bar"
      role="search"
      aria-label={t`Find and replace in the table`}
      onKeyDown={(pressed) => {
        if (pressed.key !== "Escape") return;
        pressed.preventDefault();
        pressed.stopPropagation();
        onClose();
      }}
    >
      <div className="field">
        <input
          ref={find}
          className="input"
          type="text"
          aria-label={t`Find in cells`}
          placeholder={t`Find`}
          value={state.query}
          onChange={(changed) => onChange({ ...state, query: changed.target.value })}
          onKeyDown={(pressed) => {
            if (pressed.key !== "Enter") return;
            pressed.preventDefault();
            onStep(pressed.shiftKey ? -1 : 1);
          }}
        />
      </div>
      <div className="field">
        <input
          ref={replace}
          className="input"
          type="text"
          aria-label={t`Replace with`}
          placeholder={t`Replace with`}
          value={state.replacement}
          onChange={(changed) => onChange({ ...state, replacement: changed.target.value })}
          onKeyDown={(pressed) => {
            if (pressed.key !== "Enter" || still) return;
            pressed.preventDefault();
            onReplace();
          }}
        />
      </div>
      <MenuButton
        align="start"
        className="btn btn-sm btn-ghost"
        title={t`How to look for it`}
        label={t`How to look for it`}
        rows={() => [
          option("matchCase", t`Same capitals`),
          option("wholeCell", t`The whole cell`),
          option("regex", t`Regular expression`),
        ]}
      >
        <Trans>Options</Trans>
        <Icon name="chevron-down" size="sm" />
      </MenuButton>
      <span className="find-count" role="status" title={error}>
        {status}
      </span>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Previous`}
        title={t`Previous (Shift+Enter)`}
        onClick={() => onStep(-1)}
      >
        <Icon name="arrow-up" />
      </button>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Next`}
        title={t`Next (Enter)`}
        onClick={() => onStep(1)}
      >
        <Icon name="arrow-down" />
      </button>
      <button
        className="btn btn-sm"
        type="button"
        aria-disabled={still || undefined}
        title={reason}
        onClick={still ? undefined : onReplace}
      >
        <Trans>Replace</Trans>
      </button>
      <button
        className="btn btn-sm"
        type="button"
        aria-disabled={still || undefined}
        title={reason}
        onClick={still ? undefined : onReplaceAll}
      >
        <Trans>Replace all</Trans>
      </button>
      <span className="grow" />
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Close find`}
        title={t`Close (Esc)`}
        onClick={onClose}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}
