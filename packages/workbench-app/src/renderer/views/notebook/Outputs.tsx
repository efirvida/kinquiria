import { Fragment } from "react";
import { Icon } from "../../ui/Icon";
import { Unavailable, unavailableBecause } from "../../ui/Unavailable";
import { failingLine, gotoBlocked, richKind } from "./cellchrome";
import { notAvailable, notBuilt } from "./controls";
import { MAX_ROWS, type TableData, tableOf } from "./table";
import type { NbOutput } from "./types";

const ESCAPE = String.fromCharCode(27);
const ANSI = new RegExp(`${ESCAPE}\\[[0-9;]*[A-Za-z]`, "g");
/** A traceback arrives with terminal colour codes; the text is what the person reads. */
const plain = (text: string) => text.replace(ANSI, "");

const joined = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : Array.isArray(value) && value.every((part) => typeof part === "string")
      ? value.join("")
      : undefined;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** A DataFrame's table as the mockup draws it: column headers, a row header, numbers to the right. */
function Table({ data, cell }: { data: TableData; cell: number }) {
  const shown = data.rows.slice(0, MAX_ROWS);
  // Headers are one column wider than the cells when the rows carry a header of their own.
  const offset = data.rows.some((row) => row.header !== undefined) ? 1 : 0;
  return (
    <>
      <table className="out-table" aria-label={`Table output of cell ${cell}`}>
        <thead>
          <tr>
            {data.head.map((name, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: columns have no identity but their place
              <th key={at} scope="col" className={data.numeric[at - offset] ? "r" : undefined}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity but their place
            <tr key={at}>
              {row.header !== undefined && <th scope="row">{row.header}</th>}
              {row.cells.map((value, column) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: as above
                <td key={column} className={data.numeric[column] ? "r" : undefined}>
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {data.rows.length > shown.length && (
        <p className="meta nb-note">
          The first {shown.length} of {data.rows.length} rows are shown.
        </p>
      )}
    </>
  );
}

/** What a result or a display holds, in the order this build can show it: an image, text, HTML as source text. */
function Bundle({ data, cell }: { data: Readonly<Record<string, unknown>>; cell: number }) {
  const table = richKind({ output_type: "display_data", data, metadata: {} }) === "table";
  const rows = table ? tableOf(joined(data["text/html"]) ?? "") : undefined;
  if (rows !== undefined) return <Table data={rows} cell={cell} />;
  const png = joined(data["image/png"])?.replace(/\s+/g, "");
  const text = joined(data["text/plain"]);
  const html = joined(data["text/html"]);
  if (png !== undefined && BASE64.test(png))
    return (
      <figure className="plot">
        <img
          className="nb-image"
          src={`data:image/png;base64,${png}`}
          alt={text ?? "Output image"}
        />
      </figure>
    );
  if (text !== undefined)
    return (
      <>
        <pre className="out-text">{text}</pre>
        {html !== undefined && (
          <p className="meta nb-note">An HTML form of this output is not rendered in this build.</p>
        )}
      </>
    );
  if (html !== undefined)
    return (
      <>
        <pre className="out-text">{html}</pre>
        <p className="meta nb-note">HTML output is shown as source text, not rendered.</p>
      </>
    );
  const kinds = Object.keys(data);
  return (
    <p className="meta nb-note">
      This output is{" "}
      {kinds.length === 0 ? "empty" : `of a kind this build does not show (${kinds.join(", ")})`}.
    </p>
  );
}

function One({
  output,
  cell,
  lineCount,
  onGoTo,
}: {
  output: NbOutput;
  cell: number;
  lineCount: number;
  onGoTo(line: number): void;
}) {
  switch (output.output_type) {
    case "stream":
      return output.name === "stderr" ? (
        <>
          <p className="meta nb-note">stderr</p>
          <pre className="out-text nb-stderr">{joined(output.text) ?? ""}</pre>
        </>
      ) : (
        <pre className="out-text">{joined(output.text) ?? ""}</pre>
      );
    case "error": {
      const line = failingLine([output]);
      const blocked = gotoBlocked(line, lineCount);
      return (
        <>
          <pre className="out-text is-error nb-error">
            {`${output.ename}: ${output.evalue}`}
            {line === undefined ? "" : `\n  at cell line ${line}`}
            {`\n\n${plain(output.traceback.join("\n"))}`}
          </pre>
          <div className="error-actions">
            <button
              className="btn btn-sm"
              type="button"
              {...(blocked === undefined ? {} : notAvailable(blocked))}
              onClick={() => {
                if (line !== undefined && blocked === undefined) onGoTo(line);
              }}
            >
              <Icon name="corner-down" />
              {line === undefined ? "Go to line" : `Go to line ${line}`}
            </button>
          </div>
        </>
      );
    }
    default:
      return <Bundle data={output.data} cell={cell} />;
  }
}

/** Notes and references made from a figure or a table output (ADR-0043): drawn, and not built. */
function OutActions({ kind }: { kind: "figure" | "table" }) {
  return (
    <fieldset className="out-actions" aria-label={`Actions for this ${kind} output`}>
      <button
        className="btn btn-sm"
        type="button"
        aria-label={`Make a note from this ${kind}`}
        {...notBuilt("making a note from an output is not built yet")}
      >
        <Icon name="pencil" />
        Make a note
      </button>
      <button
        className="btn btn-sm"
        type="button"
        aria-label={`Make a reference from this ${kind}`}
        {...notBuilt("a reference from an output needs the output kept as an artifact first")}
      >
        <Icon name="book-open" />
        Make a reference
      </button>
    </fieldset>
  );
}

/** What the app does not know about a figure: whether it was kept, by which run, and which claim uses it. */
function Kept() {
  return (
    <fieldset className="kept" aria-label="Kept as artifact">
      <span className="kept-label">
        <Icon name="pin" />
        Kept as artifact
      </span>
      <code className="kept-name">not recorded</code>
      <span
        className="run-badge"
        title={unavailableBecause("the run that produced this output is not recorded")}
      >
        <Icon name="cpu" />
        <span className="env">environment not recorded</span>
      </span>
      <span className="kept-used">Used by claim: not recorded</span>
    </fieldset>
  );
}

/** The files a run wrote, each with a Keep as artifact; the server reports none yet. */
function Captured() {
  return (
    <fieldset className="captured" aria-label="Outputs captured with this run">
      <p className="captured-note meta">
        Outputs are captured with the run. Nothing is in the ledger until you keep it.
      </p>
      <Unavailable title="Files this run wrote">
        {unavailableBecause("the files a run writes, with their hashes, are not recorded")}
      </Unavailable>
    </fieldset>
  );
}

/** A cell's outputs. Nothing here is ever inserted as markup: text is text and an image is an `<img>`. */
export function Outputs({
  outputs,
  cell,
  lineCount,
  onGoTo,
}: {
  outputs: readonly NbOutput[];
  cell: number;
  /** The lines the cell's source has now, so a line from an earlier run can be told from one that still exists. */
  lineCount: number;
  onGoTo(line: number): void;
}) {
  if (outputs.length === 0) return null;
  return (
    <fieldset className="out" aria-label={`Output of cell ${cell}`}>
      {outputs.map((output, index) => {
        const rich = richKind(output);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: outputs have no identity of their own; they only ever append or clear
          <Fragment key={index}>
            <One output={output} cell={cell} lineCount={lineCount} onGoTo={onGoTo} />
            {rich !== undefined && <OutActions kind={rich} />}
            {rich === "figure" && (
              <>
                <Kept />
                <Captured />
              </>
            )}
          </Fragment>
        );
      })}
    </fieldset>
  );
}
