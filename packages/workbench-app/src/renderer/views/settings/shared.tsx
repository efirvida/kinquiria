import type { Methods } from "@kinquiria/workbench-server/protocol";
import { createContext, type ReactNode, useContext, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";

export type Scope = "user" | "project";
export type SettingValue = NonNullable<Methods["settings.set"]["params"]["value"]>;
export type Provider = Methods["providers.list"]["result"]["providers"][number];
export const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const Context = createContext<{
  scope: Scope;
  values: Methods["settings.get"]["result"]["values"];
  busy: boolean;
  set(key: string, value?: SettingValue): Promise<void>;
} | null>(null);

export function SettingsValues({ scope, children }: { scope: Scope; children: ReactNode }) {
  const bridge = useBridge();
  const request = useRequest("settings.get", { scope });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const set = async (key: string, value?: SettingValue) => {
    setBusy(true);
    try {
      await bridge.request("settings.set", {
        scope,
        key,
        ...(value === undefined ? { reset: true } : { value }),
      });
      setError(undefined);
      request.reload();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Context.Provider
      value={{
        scope,
        values: request.data?.scope === scope ? request.data.values : {},
        busy: busy || request.loading,
        set,
      }}
    >
      {(error ?? request.error) && (
        <p role="alert" className="notice is-error">
          {error ?? request.error}
        </p>
      )}
      {children}
    </Context.Provider>
  );
}
export function useSettings() {
  const value = useContext(Context);
  if (!value) throw new Error("SettingsValues is required");
  return value;
}
export function Section({
  title,
  description,
  children,
  action,
  id,
}: {
  title: string;
  /** The address of the section inside its page. */
  id?: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="set-section" id={id} aria-label={title}>
      <div className="sec-head">
        <div className="grow">
          <h2 className="sec-title">{title}</h2>
          {description && <p className="meta">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Head({
  title,
  children,
  locked = false,
}: {
  title: string;
  children: ReactNode;
  locked?: boolean;
}) {
  return (
    <header className="set-head">
      <h1>{title}</h1>
      <p className="muted">{children}</p>
      {locked && (
        <p className="lock-note">
          <Icon name="lock" />
          The agent cannot change these settings.
        </p>
      )}
    </header>
  );
}
export function Mark({ overridden, reset }: { overridden: boolean; reset(): void }) {
  return overridden ? (
    <span className="setting-mark">
      <span className="tag tag-over">overridden</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
        Reset
      </button>
    </span>
  ) : null;
}
export function SettingMark({ name }: { name: string }) {
  const { values, set, busy } = useSettings();
  return (
    <span aria-busy={busy}>
      <Mark overridden={values[name]?.overridden === true} reset={() => void set(name)} />
    </span>
  );
}
export function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange(): void;
}) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
    />
  );
}
export function BooleanSetting({
  name,
  label,
  description,
  accessibleName = label,
}: {
  name: string;
  label: string;
  description?: string;
  accessibleName?: string;
}) {
  const { values, busy, set } = useSettings();
  const checked = values[name]?.value === true;
  return (
    <div className="set-row">
      <div>
        <p className="row-title">{label}</p>
        {description && <p className="meta">{description}</p>}
        <SettingMark name={name} />
      </div>
      <Toggle
        label={accessibleName}
        checked={checked}
        disabled={busy}
        onChange={() => void set(name, !checked)}
      />
    </div>
  );
}
export function TextSetting({
  name,
  label,
  description,
  type = "text",
}: {
  name: string;
  label: string;
  description?: string;
  type?: "text" | "url" | "email" | "number";
}) {
  const { values, set, busy } = useSettings();
  const value = values[name]?.value;
  return (
    <form
      className="set-row"
      key={`${name}:${value}`}
      onSubmit={(event) => {
        event.preventDefault();
        const input = new FormData(event.currentTarget).get("value")?.toString() ?? "";
        void set(name, type === "number" ? Number(input) : input);
      }}
    >
      <div>
        <p className="row-title">{label}</p>
        {description && <p className="meta">{description}</p>}
        <SettingMark name={name} />
      </div>
      <div className="ctl">
        <input
          className="input"
          aria-label={label}
          name="value"
          type={type}
          defaultValue={typeof value === "string" || typeof value === "number" ? value : ""}
          min={type === "number" ? 1 : undefined}
          max={type === "number" ? 1440 : undefined}
        />
        <button className="btn btn-sm" type="submit" disabled={busy}>
          Save
        </button>
      </div>
    </form>
  );
}

/** Uncontrolled password input: no secret is a React prop or rendered attribute; reset before RPC. */
export function CredentialFields({
  prefix,
  optional = false,
}: {
  prefix: string;
  optional?: boolean;
}) {
  const [environment, setEnvironment] = useState(false);
  return (
    <div className="method">
      <div className="choices" role="radiogroup" aria-label="Where the key comes from">
        <label className="choice">
          <input
            type="radio"
            name={`${prefix}-source`}
            checked={!environment}
            onChange={() => setEnvironment(false)}
          />
          <span>
            <span className="row-title">Type the key</span>
            <span className="meta">Stored in an owner-only file on this computer.</span>
          </span>
        </label>
        <label className="choice">
          <input
            type="radio"
            name={`${prefix}-source`}
            checked={environment}
            onChange={() => setEnvironment(true)}
          />
          <span>
            <span className="row-title">Read it from an environment variable</span>
            <span className="meta">
              Nothing is stored by the app. Use this when a secrets manager sets it.
            </span>
          </span>
        </label>
      </div>
      <div className="fields">
        <label>
          <span className="field-label">API key{optional ? " (optional)" : ""}</span>
          <input
            className="input mono-input"
            type="password"
            name="key"
            autoComplete="off"
            placeholder="Paste the key"
            disabled={environment}
          />
        </label>
        <label>
          <span className="field-label">Environment variable name</span>
          <input
            className="input mono-input"
            type="text"
            name="environment"
            autoComplete="off"
            placeholder="NAME_OF_VARIABLE"
            disabled={!environment}
          />
        </label>
      </div>
      <div className="never">
        <Icon name="lock" />
        <p>
          <strong>
            Stored in an owner-only file, never shown again, never sent to a model or written to a
            log.
          </strong>{" "}
          The agent can see that a key exists, never its value.
        </p>
      </div>
    </div>
  );
}
export function credentialFrom(
  form: FormData,
): Methods["providers.connect"]["params"]["credential"] {
  const environment = form.get("environment")?.toString().trim();
  if (environment) return { kind: "environment", name: environment };
  const key = form.get("key")?.toString();
  return key ? { kind: "value", value: key } : undefined;
}
