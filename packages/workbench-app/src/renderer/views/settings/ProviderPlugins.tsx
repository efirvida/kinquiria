import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { desktop } from "../../bridge/native";
import { Icon } from "../../ui/Icon";
import { Say, SetDialog } from "./page";
import { useWork } from "./useWork";

type Found = Methods["plugins.search"]["result"];

/** One plugin of the search, which is downloaded only when the person says so. */
function FoundPlugin({
  plugin,
  onChanged,
}: {
  plugin: Found["results"][number];
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { name, description, version } = plugin;
  const [state, setState] = useState<"none" | "now" | "installed" | { problem: string }>(
    plugin.installed ? "installed" : "none",
  );
  const install = async () => {
    setState("now");
    try {
      await bridge.request("plugins.install", { name });
      setState("installed");
      onChanged();
    } catch (error) {
      setState({ problem: messageOf(error) });
    }
  };
  const failed = typeof state === "object";
  return (
    <li>
      <div className="grow">
        <p className="row-title">{name}</p>
        <p className="meta">{[description, version].filter(Boolean).join(" · ")}</p>
        {state === "now" && (
          <p className="st result-line" role="status">
            <Icon name="refresh" className="spin" />
            <span>
              <Trans>Downloading it…</Trans>
            </span>
          </p>
        )}
        {failed && (
          <p className="st is-error result-line" role="alert">
            <Icon name="alert" />
            <span>{state.problem}</span>
          </p>
        )}
      </div>
      <div className="acts">
        {state === "installed" ? (
          <span className="meta">
            <Trans>Installed</Trans>
          </span>
        ) : (
          <button
            className="btn btn-sm"
            type="button"
            aria-label={failed ? t`Try again: ${name}` : t`Install ${name}`}
            disabled={state === "now"}
            onClick={() => void install()}
          >
            {failed ? <Trans>Try again</Trans> : <Trans>Install</Trans>}
          </button>
        )}
      </div>
    </li>
  );
}

/** Plugins that add providers: a search of the npm registry, sent only when it is asked for, or a folder of the person. */
export function FindProviders({ onClose, onChanged }: { onClose(): void; onChanged(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found>();
  const { busy, problem, run } = useWork();
  return (
    <SetDialog id="dlg-plugins" title={<Trans>Find more providers</Trans>} onClose={onClose}>
      <p className="dlg-text">
        <Trans>
          A plugin adds services that are not in <em>Connect a provider</em>. It is a program made
          by others: it runs on this computer and sees the keys you give it. Add only those you
          trust.
        </Trans>
      </p>
      <form
        className="adv-foot result-line"
        onSubmit={(event) => {
          event.preventDefault();
          setFound(undefined);
          void run(async () =>
            setFound(await bridge.request("plugins.search", { query: query.trim() })),
          );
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
      {busy && (
        <p className="st result-line" role="status">
          <Icon name="refresh" className="spin" />
          <span>
            <Trans>Looking for those that add models…</Trans>
          </span>
        </p>
      )}
      {found !== undefined && (
        <>
          <div className="result-line">
            {found.results.length === 0 ? (
              <p className="meta" role="status">
                <Trans>No plugins</Trans>
              </p>
            ) : (
              <ul className="rows card" aria-label={t`Plugins found`}>
                {found.results.map((one) => (
                  <FoundPlugin key={one.name} plugin={one} onChanged={onChanged} />
                ))}
              </ul>
            )}
          </div>
          {found.left > 0 && (
            <p className="meta result-line">
              {plural(found.left, {
                one: "# more was found that does not add models, and is not shown.",
                other: "# more were found that do not add models, and are not shown.",
              })}
            </p>
          )}
        </>
      )}
      <Say bad>{problem}</Say>
      <p className="meta result-line">
        <Trans>
          The search asks the npm registry. Installing never runs a plugin’s install scripts.
        </Trans>
      </p>
      <div className="dialog-actions">
        <button
          className="btn btn-ghost"
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const path = await desktop(bridge).request("dialog.chooseFolder", {});
              if (typeof path !== "string") return;
              await bridge.request("plugins.add", { path });
              onChanged();
              onClose();
            })
          }
        >
          <Icon name="folder" />
          <Trans>Add from a folder…</Trans>
        </button>
        <span className="grow" />
        <button className="btn" type="button" onClick={onClose}>
          <Trans>Done</Trans>
        </button>
      </div>
    </SetDialog>
  );
}
