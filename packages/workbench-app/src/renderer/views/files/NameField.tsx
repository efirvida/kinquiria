import { useLingui } from "@lingui/react/macro";
import { type CSSProperties, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { FileIcon } from "../../ui/FileIcon";
import { Icon } from "../../ui/Icon";

export interface NameFieldProps {
  label: string;
  value: string;
  help: string;
  /** The row where it is typed: of a tree, or of a plain list of files. */
  row?: { readonly level: number; readonly folder: boolean } | "list" | undefined;
  onSubmit(name: string): Promise<string | undefined>;
  /** Esc: the keyboard goes back to where it was. */
  onCancel(): void;
  /** Another place was chosen, and the keyboard stays there. */
  onLeave?(): void;
}

/**
 * The one field a name is typed in (files-shell.js). The name of a file is typed in its row of the tree, where it is or will
 * be; what is no file has the field over the tree. Enter asks `onSubmit`, which answers a reason in words or nothing when it
 * worked; Esc cancels, and so does leaving a row as it was. The name without its extension is selected.
 */
export function NameField({
  label,
  value,
  help,
  row,
  onSubmit,
  onCancel,
  onLeave,
}: NameFieldProps) {
  const { t } = useLingui();
  const id = useId();
  const [name, setName] = useState(value);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const dot = value.lastIndexOf(".");
    field.current?.focus();
    field.current?.setSelectionRange(0, dot > 0 ? dot : value.length);
  }, [value]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // The keys of the tree are not those of a text.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (busy) return;
      if (name.trim() === "") return setError(t`Write a name.`);
      setBusy(true);
      void onSubmit(name).then((reason) => {
        setBusy(false);
        setError(reason);
      });
    }
  };

  const input = (
    <input
      ref={field}
      className="input"
      id={id}
      type="text"
      value={name}
      spellCheck={false}
      autoComplete="off"
      aria-label={row && label}
      aria-invalid={error === undefined ? undefined : true}
      aria-describedby={`${id}-help`}
      onChange={(event) => {
        setName(event.target.value);
        setError(undefined);
      }}
      onKeyDown={onKeyDown}
      onBlur={() => {
        // The window that is left keeps the field; another place that is chosen ends one with nothing new in it.
        const left = document.activeElement !== field.current;
        if (row && left && !busy && (name === value || name.trim() === "")) onLeave?.();
      }}
    />
  );
  const said =
    error === undefined ? (
      <p className={row ? "sr-only" : "field-help"} id={`${id}-help`}>
        {help}
      </p>
    ) : (
      <p className="field-error" id={`${id}-help`} role="alert">
        <Icon name="alert" size="sm" />
        <span>{error}</span>
      </p>
    );
  if (row === undefined)
    return (
      <div className="fx-name">
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
        {input}
        {said}
      </div>
    );
  if (row === "list")
    return (
      <li className="tree-row fx-name">
        <FileIcon name={name} />
        {input}
        {said}
      </li>
    );
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: the field in it has the focus
    <li
      className="tree-row fx-name"
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockups draw the rows as list items
      role="treeitem"
      aria-level={row.level}
      aria-label={label}
      style={{ "--lvl": row.level - 1 } as CSSProperties}
    >
      <span className="twisty-gap" />
      <FileIcon name={name} folder={row.folder} open={false} />
      {input}
      {said}
    </li>
  );
}
