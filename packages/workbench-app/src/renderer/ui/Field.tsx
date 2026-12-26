import { type ReactNode, useId } from "react";

/** A field of a dialog under its name. */
export function Field({
  label,
  help,
  children,
}: {
  label: string;
  help?: string;
  children(id: string): ReactNode;
}) {
  const id = useId();
  return (
    <div className="dialog-field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {help !== undefined && <p className="meta">{help}</p>}
    </div>
  );
}
