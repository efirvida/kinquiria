import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailableBecause } from "../../ui/Unavailable";
import { size as bytes } from "../environments/format";

/**
 * The Variables tab of the notebook's dock (notebook-dock.html): the names the kernel holds, with their type, a short
 * value and their size, and a look at the chosen one. It only reads: asking never runs anything of the person's,
 * never starts the kernel, and is refused with "busy" while a cell runs, when the list stays as it was.
 */
export function VariablesPanel({ path }: { path: string | undefined }) {
  const bridge = useBridge();
  const list = useRequest("notebook.variables", path === undefined ? null : { path });
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string>();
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
  // A run that ends, or a restart, changed the names.
  useEvent("notebook.run.done", () => reload());
  useEvent("notebook.changed", () => reload());
  const detail = useRequest(
    "notebook.variable",
    path === undefined || chosen === undefined ? null : { path, name: chosen },
  );
  const [problem, setProblem] = useState<string>();

  const rows = (shown?.variables ?? []).filter((row) =>
    row.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const total = shown?.variables.length ?? 0;
  const busy = list.data?.busy === true;
  const refresh = async () => {
    if (path === undefined) return;
    try {
      await bridge.request("notebook.variables", { path });
      setProblem(undefined);
    } catch (error) {
      setProblem(messageOf(error));
    }
    reload();
  };

  return (
    <div
      className="dock-body"
      role="tabpanel"
      id="panel-dock-variables"
      aria-labelledby="tab-dock-variables"
      aria-label="Variables"
    >
      <div className="dock-head">
        <h2>Variables</h2>
        <span className="meta tnum" title="Names the kernel holds now, in this notebook">
          {total} {total === 1 ? "name" : "names"} ·{" "}
          {busy
            ? "a cell is running"
            : shown?.running === true
              ? "kernel idle"
              : "kernel not started"}
        </span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Refresh variables"
          title="Refresh variables"
          onClick={() => void refresh()}
        >
          <Icon name="refresh" />
        </button>
      </div>
      <div className="var-tools">
        <div className="field">
          <Icon name="search" />
          <label className="sr-only" htmlFor="var-q">
            Search variables
          </label>
          <input
            className="input"
            id="var-q"
            type="search"
            placeholder={`Search ${total} variables`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>
      <div className="dock-scroll">
        {shown?.running !== true && total === 0 ? (
          <p className="meta" title={unavailableBecause("the kernel has not started")}>
            The kernel has not run a cell yet, so it holds no variables. Run a cell and they appear
            here.
          </p>
        ) : (
          <div className="tbl is-scroll">
            <table className="table" aria-label="Variables in the kernel">
              <colgroup>
                <col />
                <col style={{ width: 84 }} />
                <col style={{ width: 110 }} />
                <col style={{ width: 70 }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" aria-sort="ascending">
                    Name
                  </th>
                  <th scope="col">Type</th>
                  <th scope="col">Value</th>
                  <th scope="col" className="r">
                    Size
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.name}
                    className={row.name === chosen ? "is-selected" : undefined}
                    aria-selected={row.name === chosen}
                    tabIndex={0}
                    onClick={() => setChosen(row.name)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setChosen(row.name);
                      }
                    }}
                  >
                    <td className="cell-title mono">{row.name}</td>
                    <td>{row.type}</td>
                    <td className="mono var-val" title={row.summary}>
                      {row.summary}
                    </td>
                    <td className="r tnum">{bytes(row.size)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {problem !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {problem}
          </p>
        )}
        {chosen !== undefined && detail.data?.found === true && (
          <section className="var-detail" aria-labelledby="var-detail-title">
            <div className="dock-sec-head">
              <h3 id="var-detail-title" className="mono">
                {detail.data.name}
              </h3>
              <span className="meta">
                {detail.data.type}
                {detail.data.table === undefined ? "" : ` · ${detail.data.table.shape.join(" × ")}`}
              </span>
            </div>
            {detail.data.table !== undefined && (
              <div className="tbl">
                <table className="out-table" aria-label={`First rows of ${detail.data.name}`}>
                  <thead>
                    <tr>
                      {detail.data.table.columns.map((column, at) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: columns have no identity but their place
                        <th key={at} scope="col">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {detail.data.table.rows.map((row, at) => (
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
                            <td key={column}>{value}</td>
                          ),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {detail.data.text !== undefined && <pre className="out-text">{detail.data.text}</pre>}
            <p className="meta">
              The first rows only. Values are read from the kernel and never change it.
            </p>
          </section>
        )}
        {chosen !== undefined && detail.data?.found === false && (
          <p className="meta">{chosen} is not in the kernel any more.</p>
        )}
      </div>
    </div>
  );
}
