import { type ReactNode, useId, useState } from "react";

/** A group of a step under its name, with what is done to it beside the name. */
export function Group({
  title,
  beside,
  children,
}: {
  title: ReactNode;
  beside?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="cd-group" aria-labelledby={id}>
      <h2 id={id}>
        {title}
        {beside}
      </h2>
      {children}
    </section>
  );
}

/** A number under its name. What is typed is kept while it is typed, and taken as soon as it is a number that can be. */
export function NumberField({
  label,
  value,
  low,
  high,
  onChange,
}: {
  label: string;
  value: number | undefined;
  low: number;
  high: number;
  /** Nothing: the field was left empty, where it may be. */
  onChange(value: number | undefined): void;
}) {
  const id = useId();
  const [written, setWritten] = useState<string>();
  const taken = (text: string): number | undefined => {
    const number = Number(text);
    return text.trim() !== "" && number >= low && number <= high ? number : undefined;
  };
  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        className="input num"
        id={id}
        type="number"
        step="any"
        min={low}
        max={high}
        value={written ?? value ?? ""}
        aria-invalid={
          (written !== undefined && written !== "" && taken(written) === undefined) || undefined
        }
        onChange={({ target }) => {
          setWritten(target.value);
          const next = taken(target.value);
          if (next !== undefined || target.value === "") onChange(next);
        }}
        onBlur={() => setWritten(undefined)}
      />
    </div>
  );
}

/** Some lines of text under their name. */
export function Words({
  label,
  help,
  rows,
  value,
  onChange,
}: {
  label: string;
  help?: string;
  rows: number;
  value: string;
  onChange(value: string): void;
}) {
  const id = useId();
  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <textarea
        className="textarea"
        id={id}
        rows={rows}
        value={value}
        aria-describedby={help && `${id}-help`}
        onChange={({ target }) => onChange(target.value)}
      />
      {help && (
        <p className="field-help" id={`${id}-help`}>
          {help}
        </p>
      )}
    </div>
  );
}
