import { useState } from "react";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { iconOf } from "./FileTree";
import { baseName, type Content, type CsvContent, dirName, formatBytes } from "./types";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3, useGrouping: false });

const lines = (text: string): number =>
  text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

function meta(content: Content, path: string): string[] {
  switch (content.kind) {
    case "text":
      return [`${lines(content.text)} lines`];
    case "csv":
      // The server reads a CSV or TSV only when it is UTF-8, and splits by the extension; it sends no size or line ending yet.
      return [
        `${content.totalRows} rows × ${content.columns.length} columns`,
        "UTF-8",
        path.toLowerCase().endsWith(".tsv") ? "tab" : "comma",
      ];
    case "image":
      return [content.mediaType, formatBytes(content.bytes)];
    case "pdf":
      return ["PDF", formatBytes(content.bytes)];
    case "binary":
      return [];
  }
}

/** Whether the body holds a scroll region of its own, which then takes the keyboard focus. */
export const hasOwnScroll = (content: Content | undefined): boolean =>
  content?.kind === "text" || content?.kind === "csv";

function Facts({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="facts">
      {items.map(([term, value]) => (
        <div className="fact" key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Body({ path, content, query }: { path: string; content: Content; query: string }) {
  const name = baseName(path);
  switch (content.kind) {
    case "text":
      return (
        <>
          {content.truncated && (
            <p className="notice" role="note">
              <Icon name="info" />
              Only the beginning is shown. The end of this file is not shown.
            </p>
          )}
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
          <section className="text-scroll" aria-label={`Contents of ${name}`} tabIndex={0}>
            <pre className="text-view">{content.text}</pre>
          </section>
        </>
      );
    case "csv":
      return <CsvBody name={name} content={content} query={query} />;
    case "image":
      return (
        <figure className="image-view">
          {/* SVG too goes only through <img>: its scripts and links never run. */}
          <img src={content.dataUrl} alt={name} />
        </figure>
      );
    case "pdf":
      return (
        <div className="file-facts">
          <Facts
            items={[
              ["Size", formatBytes(content.bytes)],
              ["Hash", content.byteHash.slice(0, 16)],
            ]}
          />
          <button className="btn" type="button" disabled>
            <Icon name="book-open" />
            Open in reader — not yet available
          </button>
        </div>
      );
    case "binary":
      return (
        <div className="file-facts">
          <Facts
            items={[
              ["Size", formatBytes(content.bytes)],
              ["Type", content.mediaType ?? "Unknown"],
            ]}
          />
        </div>
      );
  }
}

/** The columns of the table are the numbers of the summary: the summary and the rows share their widths. */
function CsvBody({ name, content, query }: { name: string; content: CsvContent; query: string }) {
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

/** The viewer of one open file, by the kind the server read it as. */
export function FileViewer({
  path,
  content,
  error,
  onCopyPath,
}: {
  path: string;
  content: Content | undefined;
  error: string | undefined;
  onCopyPath(): void;
}) {
  const dir = dirName(path);
  const [query, setQuery] = useState("");
  return (
    <>
      <header className="viewer-head">
        <Icon name={iconOf({ kind: "file", name: baseName(path) })} size="lg" />
        <div className="grow">
          <h1 className="viewer-title">
            {dir !== "" && <span className="muted">{dir}/</span>}
            {baseName(path)}
          </h1>
          {content && (
            <p className="meta viewer-meta">
              {meta(content, path).map((part) => (
                <span key={part}>{part}</span>
              ))}
            </p>
          )}
        </div>
        {content?.kind === "csv" && (
          <div className="field find">
            <Icon name="search" />
            <input
              className="input"
              type="search"
              placeholder="Find in table"
              aria-label="Find in table"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        )}
        <button
          className="btn btn-icon btn-ghost"
          type="button"
          aria-label="Copy path"
          title="Copy path"
          onClick={onCopyPath}
        >
          <Icon name="copy" />
        </button>
        {content?.kind === "csv" && (
          <button
            className="btn btn-primary"
            type="button"
            {...unavailable("Opening a file in a notebook")}
          >
            <Icon name="notebook" />
            Open in notebook
          </button>
        )}
      </header>
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
      {content === undefined && error === undefined && <p className="empty">Reading…</p>}
      {content && <Body path={path} content={content} query={query} />}
    </>
  );
}
