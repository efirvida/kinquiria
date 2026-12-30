import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useId } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import { tipNow } from "../../ui/own-keys";

/** One line said about the step (`cd-line-note`). */
export function Line({
  icon,
  look,
  children,
}: {
  icon: IconName;
  look?: "ok" | "warn";
  children: ReactNode;
}) {
  return (
    <p className={`cd-line-note${look ? ` is-${look}` : ""}`}>
      <Icon name={icon} />
      <span>{children}</span>
    </p>
  );
}

/** How many times larger each step of the zoom is. */
export const ZOOM = 1.25;

/** Back, and how large the picture is: the first tools of a viewer that works on one. */
export function LookTools({
  onUndo,
  onZoom,
}: {
  onUndo(): void;
  onZoom?(by: number | undefined): void;
}) {
  const { t } = useLingui();
  const tool = (icon: IconName, label: string, title: string, run: () => void) => (
    <button
      className="btn btn-sm btn-ghost btn-icon"
      type="button"
      aria-label={label}
      title={title}
      onClick={run}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <>
      {tool("undo", t`Undo`, tipNow(t`Undo (Ctrl+Z)`), onUndo)}
      {onZoom && (
        <>
          {tool("minus-circle", t`Smaller`, t`Smaller (-)`, () => onZoom(1 / ZOOM))}
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            title={t`Fit the picture (0)`}
            onClick={() => onZoom(undefined)}
          >
            <Trans>Fit</Trans>
          </button>
          {tool("plus", t`Larger`, t`Larger (+)`, () => onZoom(ZOOM))}
        </>
      )}
    </>
  );
}

/** The keys of the same tools. Whether this was one of them. */
export function lookKey(
  event: KeyboardEvent,
  { undo, redo, zoom }: { undo(): void; redo(): void; zoom(by: number | undefined): void },
): boolean {
  const key = event.key.toLowerCase();
  const run =
    event.ctrlKey || event.metaKey
      ? key === "y" || (key === "z" && event.shiftKey)
        ? redo
        : key === "z"
          ? undo
          : undefined
      : event.altKey
        ? undefined
        : key === "+" || key === "="
          ? () => zoom(ZOOM)
          : key === "-"
            ? () => zoom(1 / ZOOM)
            : key === "0"
              ? () => zoom(undefined)
              : undefined;
  if (run === undefined) return false;
  event.preventDefault();
  run();
  return true;
}

/** A choice of few, with its name over it. */
export function Pick<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onPick(value: T): void;
}) {
  const id = useId();
  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        className="select"
        id={id}
        value={value}
        onChange={({ target }) => onPick(target.value as T)}
      >
        {options.map(([one, name]) => (
          <option key={one} value={one}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
