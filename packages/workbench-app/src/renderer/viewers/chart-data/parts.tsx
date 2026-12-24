import { type ReactNode, useId } from "react";
import { Icon, type IconName } from "../../ui/Icon";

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
