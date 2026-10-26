import type { Methods } from "@gentle-science/workbench-server/protocol";
import { useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";

type Plugin = Methods["plugins.list"]["result"]["plugins"][number];
type Found = Methods["plugins.search"]["result"]["results"];

export function ProviderPlugins({ onChanged }: { onChanged(): void }) {
  const bridge = useBridge();
  const list = useRequest("plugins.list", {});
  const detected = useRequest("plugins.detect", {});
  const [path, setPath] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Found>();
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [searchNotice, setSearchNotice] = useState<string>();
  const search = async (text: string, quiet = false) => {
    setSearching(true);
    if (!quiet) setSearchNotice(undefined);
    try {
      setResults((await bridge.request("plugins.search", { query: text })).results);
    } catch (e) {
      if (!quiet) setSearchNotice(messageOf(e));
    } finally {
      setSearching(false);
    }
  };
  const run = async (
    method: "plugins.install" | "plugins.add" | "plugins.remove",
    params: { name: string } | { path: string } | { id: string },
  ) => {
    setBusy(true);
    setNotice(undefined);
    try {
      await bridge.request(method, params as never);
      if (method === "plugins.add") setPath("");
      list.reload();
      detected.reload();
      if (results) void search(query, true);
      onChanged();
    } catch (e) {
      setNotice(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const plugins: readonly Plugin[] = list.data?.plugins ?? [];
  const offered = detected.data?.detected ?? [];
  return (
    <section className="set-section" aria-labelledby="plugins-title">
      <div className="sec-head">
        <div className="grow">
          <h2 className="sec-title" id="plugins-title">
            Provider plugins
          </h2>
          <p className="meta">
            A plugin is a model-library package that adds providers to the list above. They are
            listed for every project on this machine.
          </p>
        </div>
      </div>
      <div className="card step">
        <div className="never">
          <Icon name="alert" />
          <p>
            <strong>
              A plugin is code. Adding one runs it on this machine, and it sees the keys you give
              its providers. Add only plugins you trust.
            </strong>
          </p>
        </div>
        <div className="plug">
          <h3 className="plug-title" id="added-title">
            Added plugins
          </h3>
          {plugins.length ? (
            <ul className="rows" aria-labelledby="added-title">
              {plugins.map((p) => (
                <li key={p.id}>
                  <span className="tile" aria-hidden="true">
                    <Icon name="box" />
                  </span>
                  <div className="grow">
                    <p className="row-title">{p.name}</p>
                    <p className="meta">
                      {p.error
                        ? "The plugin could not be loaded."
                        : `Adds ${p.providers.join(", ")}`}
                    </p>
                  </div>
                  <span className={`st ${p.error ? "is-error" : "is-on"}`}>
                    <Icon name={p.error ? "alert" : "check-circle"} />
                    {p.error ? "Error" : "Loaded"}
                  </span>
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    aria-label={`Remove plugin ${p.name}`}
                    disabled={busy}
                    onClick={() => void run("plugins.remove", { id: p.id })}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="meta">No plugins added.</p>
          )}
        </div>
        <div className="plug">
          <h3 className="plug-title" id="detected-title">
            Found on this machine
          </h3>
          {offered.length ? (
            <ul className="rows" aria-labelledby="detected-title">
              {offered.map((d) => (
                <li key={d.id}>
                  <span className="tile" aria-hidden="true">
                    <Icon name="box" />
                  </span>
                  <div className="grow">
                    <p className="row-title">{d.name}</p>
                    <p className="meta">
                      {d.id === "claude-code"
                        ? "Claude Code is installed on this machine. This plugin lets the agent use Claude models through it. Check that Anthropic's terms allow this for your use."
                        : `${d.name} is installed on this machine.`}
                    </p>
                  </div>
                  <button
                    className="btn btn-sm"
                    type="button"
                    aria-label={`Install the ${d.name} plugin`}
                    disabled={busy}
                    onClick={() => void run("plugins.install", { name: d.package })}
                  >
                    <Icon name="plus" />
                    Install
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="meta">Nothing found on this machine.</p>
          )}
        </div>
        <div className="plug">
          <h3 className="plug-title" id="find-title">
            Find plugins
          </h3>
          <p className="meta" id="plugin-query-note">
            Searching sends one request to the npm registry for Pi packages, only when you press
            Search. Installing downloads the package into this app's own folder and never runs its
            install scripts.
          </p>
          <div className="plug-form">
            <div className="grow">
              <label className="sr-only" htmlFor="plugin-query">
                Search the plugin registry
              </label>
              <input
                className="input"
                id="plugin-query"
                type="search"
                autoComplete="off"
                placeholder="Search by service or company, for example NaN or OpenRouter"
                aria-describedby="plugin-query-note"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button
              className="btn"
              type="button"
              disabled={searching}
              onClick={() => void search(query.trim())}
            >
              <Icon name="search" />
              Search
            </button>
          </div>
          {searchNotice && (
            <p className="notice is-error" role="alert">
              {searchNotice}
            </p>
          )}
          {results &&
            (results.length ? (
              <ul className="rows" aria-label="Search results">
                {results.map((r) => (
                  <li key={r.name}>
                    <span className="tile" aria-hidden="true">
                      <Icon name="box" />
                    </span>
                    <div className="grow">
                      <p className="row-title">{r.name}</p>
                      <p className="meta">
                        {r.version} · {r.description}
                      </p>
                    </div>
                    {r.installed ? (
                      <span className="st is-on">
                        <Icon name="check-circle" />
                        Installed
                      </span>
                    ) : (
                      <button
                        className="btn btn-sm"
                        type="button"
                        aria-label={`Install ${r.name}`}
                        disabled={busy}
                        onClick={() => void run("plugins.install", { name: r.name })}
                      >
                        <Icon name="plus" />
                        Install
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="meta">No plugins found.</p>
            ))}
        </div>
        <div className="plug">
          <h3 className="plug-title" id="folder-title">
            Add from a folder
          </h3>
          <p className="meta" id="plugin-note">
            A plugin you have on this machine, given by its full path. Adding it loads it once to
            read the providers it offers; it is rejected if it fails or offers none.
          </p>
          <div className="plug-form">
            <div className="grow">
              <label className="sr-only" htmlFor="plugin-path">
                Plugin path
              </label>
              <input
                className="input mono-input"
                id="plugin-path"
                type="text"
                autoComplete="off"
                placeholder="/full/path/to/plugin"
                aria-describedby="plugin-note"
                value={path}
                onChange={(e) => setPath(e.target.value)}
              />
            </div>
            <button
              className="btn"
              type="button"
              disabled={busy}
              onClick={() => void run("plugins.add", { path: path.trim() })}
            >
              <Icon name="plus" />
              Add plugin
            </button>
          </div>
          {notice && (
            <p className="notice is-error" role="alert">
              {notice}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
