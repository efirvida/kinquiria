import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { type LegacyRead, useLegacyRead } from "../shared/legacyRead";
import type { ViewerProps } from "../types";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3, useGrouping: false });

type Table = Extract<LegacyRead, { kind: "csv" }>;

/** The columns of the table are the numbers of the summary: the summary and the rows share their widths. */
function CsvTable({ name, content, query }: { name: string; content: Table; query: string }) {
  const shown = content.rows.length;
  const needle = query.trim().toLowerCase();
  const rows =
    needle === ""
      ? content.rows.map((row, index) => ({ row, index }))
      : content.rows
          .map((row, index) => ({ row, index }))
          .filter(({ row }) => row.some((cell) => cell.toLowerCase().includes(needle)));
  const label =
    needle === ""
      ? `${name}, rows 1 to ${shown} of ${content.totalRows}`
      : `${name}, ${rows.length} matching rows of ${shown}`;
  const numeric = content.summary.map((summary) => summary.type === "number");
  const cell = (column: number) => (numeric[column] ? "r" : undefined);
  const columns = (
    <colgroup>
      <col style={{ width: 60 }} />
      {content.columns.map((column, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a column name may repeat
        <col key={index} />
      ))}
    </colgroup>
  );
  return (
    <>
      <div className="grid-scroll">
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
        <div className="grid-wrap" tabIndex={0}>
          <table className="table summary" aria-label="Column summary">
            {columns}
            <tbody>
              <tr className="sum-spark">
                <th scope="row">spread</th>
                {content.columns.map((column, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a column name may repeat
                  <td key={index} className={cell(index)}>
                    <svg
                      className="spark"
                      viewBox="0 0 92 30"
                      role="img"
                      aria-label={`Spread of ${column}: not yet available, the server sends no distribution`}
                    >
                      <title>Spread: not yet available, the server sends no distribution</title>
                      <line x1="0" y1="28" x2="92" y2="28" strokeDasharray="2 3" />
                    </svg>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">type</th>
                {content.summary.map((summary, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  <td key={index} className={cell(index)}>
                    <span className="ty">{summary.type}</span>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">missing</th>
                {content.summary.map((summary, index) =>
                  summary.missing > 0 ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                    <td key={index} className={cell(index)}>
                      <span className="miss">
                        <Icon name="alert" size="sm" />
                        {summary.missing}
                      </span>
                    </td>
                  ) : (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                    <td key={index} className={`${cell(index) ?? ""} faint`.trim()}>
                      0
                    </td>
                  ),
                )}
              </tr>
              {(["min", "max"] as const).map((stat) => (
                <tr key={stat}>
                  <th scope="row">{stat}</th>
                  {content.summary.map((summary, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                    <td key={index} className={cell(index)}>
                      {summary.type === "number" ? number.format(summary[stat]) : ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="table data-table" aria-label={label}>
            {columns}
            <thead>
              <tr>
                <th scope="col" className="r">
                  #
                </th>
                {content.columns.map((column, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a column name may repeat
                  <th scope="col" key={index} className={cell(index)}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ row, index }) => (
                <tr key={index}>
                  <th scope="row">{index + 1}</th>
                  {row.map((value, column) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                    <td key={column} className={cell(column)}>
                      {value === "" ? <span className="na">NA</span> : value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="viewer-foot">
        <span className="tnum">
          Rows 1–{shown} of {content.totalRows}
        </span>
        {needle !== "" && (
          <>
            <span className="sb-sep" aria-hidden="true" />
            <span>
              {rows.length} of {shown} rows match
            </span>
          </>
        )}
      </div>
    </>
  );
}

/** A CSV or TSV as a table with the summary of its columns. Its rows come from the old read until the app parses them. */
export default function CsvViewer({ document, host, find }: ViewerProps) {
  const { read, error } = useLegacyRead(host, document.path, document.revision);
  if (read?.kind === "csv")
    return <CsvTable name={baseName(document.path)} content={read} query={find} />;
  return error === undefined ? null : (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      {error}
    </p>
  );
}
