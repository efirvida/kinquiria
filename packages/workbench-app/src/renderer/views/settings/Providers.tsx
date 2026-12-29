import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { ProviderDialog, providerName } from "./ProviderDialog";
import { FindProviders } from "./ProviderPlugins";
import { Block, More, Say } from "./page";
import type { Provider } from "./shared";
import { useWork } from "./useWork";

type Plugin = Methods["plugins.list"]["result"]["plugins"][number];
type Detected = Methods["plugins.detect"]["result"]["detected"][number];

function ProviderRow({
  provider,
  plugin,
  onEdit,
  onChanged,
}: {
  provider: Provider;
  /** The plugin that brings it. */
  plugin: Plugin | undefined;
  onEdit(): void;
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean }>();
  const name = providerName(provider, t`on this computer`);
  const { modelCount, credential, authMethod, reason, baseUrl } = provider;
  const act = async (
    method: "providers.test" | "providers.refreshModels" | "providers.disconnect",
  ) => {
    setBusy(true);
    setSaid(undefined);
    try {
      const answer = await bridge.request(method, { id: provider.id });
      const count = answer.provider.modelCount;
      const good =
        method === "providers.refreshModels"
          ? plural(count, {
              one: "Refreshed now: # model.",
              other: "Refreshed now: # models.",
            })
          : t`Tested now: it works.`;
      setSaid(
        answer.status === "ok"
          ? { text: good, bad: false }
          : { text: answer.reason ?? t`The provider did not answer.`, bad: true },
      );
    } catch (error) {
      setSaid({ text: messageOf(error), bad: true });
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  const how =
    authMethod === "subscription"
      ? t`Signed in with your account`
      : credential.source === "environment"
        ? t`Key in ${credential.environment}`
        : credential.set
          ? t`Key saved`
          : baseUrl;
  const failed = provider.status === "Error";
  const pluginName = plugin?.name;
  const from = pluginName && t`Added by the plugin ${pluginName}`;
  const models = plural(modelCount, { one: "# model", other: "# models" });
  return (
    <li>
      <div className="grow">
        <p className="row-title">{name}</p>
        <p className="meta">
          {failed ? (
            <span className="warn-line">
              <Icon name="alert" />
              <span>
                {authMethod === "local" && baseUrl ? (
                  <Trans>It does not answer at {baseUrl.replace(/^https?:\/\/|\/$/g, "")}.</Trans>
                ) : (
                  (reason ?? <Trans>It does not answer.</Trans>)
                )}{" "}
                {modelCount > 0 &&
                  plural(modelCount, {
                    one: "Its model cannot be used now.",
                    other: "Its # models cannot be used now.",
                  })}
              </span>
            </span>
          ) : provider.status === "Checking" ? (
            <Trans>Asking the provider…</Trans>
          ) : (
            [from, how, models].filter(Boolean).join(" · ")
          )}
        </p>
        {!(failed && said?.bad) && <Say bad={said?.bad ?? false}>{said?.text}</Say>}
      </div>
      <div className="acts">
        {failed && (
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy}
            onClick={() => void act("providers.refreshModels")}
          >
            <Trans>Try again</Trans>
          </button>
        )}
        <More
          name={name}
          rows={() => [
            { label: t`Test the connection`, icon: "plug", run: () => void act("providers.test") },
            {
              label: t`Refresh the list of models`,
              icon: "refresh",
              run: () => void act("providers.refreshModels"),
            },
            { label: t`Edit…`, icon: "pencil", run: onEdit },
            "-",
            { label: t`Disconnect`, icon: "link-off", run: () => void act("providers.disconnect") },
            ...(plugin === undefined
              ? []
              : [
                  {
                    label: t`Remove the plugin`,
                    icon: "trash" as const,
                    run: () =>
                      void bridge
                        .request("plugins.remove", { id: plugin.id })
                        .catch((error: unknown) => setSaid({ text: messageOf(error), bad: true }))
                        .finally(onChanged),
                  },
                ]),
          ]}
        />
      </div>
    </li>
  );
}

/** A plugin with nothing connected: it did not load, or its provider has no key yet. */
function PluginRow({
  plugin,
  onConnect,
  onChanged,
}: {
  plugin: Plugin;
  onConnect(): void;
  onChanged(): void;
}) {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const { busy, problem, run } = useWork();
  const [tried, setTried] = useState(false);
  const { id, name, error, providers } = plugin;
  const adds = new Intl.ListFormat(i18n.locale).format(providers);
  const count = providers.length;
  const act = (method: "plugins.retry" | "plugins.remove") =>
    void run(() =>
      method === "plugins.retry" ? bridge.request(method, {}) : bridge.request(method, { id }),
    ).then(() => {
      setTried(method === "plugins.retry");
      onChanged();
    });
  return (
    <li>
      <div className="grow">
        <p className="row-title">{name}</p>
        <p className="meta">
          {error === undefined ? (
            plural(count, {
              one: `This plugin adds ${adds}, which is not connected yet.`,
              other: `This plugin adds ${adds}, which are not connected yet.`,
            })
          ) : (
            <span className="warn-line">
              <Icon name="alert" />
              <span>
                <Trans>This plugin could not be loaded, so its providers are missing.</Trans>{" "}
                {error}
              </span>
            </span>
          )}
        </p>
        {tried && error !== undefined && problem === undefined && (
          <Say>
            <Trans>Tried now: it is still the same.</Trans>
          </Say>
        )}
        <Say bad>{problem}</Say>
      </div>
      <div className="acts">
        {error === undefined ? (
          <button
            className="btn btn-sm"
            type="button"
            aria-label={t`Connect ${adds}…`}
            onClick={onConnect}
          >
            <Trans>Connect…</Trans>
          </button>
        ) : (
          <button
            className="btn btn-sm"
            type="button"
            aria-label={t`Try again: ${name}`}
            disabled={busy}
            onClick={() => act("plugins.retry")}
          >
            <Trans>Try again</Trans>
          </button>
        )}
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          aria-label={t`Remove ${name}`}
          disabled={busy}
          onClick={() => act("plugins.remove")}
        >
          <Trans>Remove</Trans>
        </button>
      </div>
    </li>
  );
}

/** A program on this computer that can lend its account: Claude Code. */
function FoundRow({
  found,
  onChanged,
}: {
  found: Methods["plugins.detect"]["result"]["detected"][number];
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { busy, problem, run } = useWork();
  return (
    <li>
      <div className="grow">
        <p className="row-title">
          {found.name}{" "}
          <span className="tag">
            <Trans>Found on this computer</Trans>
          </span>
        </p>
        <p className="meta">
          <Trans>
            Uses the account you are signed in with there. Check that its terms allow your use.
          </Trans>
        </p>
        <Say bad>{problem}</Say>
      </div>
      <div className="acts">
        <button
          className="btn btn-sm"
          type="button"
          aria-label={t`Connect ${found.name}`}
          disabled={busy}
          onClick={() =>
            void run(() => bridge.request("plugins.install", { name: found.package })).then(
              onChanged,
            )
          }
        >
          <Trans>Connect</Trans>
        </button>
      </div>
    </li>
  );
}

/** What is open over the page: the search of plugins, or a connection that is made or changed. */
export type Asked = "find" | { readonly edited?: Provider; readonly first?: Provider };

/** Everything that gives models, in one list: what is connected, what this computer has, and what plugins add. */
export function Providers({
  providers,
  detected,
  plugins,
  asked,
  onAsk,
  onChanged,
}: {
  providers: readonly Provider[];
  detected: readonly Detected[];
  plugins: readonly Plugin[];
  asked: Asked | undefined;
  onAsk(asked: Asked | undefined): void;
  onChanged(): void;
}) {
  const { t } = useLingui();
  const shown = providers.filter(({ status }) => status !== "Not connected");
  const connected = providers.some(({ status }) => status === "Connected");
  const pluginOf = ({ name }: Provider) => plugins.find((one) => one.providers.includes(name));
  const waiting = plugins.filter((plugin) => !shown.some((one) => pluginOf(one) === plugin));
  const close = () => onAsk(undefined);
  const find = (
    <button className="btn btn-sm btn-ghost" type="button" onClick={() => onAsk("find")}>
      <Icon name="search" />
      <Trans>Find more providers…</Trans>
    </button>
  );
  return (
    <>
      <div className="callout" role="status" hidden={providers.length === 0 || connected}>
        <Icon name="plug" />
        <div className="grow">
          <p>
            <strong>
              <Trans>Connect a provider to use the agent.</Trans>
            </strong>
          </p>
          <p className="meta">
            <Trans>
              Everything else works without one: library, files, notes, notebooks and claims.
            </Trans>
          </p>
        </div>
        {!connected && find}
        <button className="btn btn-sm btn-primary" type="button" onClick={() => onAsk({})}>
          <Trans>Connect a provider…</Trans>
        </button>
      </div>
      {shown.length + detected.length + waiting.length > 0 && (
        <Block
          id="providers"
          title={t`Model providers`}
          shared
          action={
            connected && (
              <>
                {find}
                <button className="btn btn-sm" type="button" onClick={() => onAsk({})}>
                  <Icon name="plus" />
                  <Trans>Connect a provider…</Trans>
                </button>
              </>
            )
          }
        >
          <ul className="rows card" aria-label={t`Model providers`}>
            {shown.map((provider) => (
              <ProviderRow
                key={provider.id}
                provider={provider}
                plugin={pluginOf(provider)}
                onEdit={() => onAsk({ edited: provider })}
                onChanged={onChanged}
              />
            ))}
            {detected.map((one) => (
              <FoundRow key={one.id} found={one} onChanged={onChanged} />
            ))}
            {waiting.map((plugin) => (
              <PluginRow
                key={plugin.id}
                plugin={plugin}
                onConnect={() => {
                  const first = providers.find((one) => pluginOf(one) === plugin);
                  onAsk(first === undefined ? {} : { first });
                }}
                onChanged={onChanged}
              />
            ))}
          </ul>
        </Block>
      )}
      {asked === "find" && <FindProviders onClose={close} onChanged={onChanged} />}
      {typeof asked === "object" && providers.length > 0 && (
        <ProviderDialog providers={providers} {...asked} onClose={close} onChanged={onChanged} />
      )}
    </>
  );
}
