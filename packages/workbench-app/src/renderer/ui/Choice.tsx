import type { ReactNode } from "react";

/** One thing to choose in a dialog, in a box: one of several, or one to have or not, with a line that says what it means. */
export function Choice({
  among,
  checked,
  disabled = false,
  label,
  children,
  onChange,
}: {
  /** The name of the group it is one of; without it, it is chosen by itself. */
  among?: string;
  checked: boolean;
  disabled?: boolean;
  label: ReactNode;
  children?: ReactNode;
  onChange(checked: boolean): void;
}) {
  return (
    <label className="choice">
      <input
        type={among === undefined ? "checkbox" : "radio"}
        name={among}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <b>{label}</b>
        {children !== undefined && children !== false && <span className="meta">{children}</span>}
      </span>
    </label>
  );
}
