import { Fragment, type ReactNode } from "react";
import { Icon } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import { Equation } from "../../ui/Math";
import { latexSource } from "../../ui/math-tree";
import { unavailableBecause } from "../../ui/Unavailable";
import { type AnsiSpan, ansiSpans } from "./ansi";
import { failingLine, gotoBlocked, richKind, traceBody } from "./cellchrome";
import { notAvailable, notBuilt } from "./controls";
import { fileKind, fileSize, type Keeping, type KeptArtifact, shortHash } from "./keeping";
import { settleText } from "./outputflow";
import { MAX_ROWS, type TableData, tableOf } from "./table";
import type { NbOutput } from "./types";

const joined = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : Array.isArray(value) && value.every((part) => typeof part === "string")
      ? value.join("")
      : undefined;

/** Text with the colour the kernel gave it: spans with classes, never markup. */
function Ansi({ text }: { text: string }) {
  const spans: AnsiSpan[] = ansiSpans(text);
  return (
    <>
      {spans.map((span, at) =>
        span.classes.length === 0 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: spans have no identity but their place
          <Fragment key={at}>{span.text}</Fragment>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: as above
          <span key={at} className={span.classes.join(" ")}>
            {span.text}
          </span>
        ),
      )}
    </>
  );
}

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
export function Bundle({ data, cell }: { data: Readonly<Record<string, unknown>>; cell: number }) {
  const table = richKind({ output_type: "display_data", data, metadata: {} }) === "table";
  const rows = table ? tableOf(joined(data["text/html"]) ?? "") : undefined;
  if (rows !== undefined) return <Table data={rows} cell={cell} />;
  const png = joined(data["image/png"])?.replace(/\s+/g, "");
  const text = joined(data["text/plain"]);
  const html = joined(data["text/html"]);
  // An SVG is drawn as an image, so nothing in it runs.
  const svg = joined(data["image/svg+xml"]);
  if (svg !== undefined)
    return (
      <figure className="plot">
        <img
          className="nb-image"
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
          alt={text ?? "Output image"}
        />
      </figure>
    );
  const markdown = joined(data["text/markdown"]);
  if (markdown !== undefined)
    return (
      <div className="out-md">
        <MarkdownText text={markdown} math />
      </div>
    );
  const latex = joined(data["text/latex"]);
  if (latex !== undefined && png === undefined) {
    const { src, display } = latexSource(latex);
    return (
      <div className="out-md">
        {display ? (
          <Equation src={src} display />
        ) : (
          <p>
            <Equation src={src} />
          </p>
        )}
      </div>
    );
  }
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
          <pre className="out-text nb-stderr">
            <Ansi text={settleText(joined(output.text) ?? "")} />
          </pre>
        </>
      ) : (
        <pre className="out-text">
          <Ansi text={settleText(joined(output.text) ?? "")} />
        </pre>
      );
    case "error": {
      const line = failingLine([output]);
      const blocked = gotoBlocked(line, lineCount);
      return (
        <>
          <pre className="out-text is-error nb-error">
            {`${output.ename}: ${output.evalue}`}
            {line === undefined ? "" : `\n  at cell line ${line}`}
            <Ansi text={`\n\n${traceBody(output.ename, output.evalue, output.traceback, true)}`} />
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

/**
 * A note and a reference made from a figure or a table output (notebook-note-artifact.html). A reference is a
 * note with no words anchored on the kept artifact (ADR-0063), so it needs the output kept first.
 */
function OutActions({
  kind,
  kept,
  onNote,
  onReference,
}: {
  kind: "figure" | "table";
  kept: boolean;
  onNote(): void;
  onReference(): void;
}) {
  return (
    <fieldset className="out-actions" aria-label={`Actions for this ${kind} output`}>
      <button
        className="btn btn-sm"
        type="button"
        aria-label={`Make a note from this ${kind}`}
        title={`Make a note from this ${kind}`}
        onClick={onNote}
      >
        <Icon name="pencil" />
        Make a note
      </button>
      <button
        className="btn btn-sm"
        type="button"
        aria-label={`Make a reference from this ${kind}`}
        {...(kept
          ? { title: `Make a reference from this ${kind}` }
          : notBuilt("a reference from an output needs the output kept as an artifact first"))}
        onClick={() => {
          if (kept) onReference();
        }}
      >
        <Icon name="book-open" />
        Make a reference
      </button>
    </fieldset>
  );
}

/** An output kept as a file: its name, its content hash, the run that made it and whether the file is still what it was. */
function Kept({ artifact, notebook }: { artifact: KeptArtifact; notebook: string | undefined }) {
  return (
    <fieldset className="kept" aria-label={`Kept as artifact: ${artifact.file}`}>
      <span className="kept-label">
        <Icon name="pin" />
        Kept as artifact
      </span>
      <code className="kept-name">{artifact.file}</code>
      <code className="captured-hash" title="Content hash, first 8 characters">
        {shortHash(artifact.hash)}
      </code>
      <span
        className="run-badge"
        title={`Run of ${notebook ?? "the notebook"}, cell ${artifact.cellIndex + 1}`}
      >
        <Icon name="cpu" />
        <span className="env">{artifact.environment ?? "environment not recorded"}</span>
        {artifact.lockDigest !== undefined && <span className="digest">{artifact.lockDigest}</span>}
      </span>
      {!artifact.intact && (
        <span className="tag" title="The file no longer has the bytes it was kept with">
          changed since kept
        </span>
      )}
      <span className="kept-used" title={unavailableBecause("claims are not recorded here")}>
        Used by claim: not recorded
      </span>
    </fieldset>
  );
}

/** The figures and tables of this cell's run, each with a Keep as artifact: captured with the run, in the ledger of nothing. */
function Captured({ keeping, cell }: { keeping: Keeping; cell: number }) {
  const rows = keeping.candidates;
  if (rows.length === 0) return null;
  return (
    <fieldset className="captured" aria-label="Outputs captured with this run">
      <p className="captured-note meta">
        Outputs are captured with the run. Nothing is in the ledger until you keep it.
      </p>
      {rows.map((row) => (
        <div className="captured-row" key={`${row.cellIndex}-${row.output}`}>
          <Icon name="file" />
          <code className="captured-name">{row.file}</code>
          <span className="captured-kind">{fileKind(row)}</span>
          <span className="captured-size tnum">{fileSize(row.bytes)}</span>
          <code className="captured-hash" title="Content hash, first 8 characters">
            {shortHash(row.hash)}
          </code>
          <button
            className="btn btn-sm"
            type="button"
            aria-label={`Keep as artifact: ${row.file}`}
            {...(keeping.blocked === undefined
              ? { title: `Keep ${row.file} of cell ${cell} as an artifact` }
              : notAvailable(keeping.blocked))}
            disabled={keeping.keeping !== undefined}
            onClick={() => {
              if (keeping.blocked === undefined) keeping.onKeep(row.output);
            }}
          >
            <Icon name="pin" />
            Keep as artifact
          </button>
        </div>
      ))}
    </fieldset>
  );
}

/** A cell's outputs. Nothing here is ever inserted as markup: text is text and an image is an `<img>`. */
export function Outputs({
  outputs,
  cell,
  notebook,
  keeping,
  onNote,
  onReference,
  beforeKept,
  afterKept,
  lineCount,
  onGoTo,
  asking,
}: {
  /** The field for what a running cell asked with `input()`, after its outputs. */
  asking?: ReactNode;
  outputs: readonly NbOutput[];
  cell: number;
  /** The shown notebook's path, for the run badge of what is kept. */
  notebook: string | undefined;
  keeping: Keeping | undefined;
  /** A note is to be made from the output at this place. */
  onNote(output: number): void;
  /** A reference is to be made from the kept output at this place. */
  onReference(output: number): void;
  /** What follows an output's actions (a note being made from it, the line saying it was made), as the mockup orders it. */
  beforeKept?(output: number): ReactNode;
  /** What follows what is kept of an output (a reference being made from it, the line saying it was made). */
  afterKept?(output: number): ReactNode;
  /** The lines the cell's source has now, so a line from an earlier run can be told from one that still exists. */
  lineCount: number;
  onGoTo(line: number): void;
}) {
  if (outputs.length === 0 && asking === undefined) return null;
  return (
    <fieldset className="out" aria-label={`Output of cell ${cell}`}>
      {outputs.map((output, index) => {
        const rich = richKind(output);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: outputs have no identity of their own; they only ever append or clear
          <Fragment key={index}>
            <One output={output} cell={cell} lineCount={lineCount} onGoTo={onGoTo} />
            {rich !== undefined && (
              <OutActions
                kind={rich}
                kept={
                  keeping?.kept.some(
                    (artifact) => artifact.cellIndex === cell - 1 && artifact.output === index,
                  ) === true
                }
                onNote={() => onNote(index)}
                onReference={() => onReference(index)}
              />
            )}
            {beforeKept?.(index)}
            {keeping?.kept
              .filter((artifact) => artifact.cellIndex === cell - 1 && artifact.output === index)
              .map((artifact) => (
                <Kept key={artifact.file} artifact={artifact} notebook={notebook} />
              ))}
            {afterKept?.(index)}
            {keeping?.justKept?.output === index && (
              <p className="saved-line" role="status">
                <Icon name="check-circle" />
                <span>
                  Kept <code>{keeping.justKept.file}</code> as an artifact.
                </span>
              </p>
            )}
          </Fragment>
        );
      })}
      {asking}
      {keeping !== undefined && <Captured keeping={keeping} cell={cell} />}
    </fieldset>
  );
}
