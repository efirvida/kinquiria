import { Icon } from "../../ui/Icon";
import { baseName, type Content, dirName, formatBytes } from "./types";

const lines = (text: string): number =>
  text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

function meta(content: Content): string[] {
  switch (content.kind) {
    case "text":
      return [`${lines(content.text)} lines`];
    case "csv":
      return [`${content.totalRows} rows × ${content.columns.length} columns`];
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

function Body({ path, content }: { path: string; content: Content }) {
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
    case "csv": {
      const shown = content.rows.length;
      const label = `${name}, rows 1 to ${shown} of ${content.totalRows}`;
      return (
        <>
          <div className="grid-scroll">
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
            <section className="grid-wrap" aria-label={`Table of ${name}`} tabIndex={0}>
              <table className="table data-table" aria-label={label}>
                <thead>
                  <tr>
                    <th scope="col" className="r">
                      #
                    </th>
                    {content.columns.map((column, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: a column name may repeat
                      <th scope="col" key={index}>
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {content.rows.map((row, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity of their own
                    <tr key={index}>
                      <th scope="row">{index + 1}</th>
                      {row.map((cell, column) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                        <td key={column}>{cell === "" ? <span className="na">NA</span> : cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
          <div className="viewer-foot">
            <span className="tnum">
              Rows 1 to {shown} of {content.totalRows}
            </span>
          </div>
        </>
      );
    }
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

/** The viewer of one open file, by the kind the server read it as. Props only. */
export function FileViewer({
  path,
  content,
  error,
  onClose,
}: {
  path: string;
  content: Content | undefined;
  error: string | undefined;
  onClose(): void;
}) {
  const dir = dirName(path);
  return (
    <>
      <header className="viewer-head">
        <div className="grow">
          <h1 className="viewer-title">
            {dir !== "" && <span className="muted">{dir}/</span>}
            {baseName(path)}
          </h1>
          {content && (
            <p className="meta viewer-meta">
              {meta(content).map((part) => (
                <span key={part}>{part}</span>
              ))}
            </p>
          )}
        </div>
        <button
          className="btn btn-ghost btn-icon"
          type="button"
          aria-label={`Close ${baseName(path)}`}
          title="Close (Ctrl+W)"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </header>
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
      {content === undefined && error === undefined && <p className="empty">Reading…</p>}
      {content && <Body path={path} content={content} />}
    </>
  );
}
