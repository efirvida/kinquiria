import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Icon } from "../../ui/Icon";
import { formatBytes } from "../../ui/paths";
import { lookMenu } from "../shared/fileMenu";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";

type Tree = Methods["hdf5.tree"]["result"];
type Table = Methods["hdf5.window"]["result"];
/** What was asked of the server and what it said: the answer, or why there is none, in words. */
type Asked<T> = { readonly of: string; readonly answer?: T; readonly problem?: string };

/** How much of a table is shown: the rows and the columns files-media.html #dataset draws. */
const ROWS = 8;
const COLUMNS = 4;

const DECIMAL = /^-?\d+(?:\.(\d+))?$/;
/**
 * The numbers of a table with their points one under the other: every number of a column is written with as many
 * decimals as the one that has the most (0.0012 beside 0.00127 is 0.00120). What is not a plain number stays as it is.
 */
export function aligned(rows: readonly (readonly string[])[]): readonly (readonly string[])[] {
  const most: number[] = [];
  for (const row of rows)
    row.forEach((value, column) => {
      const decimals = DECIMAL.exec(value)?.[1]?.length ?? 0;
      most[column] = Math.max(most[column] ?? 0, decimals);
    });
  return rows.map((row) =>
    row.map((value, column) => {
      const found = DECIMAL.exec(value);
      const want = most[column] ?? 0;
      if (found === null || want === 0) return value;
      const have = found[1]?.length ?? 0;
      return `${value}${have === 0 ? "." : ""}${"0".repeat(want - have)}`;
    }),
  );
}

/**
 * An HDF5 file (files-media.html #dataset): the tables it holds, and the first rows and columns of the one that is
 * chosen. The server reads the file where it is; only what is on screen comes here.
 */
export default function Hdf5Viewer({ document, host }: ViewerProps) {
  const { t, i18n } = useLingui();
  const { path, revision } = document;
  // The file as it is now: a change on disk is another file to ask about.
  const file = JSON.stringify([path, revision]);
  const [tree, setTree] = useState<Asked<Tree>>();
  const [chosen, setChosen] = useState<string>();
  const [table, setTable] = useState<Asked<Table>>();

  useEffect(() => {
    let current = true;
    host.request("hdf5.tree", { path }).then(
      (answer) => current && setTree({ of: file, answer }),
      (error: unknown) => current && setTree({ of: file, problem: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, file]);

  const datasets =
    tree?.of === file
      ? (tree.answer?.entries.filter((entry) => entry.kind === "dataset") ?? [])
      : [];
  const dataset = datasets.some((entry) => entry.path === chosen) ? chosen : datasets[0]?.path;
  const asked = JSON.stringify([file, dataset]);

  useEffect(() => {
    if (dataset === undefined) return;
    let current = true;
    host.request("hdf5.window", { path, dataset, rows: ROWS, columns: COLUMNS }).then(
      (answer) => current && setTable({ of: asked, answer }),
      (error: unknown) => current && setTable({ of: asked, problem: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, dataset, asked]);

  const bytes = formatBytes(document.read.bytes);
  const count = datasets.length;
  const size =
    tree?.of === file && tree.answer !== undefined
      ? `${t`${plural(count, { one: "# table", other: "# tables" })}`}, ${bytes}`
      : bytes;
  useContribution(host, { size, menu: lookMenu(host) }, size);

  if (tree?.of === file && tree.problem !== undefined)
    return (
      <div className="fx-empty">
        <h2>{t`This file cannot be shown`}</h2>
        <p>{tree.problem}</p>
      </div>
    );

  const shown = table?.of === asked ? table : undefined;
  const written = (amount: number) => amount.toLocaleString(i18n.locale);
  const said = (answer: Table): string => {
    const name = answer.dataset;
    const shape = answer.shape.map(written).join(" × ");
    const one = answer.shape.length === 0;
    const what =
      answer.values === "number"
        ? one
          ? t`${name}: one number.`
          : t`${name}: ${shape} numbers.`
        : answer.values === "text"
          ? one
            ? t`${name}: one text.`
            : t`${name}: ${shape} texts.`
          : one
            ? t`${name}: one record.`
            : t`${name}: ${shape} records.`;
    const rows = written(answer.rows.length);
    const columns = written(answer.columns.length);
    const part =
      one || answer.rows.length === 0
        ? undefined
        : answer.values === "compound" || answer.shape.length === 1
          ? t`Rows 1 to ${rows} are shown.`
          : t`Rows 1 to ${rows}, columns 1 to ${columns} are shown.`;
    const rest =
      part !== undefined && answer.fixed !== undefined
        ? t`The other axes are at their first place.`
        : undefined;
    return [what, part, rest].filter((sentence) => sentence !== undefined).join(" ");
  };
  // Numbers are set to the right, in the figures of a table; texts read from the left.
  const cell = (answer: Table) => (answer.values === "text" ? undefined : "r num");

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the list of tables on the div */}
      <div className="data-tree" aria-label={t`What is in the file`}>
        {datasets.map((entry) => (
          <button
            key={entry.path}
            className="btn btn-sm btn-ghost"
            type="button"
            aria-pressed={entry.path === dataset}
            onClick={() => setChosen(entry.path)}
          >
            <Icon name="table" />
            {entry.path}
          </button>
        ))}
        {tree?.of === file && tree.answer?.truncated === true && (
          <p className="meta">{t`The file holds more than is named here.`}</p>
        )}
      </div>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the scroll area on the div */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard */}
      <div className="stage-doc" tabIndex={0} aria-label={dataset ?? t`What is in the file`}>
        {tree?.of === file && tree.answer !== undefined && dataset === undefined && (
          <p className="meta" style={{ padding: "var(--s-3)" }}>
            {t`This file holds no tables.`}
          </p>
        )}
        {shown?.problem !== undefined && (
          <p className="meta" style={{ padding: "var(--s-3)" }}>
            {shown.problem}
          </p>
        )}
        {shown?.answer !== undefined && (
          <>
            <p className="meta" style={{ padding: "var(--s-3)" }}>
              {said(shown.answer)}
            </p>
            {shown.answer.rows.length > 0 && (
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">{t`Row`}</th>
                    {shown.answer.columns.map((column) => (
                      <th key={column} scope="col" className={cell(shown.answer as Table)}>
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(shown.answer.values === "text"
                    ? shown.answer.rows
                    : aligned(shown.answer.rows)
                  ).map((row, at) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a row has no identity but its place
                    <tr key={at}>
                      <td>{written(at + 1)}</td>
                      {row.map((value, column) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a cell has no identity but its place
                        <td key={column} className={cell(shown.answer as Table)}>
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </div>
  );
}
