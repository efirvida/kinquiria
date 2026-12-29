// biome-ignore-all lint/a11y/noNoninteractiveTabindex: a text that scrolls must be reachable by keyboard
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { day } from "../../ui/when";
import { runtime, runtimeOf } from "../notebook/language";
import { AddPackage } from "./AddPackage";
import type { Environment } from "./types";
import { usePackageSearch } from "./usePackageSearch";

const SHOWN = 10;
type Tab = "packages" | "details";

/** One environment (environments.html): its packages, where more are looked for and added, and what it was made of. */
export function EnvironmentPage({
  env,
  wanted,
  onNew,
  onChanged,
}: {
  env: Environment;
  /** A package another view asked for: it is looked for as soon as the page opens. */
  wanted: string | undefined;
  onNew(): void;
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const packages = useRequest("environments.packages", { name: env.name });
  const manifest = useRequest("environments.manifest", { name: env.name });
  const [tab, setTab] = useState<Tab>("packages");
  const [query, setQuery] = useState(wanted ?? "");
  const [searches, setSearches] = useState(0);
  const [all, setAll] = useState(false);
  const [failure, setFailure] = useState<string>();
  const box = useRef<HTMLInputElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const search = usePackageSearch(query, env.name, searches);
  useEffect(() => {
    if (wanted !== undefined) box.current?.focus();
  }, [wanted]);

  const installed = packages.data?.packages ?? [];
  const needle = query.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (packages.data?.packages ?? []).filter(
        (row) => needle === "" || row.name.toLowerCase().includes(needle),
      ),
    [packages.data, needle],
  );
  const shown = all || needle !== "" ? rows : rows.slice(0, SHOWN);
  const count = installed.length;
  const fromPypi = installed.filter((row) => row.channel === "pypi").length;
  const fromForge = count - fromPypi;
  const found = search.found !== undefined && search.found.packages.length > 0 && needle !== "";
  const runs = runtimeOf(env);
  const facts = [
    runtime(runs.language, runs.version),
    ...(packages.data === undefined
      ? []
      : [plural(count, { one: "# package", other: "# packages" })]),
    ...(env.sizeBytes === undefined ? [] : [size(env.sizeBytes)]),
  ];
  const created = env.createdAt === undefined ? undefined : day(new Date(env.createdAt));
  const changed = env.changedAt === undefined ? undefined : day(new Date(env.changedAt));
  const names = [
    ["packages", t`Packages`],
    ["details", t`Details`],
  ] as const;
  const makeDefault = () => {
    setFailure(undefined);
    bridge
      .request("environments.setDefault", { name: env.name })
      .then(onChanged, (error: unknown) => setFailure(messageOf(error)));
  };
  const width = Math.max(0, ...installed.map((row) => row.name.length));
  const versions = Math.max(0, ...installed.map((row) => row.version.length));

  return (
    <div className="env-scroll">
      <header className="env-head">
        <div className="grow">
          <div className="env-title-row">
            <h1>{env.name}</h1>
            {env.isDefault && (
              <span
                className="chip"
                title={t`The notebooks of this project run in this environment`}
              >
                <Trans>Default</Trans>
              </span>
            )}
          </div>
          <p className="meta">{facts.join(", ")}</p>
        </div>
        <button
          className="btn btn-sm btn-primary"
          type="button"
          onClick={() => {
            setTab("packages");
            requestAnimationFrame(() => box.current?.focus());
          }}
        >
          <Icon name="plus" />
          <Trans>Add a package</Trans>
        </button>
        <MenuButton
          commands={t`This environment`}
          look="analysis"
          className="btn btn-ghost btn-icon btn-sm"
          label={t`Environment`}
          name={t`More actions`}
          title={t`More actions`}
          rows={() => [
            {
              label: t`Use it by default`,
              icon: "check",
              run: makeDefault,
              ...(env.isDefault
                ? { reason: t`It is the default already` }
                : env.ready
                  ? {}
                  : { reason: t`It is not finished` }),
            },
            "-",
            { label: t`New environment…`, icon: "plus", run: onNew },
            {
              label: t`Limits and package sources…`,
              icon: "sliders",
              href: HREF["settings-notebooks"],
            },
          ]}
        >
          <Icon name="more" />
        </MenuButton>
      </header>
      <div
        className="subtabs"
        role="tablist"
        aria-label={t`About this environment`}
        ref={tabs}
        onKeyDown={(event) => {
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          event.preventDefault();
          const to: Tab = tab === "packages" ? "details" : "packages";
          setTab(to);
          tabs.current?.querySelector<HTMLElement>(`#t-${to}`)?.focus();
        }}
      >
        {names.map(([id, label]) => (
          <button
            key={id}
            className="tab"
            role="tab"
            type="button"
            id={`t-${id}`}
            aria-selected={tab === id}
            aria-controls={`env-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <section
        className="env-panel"
        id="env-packages"
        role="tabpanel"
        aria-labelledby="t-packages"
        hidden={tab !== "packages"}
      >
        {(failure ?? packages.error) !== undefined && (
          <div className="notice is-error" role="alert">
            <Icon name="alert" />
            <p>{failure ?? packages.error}</p>
          </div>
        )}
        <div className="field pkg-search">
          <Icon name="search" />
          <label className="sr-only" htmlFor="pkg-q">
            <Trans>Search packages</Trans>
          </label>
          <input
            className="input"
            id="pkg-q"
            type="search"
            placeholder={t`Search here and on the network`}
            ref={box}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {shown.length > 0 && (
          <div className="tbl is-scroll">
            <table className="table pkg-table" aria-label={t`Installed packages`}>
              <colgroup>
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" aria-sort="ascending">
                    <Trans>Name</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Version</Trans>
                  </th>
                  <th scope="col">
                    <Trans>From</Trans>
                  </th>
                  <th scope="col" className="r">
                    <Trans>Size</Trans>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.name}>
                    <td className="cell-title">{row.name}</td>
                    <td className="mono">{row.version}</td>
                    <td>{row.channel === "pypi" ? "PyPI" : (row.channel ?? "conda-forge")}</td>
                    <td className="r">{size(row.sizeBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {count > SHOWN && needle === "" && (
          <div className="pkg-foot">
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAll(!all)}>
              {all ? t`Show fewer` : t`Show all ${count}`}
            </button>
          </div>
        )}
        {found && search.found !== undefined && (
          <AddPackage
            environment={env.name}
            found={search.found}
            wanted={wanted}
            onAdded={() => {
              onChanged();
              packages.reload();
              manifest.reload();
              setSearches((n) => n + 1);
            }}
          />
        )}
        {needle !== "" && search.failure !== undefined ? (
          <p className="meta" role="alert">
            {search.failure}
          </p>
        ) : (
          needle !== "" &&
          rows.length === 0 &&
          !found && (
            <p className="meta" role="status">
              {search.asking
                ? t`Looking for it on the network…`
                : t`No package has this name, here or on the network.`}
            </p>
          )
        )}
      </section>
      <section
        className="env-panel"
        id="env-details"
        role="tabpanel"
        aria-labelledby="t-details"
        hidden={tab !== "details"}
      >
        <div className="run-details">
          <dl>
            <dt>
              <Trans>State</Trans>
            </dt>
            <dd>
              {env.ready
                ? t`Ready. Every version is written down, so it can be made again.`
                : t`It is not finished.`}
            </dd>
            {created !== undefined && (
              <>
                <dt>
                  <Trans>Created</Trans>
                </dt>
                <dd>{created}</dd>
              </>
            )}
            {changed !== undefined && (
              <>
                <dt>
                  <Trans>Changed</Trans>
                </dt>
                <dd>{changed}</dd>
              </>
            )}
            {env.lockDigest !== undefined && (
              <>
                <dt>
                  <Trans>Exact versions</Trans>
                </dt>
                <dd>
                  <Trans>
                    <code title={t`It identifies the exact versions of every package`}>
                      {env.lockDigest}
                    </code>
                    , the mark that each run keeps
                  </Trans>
                </dd>
              </>
            )}
            <dt>
              <Trans>Made with</Trans>
            </dt>
            <dd>
              {fromPypi === 0
                ? t`pixi, from conda-forge (${fromForge})`
                : t`pixi, from conda-forge (${fromForge}) and PyPI (${fromPypi})`}
            </dd>
            <dt>
              <Trans>Runs with</Trans>
            </dt>
            <dd>
              <Trans>your own permissions; it is not a sandbox</Trans>
            </dd>
          </dl>
        </div>
        {manifest.data !== undefined && (
          <Fold
            label={t`What was asked for`}
            file="pixi.toml"
            lines={manifest.data.text.trimEnd().split("\n")}
          />
        )}
        {count > 0 && (
          <Fold
            label={t`Every version`}
            file="pixi.lock"
            lines={installed.map(
              (row) =>
                `${row.name.padEnd(width)}  ${row.version.padEnd(versions)}  ${row.channel ?? "conda-forge"}`,
            )}
          />
        )}
      </section>
    </div>
  );
}

/** A file of the environment, folded: its text, line by line. */
function Fold({ label, file, lines }: { label: string; file: string; lines: readonly string[] }) {
  return (
    <details className="ref-fold">
      <summary>
        <Icon name="chevron-right" size="sm" className="twisty" />
        <span className="label">{label}</span>
        <span className="meta">{file}</span>
      </summary>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the text with its file */}
      <pre className="src" tabIndex={0} aria-label={file}>
        <code>
          {lines.map((line, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a file have no identity but their place
            <span className="line" key={at}>
              {line}
            </span>
          ))}
        </code>
      </pre>
    </details>
  );
}
