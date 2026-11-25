import { type CSSProperties, type KeyboardEvent, useId, useState } from "react";
import { Icon } from "../../ui/Icon";
import type { NewKind } from "./newEntry";

/**
 * The name row of files-new.html: an input with the file or folder icon, where the new entry will be.
 * Enter asks `onSubmit` (it answers a reason in words, or nothing when it worked); Esc or leaving the row cancels.
 */
export function NewEntryRow({
  kind,
  level,
  onSubmit,
  onCancel,
}: {
  kind: NewKind;
  level: number;
  onSubmit(name: string): Promise<string | undefined>;
  onCancel(): void;
}) {
  const [name, setName] = useState("");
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
        <Icon name={kind === "folder" ? "folder" : "file"} />
        <input
          className="input"
          type="text"
          // biome-ignore lint/a11y/noAutofocus: the row is opened by the person to be typed in
          autoFocus
          value={name}
          aria-label={kind === "folder" ? "New folder name" : "New file name"}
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
        <p className="field-help">Enter to create · Esc to cancel</p>
      )}
    </div>
  );
}
