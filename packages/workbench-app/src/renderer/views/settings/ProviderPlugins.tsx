import type { Methods } from "@gentle-science/workbench-server/protocol";
import { useState } from "react";
import { useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";

type Plugin = Methods["plugins.list"]["result"]["plugins"][number];

export function ProviderPlugins({ onChanged }: { onChanged(): void }) {
  const bridge = useBridge();
  const list = useRequest("plugins.list", {});
  const found = useRequest("plugins.detect", {});
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const run = async (method: "plugins.add" | "plugins.remove", target: string) => {
    setBusy(true);
    setNotice(undefined);
    try {
      await bridge.request(method, { path: target });
      if (method === "plugins.add") setPath("");
      list.reload();
      onChanged();
    } catch {
      setNotice(
        method === "plugins.add"
          ? "This plugin could not be added. Give its full local path; it must load and offer at least one provider."
          : "The plugin could not be removed; try again.",
      );
    } finally {
      setBusy(false);
    }
  };
  const ready = (found.data?.detected ?? []).filter((d) => d.state === "ready" && d.path);
  const plugins: readonly Plugin[] = list.data?.plugins ?? [];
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
        {plugins.length ? (
          <ul className="rows" aria-label="Provider plugins">
            {plugins.map((p) => (
              <li key={p.path}>
                <span className="tile" aria-hidden="true">
                  <Icon name="box" />
                </span>
                <div className="grow">
                  <p className="row-title mono">{p.path}</p>
                  <p className="meta">
                    {p.error ? "The plugin could not be loaded." : `Adds ${p.providers.join(", ")}`}
                  </p>
                </div>
                <span className={`st ${p.error ? "is-error" : "is-on"}`}>
                  <Icon name={p.error ? "alert" : "check-circle"} />
                  {p.error ? "Error" : "Loaded"}
                </span>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  aria-label={`Remove plugin ${p.path}`}
                  disabled={busy}
                  onClick={() => void run("plugins.remove", p.path)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="meta">No plugins added.</p>
        )}
        <p className="field-label" id="detected-title">
          Found on this machine
        </p>
        {ready.length ? (
          <ul className="rows" aria-labelledby="detected-title">
            {ready.map((d) => (
              <li key={d.id}>
                <span className="tile" aria-hidden="true">
                  <Icon name="box" />
                </span>
                <div className="grow">
                  <p className="row-title">{d.name}</p>
                  <p className="meta">
                    {d.id === "claude-code"
                      ? "Claude Code is installed. This plugin lets the agent use Claude models through it. Check that Anthropic's terms allow this for your use."
                      : `${d.name} is installed.`}
                  </p>
                </div>
                <button
                  className="btn btn-sm"
                  type="button"
                  aria-label={`Add the ${d.name} plugin`}
                  disabled={busy}
                  onClick={() => void run("plugins.add", d.path as string)}
                >
                  <Icon name="plus" />
                  Add
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="meta">Nothing found on this machine.</p>
        )}
        <div className="fields">
          <div>
            <label className="field-label" htmlFor="plugin-path">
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
        </div>
        <p className="meta" id="plugin-note">
          A local folder or file, given by its full path. Adding it loads it once to read the
          providers it offers; it is rejected if it fails or offers none.
        </p>
        <div className="card-actions first">
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => void run("plugins.add", path.trim())}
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
    </section>
  );
}
