// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import { useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import type { ViewStatus } from "../../ui/StatusBar";
import { Unavailable, unavailable, unavailableBecause } from "../../ui/Unavailable";
import { EnvironmentForm } from "./EnvironmentForm";
import { type Found, FoundPackages } from "./FoundPackages";
import { size } from "./format";

const SHOWN = 10;
/** The pause after the last key before conda-forge is asked. */
const DEBOUNCE_MS = 350;
/** What the server accepts as a search; anything else is only filtered locally. */
const SEARCHABLE = /^[A-Za-z0-9*][A-Za-z0-9._*-]{0,59}$/;

const day = (iso: string | undefined): string | undefined =>
  iso === undefined
    ? undefined
    : new Date(iso).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });

/**
 * The environments notebooks run in (environments.html): the list in the side panel, and for the chosen one its
 * header and its packages as pixi lists them. What no method serves yet (updates, the lockfile text, the runs
 * that used it, the agent's proposals) is drawn present and unavailable, with its reason in words.
 */
export function EnvironmentsShell({ onStatus }: { onStatus(status: ViewStatus): void }) {
  const bridge = useBridge();
  const status = useRequest("environments.status", {});
  // A new environment being drafted (environments-new.html): its form takes the main area, its name the list's first row.
  const [draft, setDraft] = useState<string>();
  const [refusal, setRefusal] = useState<string>();
  useEvent("environments.changed", () => status.reload());
  const environments = status.data?.environments ?? [];
  const [picked, setPicked] = useState<string>();
  const chosen =
    environments.find((env) => env.name === picked) ??
    environments.find((env) => env.isDefault) ??
    environments[0];
  const packages = useRequest(
    "environments.packages",
    chosen === undefined ? null : { name: chosen.name },
  );
  const [query, setQuery] = useState("");
  const [channel, setChannel] = useState<"all" | "conda-forge" | "pypi">("all");
  const [all, setAll] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  // What conda-forge has for the query (environments-add.html), asked after a pause and for the chosen environment.
  const [found, setFound] = useState<Found>();
  const [searched, setSearched] = useState(0);
  const chosenName = chosen?.name;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `searched` asks again after a package was added
  useEffect(() => {
    const text = query.trim();
    if (chosenName === undefined || !SEARCHABLE.test(text)) {
      setFound(undefined);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      bridge.request("environments.search", { name: chosenName, query: text }).then(
        (answer) => {
          if (!current) return;
          setRefusal(undefined);
          setFound(answer);
        },
        (error: unknown) => {
          if (!current) return;
          setFound(undefined);
          setRefusal(messageOf(error));
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [bridge, query, chosenName, searched]);

  useEffect(
    () =>
      onStatus({
        items: [
          {
            icon: "box",
            text: status.data?.creating === undefined ? "env install idle" : "env installing",
            title:
              status.data?.creating === undefined
                ? "No environment is being installed"
                : `Installing ${status.data.creating.name}`,
          },
        ],
        end: [],
        ...(chosen === undefined
          ? {}
          : {
              environment: {
                icon: "lock" as const,
                text:
                  chosen.lockDigest === undefined
                    ? chosen.name
                    : `${chosen.name} ${chosen.lockDigest}`,
                title:
                  chosen.lockDigest === undefined
                    ? `Environment ${chosen.name}`
                    : `Environment ${chosen.name}, lockfile digest ${chosen.lockDigest}`,
              },
            }),
        sandbox: {
          text: "Environment only",
          title: "Environment only: commands run in their conda environment with no OS sandbox",
        },
      }),
    [onStatus, status.data, chosen],
  );

  const rows = useMemo(() => {
    const list = packages.data?.packages ?? [];
    const needle = query.trim().toLowerCase();
    return list.filter(
      (row) =>
        (channel === "all" || (row.channel ?? "conda-forge") === channel) &&
        (needle === "" || row.name.toLowerCase().includes(needle)),
    );
  }, [packages.data, query, channel]);
  const total = packages.data?.packages.length ?? 0;
  const shown = all ? rows : rows.slice(0, SHOWN);
  const fromPypi = packages.data?.packages.filter((row) => row.channel === "pypi").length ?? 0;

  const total_size = environments.reduce((sum, env) => sum + (env.sizeBytes ?? 0), 0);
  return (
    <>
      <aside className="sidepanel" aria-label="Environments side panel">
        <div className="panel-head">
          <h2 className="panel-title">Environments</h2>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="New environment"
            title="New environment"
            onClick={() => setDraft(draft ?? "")}
          >
            <Icon name="plus" />
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="Refresh environments"
            title="Refresh environments"
            onClick={() => status.reload()}
          >
            <Icon name="refresh" />
          </button>
        </div>
        <div className="panel-body">
          <ul className="env-list" role="listbox" aria-label="Environments">
            {draft !== undefined && (
              <li className="env-row" role="option" aria-selected="true" tabIndex={0}>
                <span className="env-main">
                  <span className="env-name">{draft === "" ? "New environment" : draft}</span>
                  <span className="env-desc">New, not created</span>
                </span>
                <span className="env-state">
                  <span className="st st-sm is-off">Not created</span>
                </span>
              </li>
            )}
            {environments.map((env) => (
              <li
                key={env.name}
                className="env-row"
                role="option"
                aria-selected={draft === undefined && env.name === chosen?.name}
                tabIndex={0}
                onClick={() => {
                  setDraft(undefined);
                  setPicked(env.name);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setPicked(env.name);
                  }
                }}
              >
                <span className="env-main">
                  <span className="env-name">{env.name}</span>
                  <span className="env-desc">
                    {env.pythonVersion === undefined ? "Python" : `Python ${env.pythonVersion}`}
                    {env.isDefault ? " · default" : ""}
                  </span>
                </span>
                <span className="env-state">
                  <span className={`st st-sm ${env.ready ? "is-on" : "is-off"}`}>
                    {env.ready ? "Ready" : "Not created"}
                  </span>
                  {env.sizeBytes !== undefined && (
                    <span className="env-size tnum">{size(env.sizeBytes)}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {environments.length === 0 && (
            <p className="meta env-foot">
              {status.data?.pixi.found === false
                ? (status.data.pixi.reason ?? "pixi was not found")
                : "No environment yet. A notebook offers to create one when it needs it."}
            </p>
          )}
          <p className="env-foot meta">
            {size(total_size)} in the app data folder. Made with pixi, which keeps each
            environment’s <code>pixi.toml</code> and <code>pixi.lock</code> there.
          </p>
        </div>
      </aside>
      <main
        className="main"
        aria-label={
          draft !== undefined
            ? "New environment"
            : chosen === undefined
              ? "Environments"
              : `Environment ${chosen.name}`
        }
      >
        {draft !== undefined ? (
          <>
            <div className="tabbar" role="tablist" aria-label="Open views">
              <button className="tab" role="tab" aria-selected="true" type="button">
                <Icon name="box" />
                New environment{" "}
                <span className="tab-close" aria-hidden="true">
                  <Icon name="x" size="sm" />
                </span>
              </button>
            </div>
            <div className="env-scroll">
              <EnvironmentForm
                title="Create a new environment?"
                note="Choose the packages you need. Nothing is downloaded until you confirm. Your notebooks keep running in the default environment until you choose another."
                footnote="Installs with pixi into the app data folder. No administrator rights needed. The sizes are known only after pixi solves the environment."
                initialName={`${environments.find((env) => env.isDefault)?.name ?? "default"}-2`}
                initialMakeDefault={false}
                cancelLabel="Cancel"
                onCancel={() => setDraft(undefined)}
                onCreated={(name) => {
                  setDraft(undefined);
                  setPicked(name);
                }}
                onName={setDraft}
              />
            </div>
          </>
        ) : chosen === undefined ? (
          <div className="env-scroll">
            <p className="empty">
              {status.data === undefined
                ? "Loading…"
                : "There is no environment to show. Open a notebook: it offers to create one."}
            </p>
          </div>
        ) : (
          <>
            <div className="tabbar" role="tablist" aria-label="Open views">
              <button className="tab" role="tab" aria-selected="true" type="button">
                <Icon name="box" />
                {chosen.name}{" "}
                <span className="tab-close" aria-hidden="true">
                  <Icon name="x" size="sm" />
                </span>
              </button>
            </div>
            <div className="env-scroll">
              <header className="env-head">
                <span className="env-tile">
                  <Icon name="box" size="lg" />
                </span>
                <div className="grow">
                  <div className="env-title-row">
                    <h1>{chosen.name}</h1>
                    {chosen.lockDigest !== undefined && (
                      <span
                        className="run-badge"
                        title="Lockfile digest: first 8 characters of the sha256 of pixi.lock"
                      >
                        <Icon name="lock" />
                        <span className="env">locked</span>
                        <span className="digest">{chosen.lockDigest}</span>
                      </span>
                    )}
                    {chosen.isDefault && (
                      <span
                        className="chip"
                        title="Notebooks of this project run in this environment"
                      >
                        Default
                      </span>
                    )}
                  </div>
                  {refusal !== undefined && (
                    <p className="meta" role="alert">
                      {refusal}
                    </p>
                  )}
                  <p className="meta env-meta">
                    <span>
                      {chosen.pythonVersion === undefined
                        ? "Python"
                        : `Python ${chosen.pythonVersion}`}
                    </span>
                    {day(chosen.createdAt) !== undefined && (
                      <>
                        <span className="sep" aria-hidden="true">
                          ·
                        </span>
                        <span>Created {day(chosen.createdAt)}</span>
                      </>
                    )}
                    <span className="sep" aria-hidden="true">
                      ·
                    </span>
                    <span
                      title={unavailableBecause(
                        "when an environment was last updated is not recorded",
                      )}
                    >
                      Updated: not recorded
                    </span>
                    <span className="sep" aria-hidden="true">
                      ·
                    </span>
                    <span
                      title={unavailableBecause(
                        "the runs that used an environment are not recorded",
                      )}
                    >
                      Runs: not recorded
                    </span>
                  </p>
                </div>
                <button
                  className="btn btn-sm"
                  type="button"
                  disabled={chosen.isDefault || !chosen.ready}
                  aria-disabled={chosen.isDefault || !chosen.ready}
                  title={
                    chosen.isDefault
                      ? `${chosen.name} is already the default environment of this project`
                      : chosen.ready
                        ? "Notebooks of this project will run in this environment"
                        : `${chosen.name} is not created yet`
                  }
                  onClick={() => {
                    setRefusal(undefined);
                    bridge.request("environments.setDefault", { name: chosen.name }).then(
                      () => status.reload(),
                      (error: unknown) => setRefusal(messageOf(error)),
                    );
                  }}
                >
                  Make default
                </button>
                <button
                  className="btn btn-sm"
                  type="button"
                  {...unavailable("Checking for updates has no server method")}
                >
                  Check for updates
                </button>
                <button
                  className="btn btn-ghost btn-icon btn-sm"
                  type="button"
                  aria-label="More actions"
                  {...unavailable("More actions have no server method")}
                >
                  <Icon name="more" />
                </button>
              </header>
              <div className="subtabs" role="tablist" aria-label="Environment details">
                <button className="tab" role="tab" aria-selected="true" type="button">
                  Packages<span className="tab-count">{total}</span>
                </button>
                <button
                  className="tab"
                  role="tab"
                  aria-selected="false"
                  type="button"
                  {...unavailable("The lockfile has no server method")}
                >
                  Lockfile
                </button>
                <button
                  className="tab"
                  role="tab"
                  aria-selected="false"
                  type="button"
                  id="runs"
                  {...unavailable("Runs are not recorded per environment")}
                >
                  Runs
                </button>
              </div>
              <div className="env-body">
                <section className="pkgs" aria-label="Packages">
                  <div className="pkg-tools">
                    <div className="field pkg-search">
                      <Icon name="search" />
                      <label className="sr-only" htmlFor="pkg-q">
                        Search packages
                      </label>
                      <input
                        className="input"
                        id="pkg-q"
                        type="search"
                        placeholder={`Search ${total} packages`}
                        ref={search}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                      />
                    </div>
                    <div className="seg" role="group" aria-label="Channel">
                      {(["all", "conda-forge", "pypi"] as const).map((name) => (
                        <button
                          key={name}
                          type="button"
                          aria-pressed={channel === name}
                          onClick={() => setChannel(name)}
                        >
                          {name === "all" ? "All" : name}
                        </button>
                      ))}
                    </div>
                    <span className="meta grow pkg-count" id="pkg-count">
                      Showing {shown.length} of {total}
                    </span>
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      onClick={() => search.current?.focus()}
                    >
                      <Icon name="plus" />
                      Add package…
                    </button>
                  </div>
                  <div className="tbl is-scroll">
                    <table className="table pkg-table" aria-label="Installed packages">
                      <colgroup>
                        <col />
                        <col />
                        <col />
                        <col />
                      </colgroup>
                      <thead>
                        <tr>
                          <th scope="col" aria-sort="ascending">
                            Name
                          </th>
                          <th scope="col">Version</th>
                          <th scope="col">Channel</th>
                          <th scope="col" className="r">
                            Size
                          </th>
                        </tr>
                      </thead>
                      <tbody id="pkg-body">
                        {rows.length === 0 && query.trim() !== "" && (
                          <tr>
                            <td colSpan={4} className="meta">
                              No installed package matches “{query.trim()}”.
                            </td>
                          </tr>
                        )}
                        {shown.map((row) => (
                          <tr key={row.name}>
                            <td className="cell-title">{row.name}</td>
                            <td className="mono">{row.version}</td>
                            <td>{row.channel ?? "conda-forge"}</td>
                            <td className="r">{size(row.sizeBytes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="pkg-foot">
                    {total > SHOWN && (
                      <button
                        className="btn btn-ghost btn-sm"
                        type="button"
                        onClick={() => setAll(!all)}
                      >
                        {all ? "Show fewer" : `Show all ${total} packages`}
                        <Icon name="chevron-down" />
                      </button>
                    )}
                    <span className="meta">
                      {total - fromPypi} from conda-forge, {fromPypi} from pypi
                    </span>
                  </div>
                  {found !== undefined && chosen !== undefined && (
                    <FoundPackages
                      environment={chosen.name}
                      found={found}
                      onAdded={() => {
                        status.reload();
                        packages.reload();
                        setSearched((n) => n + 1);
                      }}
                    />
                  )}
                </section>
                <aside className="env-aside" aria-label="Needs your attention">
                  <h2 className="section-label aside-label">
                    Needs your attention <span className="count">0</span>
                  </h2>
                  <Unavailable title="Proposals">
                    The agent cannot propose packages yet, and an environment asked for by a
                    notebook is created from that notebook.
                  </Unavailable>
                </aside>
              </div>
            </div>
          </>
        )}
      </main>
    </>
  );
}
