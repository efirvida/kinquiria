import { useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import type { Provider } from "./types";

/** The same Escape/outside-click behaviour as the shell's ThemeMenu. */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);
  return { open, setOpen, root, button };
}

export function Years({
  prefix,
  from,
  to,
  onFrom,
  onTo,
}: {
  prefix: string;
  from: number;
  to: number;
  onFrom(value: number): void;
  onTo(value: number): void;
}) {
  const years = Array.from({ length: new Date().getFullYear() - 1899 }, (_, n) => 1900 + n);
  return (
    <>
      <span className="field-label">Years</span>
      <label className="sr-only" htmlFor={`${prefix}-from`}>
        From
      </label>
      <select
        className="select"
        id={`${prefix}-from`}
        value={from}
        onChange={(e) => onFrom(Number(e.target.value))}
      >
        {years.map((year) => (
          <option key={year}>{year}</option>
        ))}
      </select>
      <span className="muted">to</span>
      <label className="sr-only" htmlFor={`${prefix}-to`}>
        To
      </label>
      <select
        className="select"
        id={`${prefix}-to`}
        value={to}
        onChange={(e) => onTo(Number(e.target.value))}
      >
        {years.map((year) => (
          <option key={year}>{year}</option>
        ))}
      </select>
    </>
  );
}

export function Providers({
  providers,
  selected,
  toggle,
  ask = false,
}: {
  providers: readonly Provider[];
  selected: readonly Provider[];
  toggle(id: string, on: boolean): void;
  ask?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup specifies a div group, not a fieldset
    <div className="prov" role="group" aria-label="Providers">
      {providers
        // A provider without a key is not used by the agent's search, so Options does not offer it.
        .filter((provider) => !ask || provider.keyState !== "missing")
        .map((provider) => {
          const missing = provider.keyState === "missing";
          return (
            <label
              key={provider.id}
              className={missing ? "is-inactive" : undefined}
              title={
                missing
                  ? `Needs a key. Add one in Settings, Data sources.${ask ? " It will be skipped." : ""}`
                  : provider.coverage
              }
            >
              <input
                type="checkbox"
                checked={selected.some((p) => p.id === provider.id)}
                disabled={missing && !ask}
                onChange={(e) => toggle(provider.id, e.target.checked)}
              />
              {provider.name}
              {missing && (
                <span className={ask ? "tag tag-warn" : "tag"}>
                  <Icon name="key" />
                  {ask ? "no key · skipped" : "no key"}
                </span>
              )}
            </label>
          );
        })}
    </div>
  );
}

export function Segment<T extends string | number>({
  label,
  values,
  value,
  onChange,
}: {
  label: string;
  values: readonly { value: T; label: string; icon?: "arrow-left" | "arrow-right" }[];
  value: T;
  onChange(value: T): void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup specifies segmented div groups
    <div className="seg" role="group" aria-label={label}>
      {values.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.icon && <Icon name={option.icon} size="sm" />}
        </button>
      ))}
    </div>
  );
}

export function Notice({ error }: { error: string | undefined }) {
  return error === undefined ? null : (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      {error}
    </p>
  );
}

export function relativeTime(ts: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
