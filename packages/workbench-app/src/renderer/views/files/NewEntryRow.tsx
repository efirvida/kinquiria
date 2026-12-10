import { type CSSProperties, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import type { NewKind } from "./newEntry";

/**
 * The name row of files-new.html: an input with the file or folder icon, where the new entry will be.
 * Enter asks `onSubmit` (it answers a reason in words, or nothing when it worked); Esc or leaving the row cancels.
 * With `rename` it is the same row in the place of an entry (files-tree-actions.html): its name is typed over.
 */
export function NewEntryRow({
  kind,
  level,
  onSubmit,
  onCancel,
  rename,
  icon,
}: {
  kind: NewKind;
  level: number;
  /** The name of the entry being renamed: the row starts with it, selected, and says Rename where it says New. */
  rename?: string;
  /** The entry's own icon, when it is a rename. */
  icon?: IconName;
  onSubmit(name: string): Promise<string | undefined>;
  onCancel(): void;
}) {
  const [name, setName] = useState(rename ?? "");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (rename !== undefined) field.current?.select();
  }, [rename]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const errorId = useId();

  const onKeyDown = (press: KeyboardEvent<HTMLInputElement>) => {
    if (press.key === "Escape") {
      press.preventDefault();
      onCancel();
    } else if (press.key === "Enter") {
      press.preventDefault();
      if (busy) return;
      setBusy(true);
      void onSubmit(name).then((reason) => {
        setBusy(false);
        if (reason !== undefined) setError(reason);
      });
    }
  };

  return (
    <div className="tree-new" role="none" style={{ "--lvl": level - 1 } as CSSProperties}>
      <span className="tree-new-row">
        <span className="twisty-gap" />
        <Icon name={icon ?? (kind === "folder" ? "folder" : "file")} />
        <input
          className="input"
          type="text"
          // biome-ignore lint/a11y/noAutofocus: the row is opened by the person to be typed in
          autoFocus
          ref={field}
          value={name}
          aria-label={
            rename !== undefined
              ? `Rename ${rename}`
              : kind === "folder"
                ? "New folder name"
                : "New file name"
          }
          aria-invalid={error !== undefined ? true : undefined}
          aria-describedby={error !== undefined ? errorId : undefined}
          spellCheck={false}
          autoComplete="off"
          onChange={(change) => {
            setName(change.target.value);
            setError(undefined);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => !busy && onCancel()}
        />
      </span>
      {error !== undefined ? (
        <p className="field-error" id={errorId} role="alert">
          <Icon name="alert" size="sm" />
          {error}
        </p>
      ) : (
        <p className="field-help">
          {rename !== undefined ? "Enter to rename" : "Enter to create"} · Esc to cancel
        </p>
      )}
    </div>
  );
}
