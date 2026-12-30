import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, type RefObject, useCallback, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { Modal } from "../../ui/Modal";
import { type DurationUnit, formatDuration, parseDuration } from "./notebook-settings";
import { type SettingValue, useSettings } from "./shared";

/** The pieces every Settings page is made of (settings.css, settings.js of the mockups). */

export function PageHead({ title, children }: { title: string; children: ReactNode }) {
  return (
    <header className="set-head">
      <h1>{title}</h1>
      <p className="muted">{children}</p>
    </header>
  );
}

/** One subject of a page. `shared` is a subject that no project can change. */
export function Block({
  id,
  title,
  note,
  action,
  shared = false,
  children,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  action?: ReactNode;
  shared?: boolean;
  children: ReactNode;
}) {
  const { scope } = useSettings();
  return (
    <section
      className={`set-section${shared && scope === "project" ? " is-shared" : ""}`}
      id={id}
      aria-labelledby={`${id}-title`}
    >
      <div className="sec-head">
        <div className="grow">
          <h2 className="sec-title" id={`${id}-title`} tabIndex={-1}>
            {title}
          </h2>
          {note !== undefined && <p className="meta">{note}</p>}
        </div>
        {action}
        {shared && (
          <span className="meta shared-note">
            <Trans>Same in all projects</Trans>
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

const useChanged = (names: readonly string[], more: number): string => {
  const { scope, values } = useSettings();
  const { t } = useLingui();
  const count =
    more +
    (scope === "project" ? names.filter((name) => values[name]?.overridden === true).length : 0);
  return count === 0
    ? ""
    : t`${plural(count, { one: "# changed for this project", other: "# changed for this project" })}`;
};

/** What a page keeps folded; it stays as the person left it. */
export function Advanced({
  page,
  hint,
  names = [],
  changed = 0,
  children,
}: {
  page: string;
  hint: string;
  /** The settings inside, to say how many this project changes. */
  names?: readonly string[];
  changed?: number;
  children: ReactNode;
}) {
  const key = `gs-fold-settings-${page}`;
  const [opened] = useState(() => localStorage.getItem(key) === "open");
  const said = useChanged(names, changed);
  return (
    <details
      className="adv is-folded"
      id="adv"
      open={opened}
      onToggle={(event) => {
        if (event.target === event.currentTarget)
          localStorage.setItem(key, event.currentTarget.open ? "open" : "closed");
      }}
    >
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <span className="label">
          <Trans>Advanced</Trans>
        </span>
        <span className="meta hint">{hint}</span>
        <span className="meta changed">{said}</span>
      </summary>
      {children}
    </details>
  );
}

/** One subject of Advanced, opening in place. */
export function Subject({
  id,
  label,
  hint,
  names = [],
  changed = 0,
  children,
}: {
  id: string;
  label: string;
  hint?: string | undefined;
  names?: readonly string[];
  changed?: number;
  children: ReactNode;
}) {
  const said = useChanged(names, changed);
  return (
    <details className="adv-row is-folded" id={id}>
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <span className="label">{label}</span>
        <span className="meta hint">{hint}</span>
        <span className="meta changed">{said}</span>
      </summary>
      <div className="adv-body">{children}</div>
    </details>
  );
}

/** What this project changed, with the way back. */
export function Over({
  label,
  back,
  onBack,
  short = false,
}: {
  /** The setting, for who hears the button. */
  label: string;
  /** The value of all projects, in words. */
  back: string;
  onBack(): void;
  /** In a table cell. */
  short?: boolean;
}) {
  const { t } = useLingui();
  return (
    <p className="over">
      <span className="tag tag-over">
        {short ? <Trans>Changed</Trans> : <Trans>Changed for this project</Trans>}
      </span>
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        title={t`Go back to ${back}`}
        aria-label={
          short ? t`Undo: ${label} goes back to ${back}` : t`Go back to ${back}: ${label}`
        }
        onClick={onBack}
      >
        {short ? <Trans>Undo</Trans> : <Trans>Go back to {back}</Trans>}
      </button>
    </p>
  );
}

/** One setting: its name, a line about it, and its control. */
export function Row({
  label,
  labelFor,
  labelId,
  note,
  below,
  children,
}: {
  label: ReactNode;
  labelFor?: string;
  labelId?: string;
  note?: ReactNode;
  /** Under the note: what changed, what the last press answered. */
  below?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="set-row">
      <div>
        <p className="row-title" id={labelId}>
          {labelFor === undefined ? label : <label htmlFor={labelFor}>{label}</label>}
        </p>
        {note !== undefined && <p className="meta">{note}</p>}
        {below}
      </div>
      <div className="ctl">{children}</div>
    </div>
  );
}

export function Switch({
  checked,
  labelledBy,
  label,
  disabled,
  title,
  onChange,
}: {
  checked: boolean;
  labelledBy?: string;
  label?: string;
  disabled?: boolean;
  title?: string;
  onChange(value: boolean): void;
}) {
  return (
    <button
      className="switch"
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-label={label}
      disabled={disabled}
      title={title}
      onClick={() => onChange(!checked)}
    />
  );
}

/** A stored setting that is on or off. */
export function SwitchSetting({
  name,
  label,
  note,
}: {
  name: string;
  label: string;
  note?: ReactNode;
}) {
  const { t } = useLingui();
  const { values, all, set } = useSettings();
  const id = useId();
  const field = values[name];
  return (
    <Row
      label={label}
      labelId={id}
      note={note}
      below={
        field?.overridden && (
          <Over
            label={label}
            back={all[name]?.value === true ? t`on` : t`off`}
            onBack={() => void set(name)}
          />
        )
      }
    >
      <Switch
        checked={field?.value === true}
        labelledBy={id}
        disabled={field === undefined}
        onChange={(value) => void set(name, value)}
      />
    </Row>
  );
}

export interface Option {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

/** A stored setting that is one of a list. */
export function SelectSetting({
  name,
  label,
  note,
  options,
  read = String,
  write = (value) => value,
  below,
}: {
  name: string;
  label: string;
  note?: ReactNode;
  options: readonly Option[];
  read?(value: SettingValue): string;
  write?(value: string): SettingValue;
  below?: ReactNode;
}) {
  const { values, all, set } = useSettings();
  const id = useId();
  const field = values[name];
  const value = field === undefined ? "" : read(field.value);
  const wordOf = (one: string) => options.find((option) => option.value === one)?.label ?? one;
  const back = all[name];
  return (
    <Row
      label={label}
      labelFor={id}
      note={note}
      below={
        <>
          {field?.overridden && back !== undefined && (
            <Over label={label} back={wordOf(read(back.value))} onBack={() => void set(name)} />
          )}
          {below}
        </>
      }
    >
      <select
        className="select"
        id={id}
        value={value}
        disabled={field === undefined}
        onChange={(event) => void set(name, write(event.target.value))}
      >
        {!options.some((option) => option.value === value) && (
          <option value={value}>{value}</option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

/** A stored length of time, shown in the unit a person thinks in, and refused outside its range with the reason. */
export function TimeSetting({
  name,
  label,
  note,
  unit,
  min,
  max,
  refusal,
  errorId,
  onRefused,
}: {
  name: string;
  label: string;
  note?: ReactNode;
  unit: DurationUnit;
  /** In seconds. */
  min: number;
  max: number;
  refusal: string;
  /** The line of the page where `onRefused` says the reason. */
  errorId: string;
  /** The reason of a refusal, or nothing when the value was good. */
  onRefused(reason: string | undefined): void;
}) {
  const { values, all, set } = useSettings();
  const id = useId();
  const field = values[name];
  const shown = (value: unknown) => formatDuration(typeof value === "number" ? value : 0, unit);
  const stored = shown(field?.value);
  const [text, setText] = useState(stored.text);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(stored.text);
    setBad(false);
  }, [stored.text]);
  const save = () => {
    if (text === stored.text) return;
    const typed = parseDuration(text, stored.unit);
    const refused = "problem" in typed || typed.seconds < min || typed.seconds > max;
    setBad(refused);
    onRefused(refused ? refusal : undefined);
    if (!refused) void set(name, typed.seconds);
  };
  const back = shown(all[name]?.value);
  return (
    <Row
      label={label}
      labelFor={id}
      note={note}
      below={
        field?.overridden && (
          <Over label={label} back={`${back.text} ${back.unit}`} onBack={() => void set(name)} />
        )
      }
    >
      <input
        className="input input-num"
        id={id}
        type="text"
        inputMode="decimal"
        value={text}
        disabled={field === undefined}
        aria-invalid={bad}
        aria-describedby={bad ? errorId : undefined}
        onChange={(event) => {
          setText(event.target.value);
          setBad(false);
          onRefused(undefined);
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
        }}
      />
      <span className="meta">{stored.unit}</span>
    </Row>
  );
}

/**
 * A stored text that is one for the person, in every project. It is saved when they leave the field or press Enter; what is
 * not of its type is refused with the reason.
 */
export function TextSetting({
  name,
  id,
  type,
  label,
  note,
  refusal,
  placeholder,
  below,
  after,
}: {
  name: string;
  id: string;
  type: "email" | "url" | "text";
  label: string;
  note?: ReactNode;
  refusal: string;
  placeholder?: string;
  below?: ReactNode;
  /** Beside the field, with what is written in it. */
  after?(typed: string): ReactNode;
}) {
  const bridge = useBridge();
  const { all, reload } = useSettings();
  const stored = all[name]?.value;
  const saved = typeof stored === "string" ? stored : undefined;
  const [typed, setTyped] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const text = typed ?? saved ?? "";
  const save = (input: HTMLInputElement) => {
    const value = text.trim();
    if (value === saved) return;
    if (!input.checkValidity()) return setProblem(refusal);
    bridge.request("settings.set", { scope: "user", key: name, value }).then(
      () => {
        setProblem(undefined);
        reload();
      },
      () => setProblem(refusal),
    );
  };
  return (
    <Row
      label={label}
      labelFor={id}
      note={note}
      below={
        <>
          <Say bad>{problem}</Say>
          {below}
        </>
      }
    >
      <input
        className="input"
        id={id}
        type={type}
        autoComplete="off"
        placeholder={placeholder}
        value={text}
        disabled={saved === undefined}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={(event) => save(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key === "Enter") save(event.currentTarget);
        }}
      />
      {after?.(text.trim())}
    </Row>
  );
}

/** The line that answers a press, under the thing that was pressed. */
export function Say({ children, bad = false }: { children: ReactNode; bad?: boolean }) {
  if (children === undefined || children === "") return null;
  return bad ? (
    <p className="warn-line" role="alert">
      <Icon name="alert" />
      <span>{children}</span>
    </p>
  ) : (
    <p className="say" role="status">
      {children}
    </p>
  );
}

/** The "…" of a row. */
export function More({ name, rows }: { name: string; rows(): readonly MenuRow[] }) {
  const { t } = useLingui();
  return (
    <MenuButton
      label={name}
      name={t`More for ${name}`}
      title={t`More`}
      className="btn btn-ghost btn-icon btn-sm"
      rows={rows}
    >
      <Icon name="more" />
    </MenuButton>
  );
}

/** A form or a question of Settings. */
export function SetDialog({
  id,
  title,
  alert,
  onClose,
  children,
}: {
  id: string;
  title: ReactNode;
  alert?: boolean;
  onClose(): void;
  children: ReactNode;
}) {
  return createPortal(
    <Modal
      title=""
      labelledBy={`${id}-t`}
      className="is-modal set-dialog"
      id={id}
      {...(alert === undefined ? {} : { alert })}
      onCancel={onClose}
    >
      <h2 className="dialog-title" id={`${id}-t`}>
        {title}
      </h2>
      {children}
    </Modal>,
    document.body,
  );
}

/**
 * A key: typed, or named as an environment variable. The input is not controlled: no secret is a React prop or a
 * rendered attribute. `keyFrom` reads it once and empties it.
 */
export function KeyFields({
  label,
  describedBy,
  first = false,
}: {
  label?: string;
  describedBy?: string;
  first?: boolean;
}) {
  const { t } = useLingui();
  const id = useId();
  const [environment, setEnvironment] = useState(false);
  return (
    <>
      <label className="field-label" htmlFor={id}>
        {label ?? t`Key`}
      </label>
      <input
        className="input mono"
        key={String(environment)}
        id={id}
        name={environment ? "environment" : "key"}
        type={environment ? "text" : "password"}
        placeholder={environment ? t`Name of the variable` : t`Paste the key`}
        autoComplete="off"
        aria-describedby={describedBy}
        {...(first ? { "data-autofocus": "" } : {})}
      />
      <label className="check-line">
        <input
          type="checkbox"
          checked={environment}
          onChange={(event) => setEnvironment(event.target.checked)}
        />
        <Trans>It is in an environment variable</Trans>
      </label>
    </>
  );
}

export function keyFrom(
  form: HTMLFormElement,
): { kind: "environment"; name: string } | { kind: "value"; value: string } | undefined {
  const data = new FormData(form);
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="password"]'))
    input.value = "";
  const environment = data.get("environment")?.toString().trim();
  if (environment) return { kind: "environment", name: environment };
  const value = data.get("key")?.toString();
  return value ? { kind: "value", value } : undefined;
}

/**
 * The address inside a page: `#/settings/models/plugins` opens the folds around that place, moves the page (never the
 * window) to it and puts the keyboard there. A name with no place on the page is a question, which the page opens.
 */
export function usePlace(scroller: RefObject<HTMLElement | null>, place: string | undefined) {
  useEffect(() => {
    const box = scroller.current;
    if (!box || place === undefined) return;
    let settled: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      const goal = box.querySelector<HTMLElement>(`#${CSS.escape(place)}`);
      if (goal === null) return;
      if (settled === undefined)
        for (let up: HTMLElement | null = goal; up !== null && up !== box; up = up.parentElement)
          if (up instanceof HTMLDetailsElement) up.open = true;
      box.scrollTop += goal.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (settled !== undefined) return;
      (goal.querySelector<HTMLElement>("summary, h2") ?? goal).focus({ preventScroll: true });
      settled = setTimeout(leave, 3000);
    };
    const moved = ["wheel", "pointerdown", "keydown"] as const;
    const leave = () => {
      watch.disconnect();
      clearTimeout(settled);
      for (const name of moved) box.removeEventListener(name, leave);
    };
    for (const name of moved) box.addEventListener(name, leave, { passive: true });
    // The place, and what is above it, are drawn as the server answers: it stays in view until the person moves or it settles.
    const watch = new MutationObserver(show);
    watch.observe(box, { childList: true, subtree: true });
    show();
    return leave;
  }, [place, scroller]);
}
