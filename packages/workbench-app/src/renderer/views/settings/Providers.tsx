import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { ProviderPlugins } from "./ProviderPlugins";
import { CredentialFields, credentialFrom, type Provider, Section } from "./shared";

type Id = string;
type Auth = Provider["authMethod"];
const authLabels: Record<Auth, string> = {
  api_key: "API key",
  subscription: "Sign in with a subscription account",
  local: "Local endpoint",
  compatible: "OpenAI-compatible endpoint",
};
const connects: Record<Auth, string> = {
  api_key: "API key",
  subscription: "Account sign-in",
  local: "Local endpoint",
  compatible: "OpenAI-compatible",
};
const note = (name: string, methods: readonly Auth[]) =>
  methods.includes("local")
    ? `${name} runs on this machine and needs only its address.`
    : methods.includes("compatible")
      ? "Any server that speaks the OpenAI API, with an optional key."
      : methods.includes("subscription")
        ? methods.includes("api_key")
          ? `${name} can be reached with an API key or by signing in with a subscription account.`
          : `${name} is reached by signing in with a subscription account.`
        : `${name} is reached with an API key.`;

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
      <div className="card prov-card">
        <table className="table prov-table" aria-label="Providers">
          <colgroup>
            <col />
            <col />
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Provider</th>
              <th scope="col">Connects with</th>
              <th scope="col">Models</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {providers
              // Only providers the person connected; the way to add one is "Connect a provider…".
              .filter((p) => p.status !== "Not connected")
              .map((p) => {
                const displayName = p.id === "ollama" ? "Local endpoint · Ollama" : p.name;
                const state = checking === p.id ? "Checking…" : p.status;
                const credential =
                  p.credential.source === "environment"
                    ? `Environment: ${p.credential.environment}`
                    : p.credential.set
                      ? "Stored in an owner-only file"
                      : p.authMethod === "api_key"
                        ? "No API key"
                        : p.authMethod === "local" || p.authMethod === "compatible"
                          ? "no key"
                          : undefined;
                return (
                  <tr key={p.id}>
                    <td>
                      <span className="prov-name">
                        <span className="tile" aria-hidden="true">
                          {p.name.charAt(0)}
                        </span>
                        <span className="row-title">{displayName}</span>
                      </span>
                    </td>
                    <td>
                      <span className="cell-title">{connects[p.authMethod]}</span>
                      {p.baseUrl ? (
                        <p className="meta">
                          <span className="mono">{p.baseUrl}</span>
                          {credential ? ` · ${credential}` : ""}
                        </p>
                      ) : (
                        credential && <p className="meta">{credential}</p>
                      )}
                    </td>
                    <td>{p.modelCount} models</td>
                    <td>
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
                    </td>
                    <td>
                      <div className="prov-actions">
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          type="button"
                          aria-label={`Test connection for ${displayName}`}
                          title={`Test connection for ${displayName}`}
                          disabled={checking !== undefined}
                          onClick={() => void action("providers.test", p.id)}
                        >
                          <Icon name="plug" />
                        </button>
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          type="button"
                          aria-label={`Refresh models for ${displayName}`}
                          title={`Refresh models for ${displayName}`}
                          disabled={checking !== undefined}
                          onClick={() => void action("providers.refreshModels", p.id)}
                        >
                          <Icon name="refresh" />
                        </button>
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          type="button"
                          aria-label={`Edit for ${displayName}`}
                          title={`Edit for ${displayName}`}
                          onClick={() =>
                            onEdit ? onEdit(p) : window.location.assign(HREF["settings-providers"])
                          }
                        >
                          <Icon name="pencil" />
                        </button>
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          type="button"
                          aria-label={`Disconnect for ${displayName}`}
                          title={`Disconnect for ${displayName}`}
                          disabled={checking !== undefined}
                          onClick={() => void action("providers.disconnect", p.id)}
                        >
                          <Icon name="link-off" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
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
  // Plugins finish loading after the window opens; their providers arrive as an event.
  useEvent("providers.changed", () => list.reload());
  const rows = list.data?.providers ?? [];
  const [picked, setPicked] = useState<Id>();
  const row = rows.find((p) => p.id === picked) ?? rows[0];
  const id = row?.id ?? "";
  const [chosen, setAuth] = useState<Auth>("api_key");
  const auth = row?.methods.includes(chosen) ? chosen : (row?.methods[0] ?? chosen);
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
    const target = rows.find((p) => p.id === next);
    setPicked(next);
    setAuth(target?.methods[0] ?? "api_key");
    setEditing(false);
    setNotice(undefined);
    setUrl(target?.baseUrl ?? "");
    setVersion((v) => v + 1);
  };
  const signIn = async () => {
    setBusy(true);
    setNotice(undefined);
    setFailed(false);
    try {
      const response = await bridge.request("providers.signIn", { id });
      if (response.status === "ok" && !response.authUrl) {
        // Already signed in on this machine: nothing to open.
        setEditing(true);
        setNotice(response.reason ?? "Connected.");
        return;
      }
      if (response.status !== "ok" || !response.authUrl) {
        setFailed(true);
        setNotice(response.reason ?? "Sign-in could not start; try again.");
        return;
      }
      window.open(response.authUrl, "_blank", "noopener,noreferrer");
      setNotice("Waiting for you to sign in in the browser.");
      for (let waited = 0; waited < 600; waited += 2) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const row = (await bridge.request("providers.list", {})).providers.find((p) => p.id === id);
        if (row?.status === "Connected") {
          setEditing(true);
          setNotice("Signed in. Refresh models runs only when you press it.");
          return;
        }
        if (row?.status === "Error") {
          setFailed(true);
          setNotice(row.reason ?? "Sign-in did not finish.");
          return;
        }
      }
      setFailed(true);
      setNotice("Sign-in did not finish in time; try again.");
    } catch {
      setFailed(true);
      setNotice("Sign-in could not start; try again.");
    } finally {
      setBusy(false);
      changed();
    }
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
          "Saved. Its models were read; Test connection and Refresh models run again only when you press them.",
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
              onChange={(e) => select(e.target.value)}
            >
              {rows.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <p className="meta">{row ? note(row.name, row.methods) : ""}</p>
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
                    disabled={!row?.methods.includes(method)}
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
                    disabled={busy}
                    onClick={() => void signIn()}
                  >
                    <Icon name="external" />
                    Sign in with {row?.name}…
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
      <ProviderPlugins onChanged={changed} />
    </>
  );
}
