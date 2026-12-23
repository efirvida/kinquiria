import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";

/**
 * The one field a name is typed in, over the tree and not inside it: a tree holds only its rows (files-shell.js). Enter
 * asks `onSubmit`, which answers a reason in words or nothing when it worked; Esc cancels. The name without its extension
 * is selected.
 */
export function NameField({
  label,
  value,
  help,
  onSubmit,
  onCancel,
}: {
  label: string;
  value: string;
  help: string;
  onSubmit(name: string): Promise<string | undefined>;
  onCancel(): void;
}) {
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

  return (
    <div className="fx-name">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        ref={field}
        className="input"
        id={id}
        type="text"
        value={name}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={`${id}-help`}
        onChange={(event) => {
          setName(event.target.value);
          setError(undefined);
        }}
        onKeyDown={onKeyDown}
      />
      {error === undefined ? (
        <p className="field-help" id={`${id}-help`}>
          {help}
        </p>
      ) : (
        <p className="field-error" id={`${id}-help`} role="alert">
          <Icon name="alert" size="sm" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
