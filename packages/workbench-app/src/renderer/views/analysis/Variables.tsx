// biome-ignore-all lint/a11y/noNoninteractiveTabindex: a region that scrolls, and rows that can be chosen, must be reachable by keyboard

import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { numericColumns } from "../../outputs/table";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { rowTo } from "../../ui/roving";
import { languageName } from "../notebook/language";
import type { Whereabouts } from "../notebook/words";
import { type KernelSource, useKernelChanges, useVariable, useVariables } from "./kernelSource";

/** One variable looked at: a table of its first rows, or its text. */
function VariableDetail({ source, name }: { source: KernelSource; name: string }) {
  const { t } = useLingui();
  const { data } = useVariable(source, name);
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

/** The Results tab of the dock: the variables of a kernel, and its plots before or after them. */
export function Results({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      className="dock-body"
      role="tabpanel"
      id="panel-dock-results"
      aria-labelledby="tab-dock-results"
    >
      <section className="dock-scroll" tabIndex={0} aria-label={label}>
        {children}
      </section>
    </div>
  );
}

/**
 * The variables the kernel holds, and a look at the chosen one (analysis.html, notebook.html). It only reads: asking never runs anything
 * of the person's and never starts the kernel. While something runs the list stays as it was.
 */
export function Variables({
  source,
  state,
  language = "python",
  className,
}: {
  source: KernelSource | undefined;
  /** What the kernel does now. */
  state: Whereabouts;
  /** What the kernel runs, in lower case; Python when it is not said. */
  language?: string | undefined;
  className?: string | undefined;
}) {
  const { t } = useLingui();
  // Nothing but Python can say what it holds: the others are not asked.
  const list = useVariables(language === "python" ? source : undefined);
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
  useKernelChanges(reload);

  const all = state === "none" || state === "stopped" ? [] : (shown?.variables ?? []);
  const wanted = finding ? query.trim().toLowerCase() : "";
  const rows = all.filter(
    (row) => row.name.toLowerCase().includes(wanted) || row.type.toLowerCase().includes(wanted),
  );
  const name = languageName(language);
  const none =
    state === "none"
      ? t`Nothing has run here yet. The variables are listed when a cell or a script runs.`
      : state === "stopped"
        ? t`The kernel is stopped, so it holds no variables.`
        : language !== "python"
          ? t`The variables of ${name} cannot be listed here: only Python’s can. Write a name in a cell and run it to see what it holds.`
          : all.length === 0
            ? source !== undefined && "console" in source
              ? t`No variables yet. Run a block to make some.`
              : t`No variables yet. Run a cell to make some.`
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
    const trs = [...(body.current?.rows ?? [])];
    const to = rowTo(event.key, trs.indexOf(event.currentTarget), trs.length);
    if (to === undefined) return;
    event.preventDefault();
    trs[to]?.focus();
  };
  return (
    <div className={className}>
      <div className="an-h">
        <h2 className="section-label">
          <Trans>Variables</Trans>
        </h2>
        <span className="grow" />
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          hidden={language === "python" && all.length === 0}
          aria-label={t`Search variables`}
          title={language === "python" ? t`Search variables` : t`There is no list to search`}
          disabled={language !== "python"}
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
      {source !== undefined && picked !== undefined && rows.length > 0 && (
        <section className="var-detail" aria-label={t`The selected variable`}>
          <VariableDetail source={source} name={picked} />
        </section>
      )}
    </div>
  );
}
