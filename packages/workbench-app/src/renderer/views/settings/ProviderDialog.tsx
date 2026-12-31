import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { sayPlain } from "../../bridge/refusal";
import { Icon } from "../../ui/Icon";
import { KeyFields, keyFrom, SetDialog } from "./page";
import type { Provider } from "./shared";

type Auth = Provider["authMethod"];
const ADDRESS: Record<string, string> = {
  ollama: "http://127.0.0.1:11434",
  lmstudio: "http://127.0.0.1:1234/v1",
};

/** "Ollama, on this computer": where a provider runs is part of its name. */
export const providerName = (provider: Provider, here: string): string =>
  provider.methods.includes("local") ? `${provider.name}, ${here}` : sayPlain(provider.name);

/** The provider decides how it connects: a key, an account, or an address on this computer (settings-models.html). */
export function ProviderDialog({
  providers,
  edited,
  first,
  onClose,
  onChanged,
}: {
  providers: readonly Provider[];
  /** The connection to change; without it, a new one is made. */
  edited?: Provider | undefined;
  /** The one that a new connection begins with. */
  first?: Provider | undefined;
  onClose(): void;
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const start = edited ?? first ?? providers.find(({ id }) => id === "anthropic") ?? providers[0];
  const [id, setId] = useState(start?.id ?? "");
  const provider = providers.find((one) => one.id === id);
  const [url, setUrl] = useState(start?.baseUrl ?? ADDRESS[start?.id ?? ""] ?? "");
  const [chosen, setChosen] = useState<Auth | undefined>(edited?.authMethod);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState<string>();
  const methods = provider?.methods ?? [];
  const auth = chosen !== undefined && methods.includes(chosen) ? chosen : methods[0];
  const both = methods.includes("api_key") && methods.includes("subscription");

  const signIn = async () => {
    const answer = await bridge.request("providers.signIn", { id });
    if (answer.status !== "ok") return setProblem(answer.reason ?? t`The sign-in could not start.`);
    if (answer.authUrl === undefined) return onClose();
    window.open(answer.authUrl, "_blank", "noopener,noreferrer");
    setWaiting(true);
    for (let waited = 0; waited < 600; waited += 2) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const now = (await bridge.request("providers.list", {})).providers.find(
        (one) => one.id === id,
      );
      if (now?.status === "Connected") return onClose();
      if (now?.status === "Error") {
        setWaiting(false);
        return setProblem(now.reason ?? t`The sign-in did not finish.`);
      }
    }
    setWaiting(false);
    setProblem(t`The sign-in did not finish.`);
  };
  const connect = async (form: HTMLFormElement) => {
    const credential = keyFrom(form);
    const params: Methods["providers.connect"]["params"] = {
      id,
      authMethod: auth as Auth,
      ...(url === "" || auth === "api_key" ? {} : { baseUrl: url }),
      ...(credential === undefined ? {} : { credential }),
    };
    const answer = await bridge.request(
      edited === undefined ? "providers.connect" : "providers.edit",
      params,
    );
    // Offline is not a refusal: the connection is kept, and its models are read when there is a network.
    if (answer.status === "ok") return onClose();
    const said = /refused the key/.test(answer.reason ?? "")
      ? t`The provider refused the key.`
      : (answer.reason ?? t`The provider did not answer.`);
    if (edited !== undefined) return setProblem(said);
    await bridge.request("providers.disconnect", { id });
    setProblem(t`${said} Nothing was saved.`);
  };
  const submit = async (form: HTMLFormElement) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await (auth === "subscription" ? signIn() : connect(form));
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  return (
    <SetDialog id="dlg-connect" title={<Trans>Connect a provider</Trans>} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <label className="field-label" htmlFor="provider">
          <Trans>Provider</Trans>
        </label>
        <select
          className="select"
          id="provider"
          value={id}
          data-autofocus=""
          disabled={edited !== undefined}
          onChange={({ target }) => {
            const next = providers.find((one) => one.id === target.value);
            setId(target.value);
            setChosen(undefined);
            setUrl(next?.baseUrl ?? ADDRESS[target.value] ?? "");
            setProblem(undefined);
          }}
        >
          {providers.map((one) => (
            <option key={one.id} value={one.id}>
              {providerName(one, t`on this computer`)}
            </option>
          ))}
        </select>
        {both && (
          // biome-ignore lint/a11y/useSemanticElements: the mockup's segmented control is a group of buttons
          <div className="seg" id="method" role="group" aria-label={t`How to connect`}>
            <button
              type="button"
              aria-pressed={auth === "api_key"}
              onClick={() => setChosen("api_key")}
            >
              <Trans>Key</Trans>
            </button>
            <button
              type="button"
              aria-pressed={auth === "subscription"}
              onClick={() => setChosen("subscription")}
            >
              <Trans>Sign in with your account</Trans>
            </button>
          </div>
        )}
        {(auth === "local" || auth === "compatible") && (
          <div>
            <label className="field-label" htmlFor="base-url">
              <Trans>Address</Trans>
            </label>
            <input
              className="input mono"
              id="base-url"
              type="url"
              required
              placeholder="https://llm.example.org/v1"
              autoComplete="off"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </div>
        )}
        {(auth === "api_key" || auth === "compatible") && (
          <>
            <div key={id}>
              <KeyFields
                describedBy="key-note"
                {...(auth === "compatible" ? { label: t`Key (if the server needs one)` } : {})}
              />
            </div>
            <p className="meta result-line" id="key-note">
              <Trans>
                Kept in a file only you can read. It is never shown again, sent to a model or
                written to a log.
              </Trans>
            </p>
          </>
        )}
        {auth === "subscription" && (
          <p className="meta result-line" role={waiting ? "status" : undefined}>
            {waiting ? (
              <Trans>Waiting for you to sign in in the browser.</Trans>
            ) : (
              <Trans>
                Your browser opens the provider’s page. You sign in there; the application never
                sees your password.
              </Trans>
            )}
          </p>
        )}
        {auth === "local" && (
          <p className="meta result-line">
            <Trans>No key is needed. Nothing leaves this computer.</Trans>
          </p>
        )}
        {problem !== undefined && (
          <p className="st is-error result-line" id="connect-result" role="alert">
            <Icon name="alert" />
            <span>{problem}</span>
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button className="btn btn-primary" type="submit" id="connect-go" disabled={busy}>
            {auth === "subscription" ? (
              <Trans>Continue in the browser</Trans>
            ) : (
              <Trans>Test and connect</Trans>
            )}
          </button>
        </div>
      </form>
    </SetDialog>
  );
}
