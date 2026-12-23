// biome-ignore-all lint/a11y/noNoninteractiveTabindex: a region that scrolls, and rows that can be chosen, must be reachable by keyboard

import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { size } from "../environments/format";
import type { Plot } from "./plots";
import { numericColumns } from "./table";
import type { Whereabouts } from "./words";

/** One variable looked at: a table of its first rows, or its text. */
function VariableDetail({ path, name }: { path: string; name: string }) {
  const { t } = useLingui();
  const { data } = useRequest("notebook.variable", { path, name });
  if (data === undefined || data.name !== name)
    return data?.found === false ? (
      <p className="meta">
        <Trans>{name} is not in the kernel any more.</Trans>
      </p>
    ) : null;
  const { table, text } = data;
  const shape = table?.shape ?? [];
  const facts = [
    ...(shape.length === 2
      ? [
          plural(shape[0] ?? 0, { one: "# row", other: "# rows" }),
          plural(shape[1] ?? 0, { one: "# column", other: "# columns" }),
        ]
      : shape.length > 0
        ? [shape.join(" × ")]
        : []),
    size(data.size),
  ];
  // The first column names the rows: it is never drawn as a number.
  const numeric = numericColumns(table?.rows ?? []).map((is, at) => is && at > 0);
  return (
    <>
      <div className="dock-sec-head">
        <h3 className="mono">{name}</h3>
        <span className="meta">{facts.join(", ")}</span>
      </div>
      {table !== undefined && (
        <>
          <div className="out-wide">
            <table className="out-table" aria-label={t`First rows of ${name}`}>
              <thead>
                <tr>
                  {table.columns.map((column, at) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns have no identity but their place
                    <th key={at} scope="col" className={numeric[at] ? "r" : undefined}>
                      {at === 0 && column === "" ? (
                        <span className="sr-only">
                          <Trans>Row</Trans>
                        </span>
                      ) : (
                        column
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, at) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity but their place
                  <tr key={at}>
                    {row.map((value, column) =>
                      column === 0 ? (
                        // biome-ignore lint/suspicious/noArrayIndexKey: as above
                        <th key={column} scope="row">
                          {value}
                        </th>
                      ) : (
                        // biome-ignore lint/suspicious/noArrayIndexKey: as above
                        <td key={column} className={numeric[column] ? "r" : undefined}>
                          {value}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="meta">
            <Trans>The first rows only.</Trans>
          </p>
        </>
      )}
      {text !== undefined && <pre className="out-text">{text}</pre>}
    </>
  );
}

/**
 * The Results tab of the dock (notebook.html): the variables the kernel holds, a look at the chosen one, and the plots of the notebook.
 * It only reads: asking never runs anything of the person's and never starts the kernel. While a cell runs the list stays as it was.
 */
export function ResultsPanel({
  path,
  state,
  plots,
  onPlot,
}: {
  path: string | undefined;
  /** What the kernel does now. */
  state: Whereabouts;
  plots: readonly Plot[];
  /** Shows the cell of a plot. */
  onPlot(plot: Plot): void;
}) {
  const { t } = useLingui();
  const list = useRequest("notebook.variables", path === undefined ? null : { path });
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  useEffect(() => {
    if (finding) input.current?.focus();
  }, [finding]);
  // The last answer that was not "busy": a running cell leaves the list as it was.
  const [shown, setShown] = useState(list.data);
  useEffect(() => {
    if (list.data !== undefined && list.data.busy !== true) setShown(list.data);
  }, [list.data]);
  const { reload } = list;
  // While a cell runs the kernel does not answer: ask again soon, so that the end of the run shows its names.
  useEffect(() => {
    if (list.data?.busy !== true) return;
    const timer = setTimeout(() => list.reload(), 700);
    return () => clearTimeout(timer);
  }, [list.data, list.reload]);
  // A run that ends, a restart or a stop changed the names.
  useEvent("notebook.run.done", () => reload());
  useEvent("notebook.changed", () => reload());
  useEvent("notebook.kernel", () => reload());

  const all = state === "none" || state === "stopped" ? [] : (shown?.variables ?? []);
  const wanted = finding ? query.trim().toLowerCase() : "";
  const rows = all.filter(
    (row) => row.name.toLowerCase().includes(wanted) || row.type.toLowerCase().includes(wanted),
  );
  const none =
    state === "none"
      ? t`There is no kernel, so there are no variables.`
      : state === "stopped"
        ? t`The kernel is stopped, so it holds no variables.`
        : all.length === 0
          ? t`No variables yet. Run a cell to make some.`
          : rows.length === 0
            ? t`No variable matches “${query.trim()}”.`
            : undefined;
  const picked = all.some((row) => row.name === chosen) ? chosen : undefined;
  const onRowKey = (event: KeyboardEvent<HTMLTableRowElement>, name: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setChosen(name);
      return;
    }
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const trs = [...(body.current?.rows ?? [])];
    trs[trs.indexOf(event.currentTarget) + by]?.focus();
  };
  return (
    <div
      className="dock-body"
      role="tabpanel"
      id="panel-dock-results"
      aria-labelledby="tab-dock-results"
    >
      <section className="dock-scroll" tabIndex={0} aria-label={t`Results of the kernel`}>
        <div>
          <div className="an-h">
            <h2 className="section-label">
              <Trans>Variables</Trans>
            </h2>
            <span className="grow" />
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label={t`Search variables`}
              title={t`Search variables`}
              aria-expanded={finding}
              aria-controls="an-find"
              onClick={() => {
                setQuery("");
                setFinding(!finding);
              }}
            >
              <Icon name="search" />
            </button>
          </div>
          <div className="field an-find" id="an-find" hidden={!finding}>
            <Icon name="search" />
            <label className="sr-only" htmlFor="var-q">
              <Trans>Search variables</Trans>
            </label>
            <input
              className="input"
              id="var-q"
              ref={input}
              type="search"
              placeholder={t`Name or type`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {rows.length > 0 && (
            <table className="table var-table" aria-label={t`Variables`}>
              <colgroup>
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">
                    <Trans>Name</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Type</Trans>
                  </th>
                  <th scope="col" className="r">
                    <Trans>Value</Trans>
                  </th>
                </tr>
              </thead>
              <tbody ref={body}>
                {rows.map((row) => (
                  <tr
                    key={row.name}
                    tabIndex={0}
                    aria-selected={row.name === picked}
                    onClick={() => setChosen(row.name)}
                    onKeyDown={(event) => onRowKey(event, row.name)}
                  >
                    <td className="mono">{row.name}</td>
                    <td>{row.type}</td>
                    <td className="r mono trunc" title={row.summary}>
                      {row.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {none !== undefined && <p className="meta an-none">{none}</p>}
          <section className="var-detail" aria-label={t`The selected variable`}>
            {path !== undefined && picked !== undefined && rows.length > 0 && (
              <VariableDetail path={path} name={picked} />
            )}
          </section>
        </div>
        {plots.length > 0 && (
          <details className="ref-fold" id="nb-plots">
            <summary>
              <Icon name="chevron-right" size="sm" className="twisty" />
              <span className="label">
                <Trans>Plots</Trans>
              </span>
              <span className="meta">{plots.length}</span>
            </summary>
            <ul className="tree" aria-label={t`Plots`}>
              {plots.map((plot) => {
                const { cell } = plot;
                return (
                  <li key={`${plot.key}-${plot.output}`}>
                    {/* biome-ignore lint/a11y/useValidAnchor: the mockup draws a link; it goes to another state of this page */}
                    <a
                      className="tree-row"
                      href="#/notebook"
                      onClick={(event) => {
                        event.preventDefault();
                        onPlot(plot);
                      }}
                    >
                      <Icon name="bar-chart" />
                      <span className="label">{plot.title ?? t`Figure`}</span>
                      <span className="trail meta">{t`cell ${cell}`}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </section>
    </div>
  );
}
