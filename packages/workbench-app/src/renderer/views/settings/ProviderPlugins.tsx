import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { desktop } from "../../bridge/native";
import { Icon } from "../../ui/Icon";
import { Say, SetDialog } from "./page";
import { useWork } from "./useWork";

type Plugin = Methods["plugins.list"]["result"]["plugins"][number];
type Found = Methods["plugins.search"]["result"]["results"];

/** A search of the npm registry, sent only when it is asked for. */
function FindPlugins({ onClose, onChanged }: { onClose(): void; onChanged(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Found>();
  const { busy, problem, run } = useWork();
  const search = async () =>
    setResults((await bridge.request("plugins.search", { query: query.trim() })).results);
  return (
    <SetDialog id="dlg-plugins" title={<Trans>Find plugins</Trans>} onClose={onClose}>
      <form
        className="adv-foot result-line"
        onSubmit={(event) => {
          event.preventDefault();
          void run(search);
        }}
      >
        <div className="field grow">
          <Icon name="search" />
          <input
            className="input"
            type="search"
            aria-label={t`Search plugins by service or company`}
            placeholder={t`Service or company`}
            autoComplete="off"
            data-autofocus=""
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <button className="btn btn-sm" type="submit" disabled={busy}>
          <Trans>Search</Trans>
        </button>
      </form>
      {results !== undefined && (
        <div className="result-line">
          {results.length === 0 ? (
            <p className="meta" role="status">
              <Trans>No plugins</Trans>
            </p>
          ) : (
            <ul className="rows card" aria-label={t`Plugins found`}>
              {results.map(({ name, description, version, installed }) => (
                <li key={name}>
                  <div className="grow">
                    <p className="row-title">{name}</p>
                    <p className="meta">{[description, version].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className="acts">
                    {installed ? (
                      <span className="meta">
                        <Trans>Installed</Trans>
                      </span>
                    ) : (
                      <button
                        className="btn btn-sm"
                        type="button"
                        aria-label={t`Install ${name}`}
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await bridge.request("plugins.install", { name });
                            onChanged();
                            await search();
                          })
                        }
                      >
                        <Trans>Install</Trans>
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <Say bad>{problem}</Say>
      <p className="meta result-line">
        <Trans>
          The search asks the npm registry. Installing never runs a plugin’s install scripts.
        </Trans>
      </p>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onClose}>
          <Trans>Done</Trans>
        </button>
      </div>
    </SetDialog>
  );
}

export function ProviderPlugins({
  plugins,
  onChanged,
}: {
  plugins: readonly Plugin[];
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [finding, setFinding] = useState(false);
  const { busy, problem, run } = useWork();
  return (
    <>
      <p className="meta">
        <Trans>
          A plugin adds providers that are not in the list. It is a program: it runs on this
          computer and sees the keys you give it. Add only those you trust.
        </Trans>
      </p>
      {plugins.length === 0 ? (
        <p className="meta set-empty" role="status">
          <Trans>No plugins</Trans>
        </p>
      ) : (
        <ul className="rows card" aria-label={t`Provider plugins`}>
          {plugins.map(({ id, name, error, providers }) => (
            <li key={id}>
              <div className="grow">
                <p className="row-title">{name}</p>
                <p className="meta">
                  {error === undefined ? (
                    <Trans>Adds {providers.join(", ")}</Trans>
                  ) : (
                    <span className="warn-line">
                      <Icon name="alert" />
                      <Trans>It could not be loaded, so its providers are missing.</Trans>
                    </span>
                  )}
                </p>
              </div>
              <div className="acts">
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  aria-label={t`Remove ${name}`}
                  disabled={busy}
                  onClick={() =>
                    void run(() => bridge.request("plugins.remove", { id })).then(onChanged)
                  }
                >
                  <Trans>Remove</Trans>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Say bad>{problem}</Say>
      <div className="adv-foot">
        <button className="btn btn-sm" type="button" onClick={() => setFinding(true)}>
          <Icon name="search" />
          <Trans>Find plugins…</Trans>
        </button>
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const path = await desktop(bridge).request("dialog.chooseFolder", {});
              if (typeof path === "string") await bridge.request("plugins.add", { path });
            }).then(onChanged)
          }
        >
          <Icon name="folder" />
          <Trans>Add from a folder…</Trans>
        </button>
      </div>
      {finding && <FindPlugins onClose={() => setFinding(false)} onChanged={onChanged} />}
    </>
  );
}
