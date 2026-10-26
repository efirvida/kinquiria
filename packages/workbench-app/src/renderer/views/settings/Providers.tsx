import type { Methods } from "@gentle-science/workbench-server/protocol";
import { useState } from "react";
import { useBridge, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { CredentialFields, credentialFrom, type Provider, Section } from "./shared";

type Id = Provider["id"];
type Auth = Provider["authMethod"];
const authLabels: Record<Auth, string> = {
  api_key: "API key",
  subscription: "Sign in with a subscription account",
  local: "Local endpoint",
  compatible: "OpenAI-compatible endpoint",
};
const providerIds: Id[] = [
  "anthropic",
  "openai",
  "google",
  "openrouter",
  "ollama",
  "lmstudio",
  "compatible",
];
const names = [
  "Anthropic",
  "OpenAI",
  "Google",
  "OpenRouter",
  "Ollama (local)",
  "LM Studio (local)",
  "Other OpenAI-compatible endpoint",
];
const methods = (id: Id): Auth[] =>
  id === "ollama" || id === "lmstudio"
    ? ["local"]
    : id === "compatible"
      ? ["compatible"]
      : ["api_key", ...(["anthropic", "openai"].includes(id) ? ["subscription" as const] : [])];

export function ProviderRows({
  providers,
  onEdit,
  onChanged,
}: {
  providers: readonly Provider[];
  onEdit?(provider: Provider): void;
  onChanged(): void;
}) {
  const bridge = useBridge();
  const [checking, setChecking] = useState<Id>();
  const [result, setResult] = useState<string>();
  const action = async (
    method: "providers.test" | "providers.refreshModels" | "providers.disconnect",
    id: Id,
  ) => {
    setChecking(id);
    setResult(undefined);
    try {
      const answer = await bridge.request(method, { id });
      setResult(
        answer.reason ??
          (method === "providers.disconnect"
            ? "Disconnected"
            : method === "providers.refreshModels"
              ? `${answer.provider.modelCount} models found`
              : "Connected"),
      );
    } catch {
      setResult("Provider request failed; check the key and endpoint.");
    } finally {
      setChecking(undefined);
      onChanged();
    }
  };
  return (
    <>
      <ul className="rows card prov" aria-label="Providers">
        {providers
          .filter(
            (p) =>
              ["anthropic", "openrouter", "ollama", "compatible"].includes(p.id) ||
              p.status !== "Not connected",
          )
          .map((p) => {
            const displayName = p.id === "ollama" ? "Local endpoint · Ollama" : p.name;
            const state = checking === p.id ? "Checking…" : p.status;
            return (
              <li key={p.id}>
                <span className="tile" aria-hidden="true">
                  {p.name.charAt(0)}
                </span>
                <div className="grow">
                  <p className="row-title">{displayName}</p>
                  <p className="meta">
                    {authLabels[p.authMethod]} ·{" "}
                    {p.credential.source === "environment"
                      ? `environment: ${p.credential.environment}`
                      : p.credential.set
                        ? "stored in an owner-only file"
                        : "no key"}{" "}
                    · {p.modelCount} models
                  </p>
                  {p.baseUrl && <p className="meta mono">{p.baseUrl}</p>}
                </div>
                <span
                  className={`st ${state === "Connected" ? "is-on" : state === "Error" ? "is-error" : "is-off"}`}
                >
                  <Icon
                    name={
                      state === "Connected"
                        ? "check-circle"
                        : state === "Error"
                          ? "alert"
                          : state === "Checking…"
                            ? "loader"
                            : "circle-dashed"
                    }
                  />
                  {state}
                  {p.reason ? ` · ${p.reason}` : ""}
                </span>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  aria-label={`Test connection for ${displayName}`}
                  title={
                    p.status === "Not connected"
                      ? "Not available: connect this provider first"
                      : undefined
                  }
                  disabled={p.status === "Not connected" || checking !== undefined}
                  onClick={() => void action("providers.test", p.id)}
                >
                  Test connection
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  aria-label={`Refresh models for ${displayName}`}
                  title={
                    p.status === "Not connected"
                      ? "Not available: connect this provider first"
                      : undefined
                  }
                  disabled={p.status === "Not connected" || checking !== undefined}
                  onClick={() => void action("providers.refreshModels", p.id)}
                >
                  Refresh models
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  aria-label={`Edit for ${displayName}`}
                  onClick={() =>
                    onEdit ? onEdit(p) : window.location.assign(HREF["settings-providers"])
                  }
                >
                  Edit
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  aria-label={`Disconnect for ${displayName}`}
                  disabled={p.status === "Not connected" || checking !== undefined}
                  onClick={() => void action("providers.disconnect", p.id)}
                >
                  Disconnect
                </button>
              </li>
            );
          })}
      </ul>
      {result && (
        <p role="status" className="notice">
          {result}
        </p>
      )}
    </>
  );
}

export function Providers({ onChanged }: { onChanged(): void }) {
  const bridge = useBridge();
  const list = useRequest("providers.list", {});
  const [id, setId] = useState<Id>("anthropic");
  const [auth, setAuth] = useState<Auth>("api_key");
  const [url, setUrl] = useState("");
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [failed, setFailed] = useState(false);
  const changed = () => {
    list.reload();
    onChanged();
  };
  const select = (next: Id) => {
    setId(next);
    setAuth(methods(next)[0] as Auth);
    setEditing(false);
    setNotice(undefined);
    setUrl(
      next === "ollama"
        ? "http://127.0.0.1:11434"
        : next === "lmstudio"
          ? "http://127.0.0.1:1234/v1"
          : "",
    );
    setVersion((v) => v + 1);
  };
  const save = async (form: HTMLFormElement) => {
    const data = new FormData(form);
    const credential = credentialFrom(data);
    // Clear the input's live value before awaiting; no secret is ever rendered back after submission.
    form.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach((input) => {
      input.value = "";
    });
    const params: Methods["providers.connect"]["params"] = {
      id,
      authMethod: auth,
      ...(url ? { baseUrl: url } : {}),
      ...(credential ? { credential } : {}),
    };
    setBusy(true);
    setNotice(undefined);
    setFailed(false);
    try {
      const response = await bridge.request(
        editing ? "providers.edit" : "providers.connect",
        params,
      );
      setFailed(response.status !== "ok");
      setNotice(
        response.reason ??
          "Saved. Test connection and Refresh models run only when you press them.",
      );
      if (response.status === "ok") setEditing(true);
      changed();
    } catch {
      setFailed(true);
      setNotice(
        "Could not save this connection. Check the credential and endpoint; keys are never shown back.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <header className="set-head">
        <a className="back-link" href={HREF["settings-models"]}>
          <Icon name="chevron-right" />
          Back to Models
        </a>
        <h1>Connect a provider</h1>
        <p className="muted">
          Pick where models come from and how you sign in. Nothing is saved until you press Save,
          and a connection is only tested when you press Test connection.
        </p>
        <p className="lock-note">
          <Icon name="lock" />
          Credentials are never project settings, and the agent cannot change them.
        </p>
      </header>
      <form
        className="connect"
        key={version}
        onSubmit={(e) => {
          e.preventDefault();
          void save(e.currentTarget);
        }}
      >
        <Section title="1. Provider">
          <div className="card step">
            <label className="field-label" htmlFor="settings-provider">
              Provider
            </label>
            <select
              className="select"
              id="settings-provider"
              value={id}
              onChange={(e) => select(e.target.value as Id)}
            >
              {providerIds.map((p, i) => (
                <option value={p} key={p}>
                  {names[i]}
                </option>
              ))}
            </select>
            <p className="meta">
              {id === "anthropic" || id === "openai"
                ? `${id === "anthropic" ? "Anthropic" : "OpenAI"} can be reached with an API key or by signing in with a subscription account.`
                : id === "google"
                  ? "Google is reached with an API key."
                  : id === "openrouter"
                    ? "OpenRouter is reached with an API key."
                    : id === "ollama" || id === "lmstudio"
                      ? `${id === "ollama" ? "Ollama" : "LM Studio"} runs on this machine and needs only its address.`
                      : "Any server that speaks the OpenAI API, with an optional key."}
            </p>
          </div>
        </Section>
        <Section title="2. How to connect">
          <div className="card step">
            <div className="choices methods" role="radiogroup" aria-label="How to connect">
              {(Object.keys(authLabels) as Auth[]).map((method) => (
                <label className="choice" key={method}>
                  <input
                    type="radio"
                    name="method"
                    checked={auth === method}
                    disabled={!methods(id).includes(method)}
                    onChange={() => {
                      setAuth(method);
                      setVersion((v) => v + 1);
                    }}
                  />
                  <span>
                    <span className="row-title">{authLabels[method]}</span>
                    <span className="meta">
                      {method === "api_key"
                        ? "Type a key, or name an environment variable that holds it."
                        : method === "subscription"
                          ? "The provider's own login, where it supports one."
                          : method === "local"
                            ? "A base URL and no key, for Ollama or LM Studio on this machine."
                            : "A base URL and an optional key."}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {auth === "subscription" ? (
              <div className="method">
                <p className="meta">
                  Opens the provider's login in your browser. You sign in there; the app never sees
                  your password.
                </p>
                <div className="card-actions">
                  <button
                    className="btn"
                    type="button"
                    {...unavailable("Subscription sign-in has not been verified in this app")}
                  >
                    <Icon name="external" />
                    Sign in with {id === "anthropic" ? "Anthropic" : "OpenAI"}…
                  </button>
                  <span className="chip chip-inconclusive">
                    <Icon name="alert" />
                    Not yet verified in this app
                  </span>
                </div>
                <p className="meta">
                  Sign-in through the app, rather than through the provider's command-line tool, has
                  not been confirmed yet. If it does not work, use an API key.
                </p>
              </div>
            ) : (
              <>
                {(auth === "local" || auth === "compatible") && (
                  <div className="method">
                    <label>
                      <span className="field-label">Base URL</span>
                      <input
                        className="input mono-input"
                        type="url"
                        required
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        placeholder="https://llm.example.org/v1"
                      />
                    </label>
                    {auth === "local" && (
                      <p className="meta">
                        No key. Ollama listens on port 11434 and LM Studio on 1234. Nothing leaves
                        this machine.
                      </p>
                    )}
                  </div>
                )}
                {auth !== "local" && (
                  <CredentialFields prefix="provider" optional={auth === "compatible"} />
                )}
              </>
            )}
          </div>
        </Section>
        <Section
          title="3. Test and save"
          description="Testing sends one request to the provider, only when you press the button."
        >
          <div className="card step">
            <div className="card-actions first">
              <button
                className="btn"
                type="button"
                {...(!editing
                  ? unavailable(
                      "Testing an unsaved connection has no server method; save the connection first",
                    )
                  : {})}
                onClick={async () => {
                  if (!editing) return;
                  setBusy(true);
                  try {
                    const answer = await bridge.request("providers.test", { id });
                    setFailed(answer.status !== "ok");
                    setNotice(answer.reason ?? "Connected");
                  } finally {
                    setBusy(false);
                    changed();
                  }
                }}
              >
                <Icon name="plug" />
                Test connection
              </button>
            </div>
            <div className="card-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || auth === "subscription"}
              >
                <Icon name="check" />
                Save
              </button>
              <a className="btn btn-ghost" href={HREF["settings-models"]}>
                Cancel
              </a>
            </div>
            {notice && (
              <p
                className={`notice${failed ? " is-error" : ""}`}
                role={failed ? "alert" : "status"}
              >
                {notice}
              </p>
            )}
          </div>
        </Section>
      </form>
    </>
  );
}
