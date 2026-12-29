import { settleText } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode } from "react";
import { HREF } from "../route";
import { AgentButton } from "../ui/AgentModel";
import { size } from "../ui/file-size";
import { Icon } from "../ui/Icon";
import { MarkdownText } from "../ui/Markdown";
import { Equation } from "../ui/Math";
import { latexSource } from "../ui/math-tree";
import { goAdd } from "../ui/wanted-package";
import { type AnsiSpan, ansiSpans } from "./ansi";
import { failingLine, gotoBlocked, missingModule, richKind, traceBody } from "./cellchrome";
import { joined } from "./cells";
import { Figure, imageOf } from "./Figure";
import { HtmlOutput } from "./HtmlOutput";
import { type Keeping, keptState } from "./keeping";
import { longText } from "./longtext";
import { MAX_ROWS, type TableData, tableOf } from "./table";
import type { NbOutput } from "./types";

/** Text with the colour the kernel gave it: spans with classes, never markup. */
export function Ansi({ text }: { text: string }) {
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

/** A DataFrame's table as the mockup draws it: column headers, a row header, numbers to the right. */
function Table({ data, cell }: { data: TableData; cell: number }) {
  const { t } = useLingui();
  const total = data.rows.length;
  const shown = data.rows.slice(0, MAX_ROWS);
  // Headers are one column wider than the cells when the rows carry a header of their own.
  const offset = data.rows.some((row) => row.header !== undefined) ? 1 : 0;
  return (
    <>
      <div className="out-wide">
        <table className="out-table" aria-label={t`Table of cell ${cell}`}>
          <thead>
            <tr>
              {data.head.map((name, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: columns have no identity but their place
                <th key={at} scope="col" className={data.numeric[at - offset] ? "r" : undefined}>
                  {name === "" && at < offset ? (
                    <span className="sr-only">
                      <Trans>Row</Trans>
                    </span>
                  ) : (
                    name
                  )}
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
      </div>
      {total > MAX_ROWS && (
        <p className="meta">
          <Trans>
            The first {MAX_ROWS} of {total} rows are shown.
          </Trans>
        </p>
      )}
    </>
  );
}

/** What a result or a display holds, in the order a notebook prefers: a table, a drawing, formatted text, a page of its own, an image, text. */
export function Bundle({
  data,
  metadata,
  cell,
  scroll = false,
}: {
  data: Readonly<Record<string, unknown>>;
  /** What the output says of itself, as nbformat keeps it. */
  metadata?: unknown;
  cell: number;
  scroll?: boolean;
}) {
  const { t } = useLingui();
  const table = richKind({ output_type: "display_data", data, metadata: {} }) === "table";
  const html = joined(data["text/html"]);
  // A page with code of its own is more than the table it may hold.
  const rows = table && !/<script[\s>]/i.test(html ?? "") ? tableOf(html ?? "") : undefined;
  if (rows !== undefined) return <Table data={rows} cell={cell} />;
  const text = joined(data["text/plain"]);
  const image = imageOf(data);
  // An SVG comes before the text, a PNG after what is written as text: the order a notebook shows them in.
  const figure = image !== undefined && (
    <Figure src={image} metadata={metadata} alt={text ?? t`Figure of cell ${cell}`} />
  );
  if (figure !== false && data["image/svg+xml"] !== undefined) return figure;
  const markdown = joined(data["text/markdown"]);
  if (markdown !== undefined)
    return (
      <div className="out-md">
        <MarkdownText text={markdown} math />
      </div>
    );
  // Another page is another frame, so nothing of the last one stays.
  if (html !== undefined) return <HtmlOutput key={html} html={html} cell={cell} />;
  const latex = joined(data["text/latex"]);
  if (latex !== undefined && figure === false) {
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
  if (figure !== false) return figure;
  // Data shown as data (`IPython.display.JSON`): its text is only the name of the object.
  const json = data["application/json"];
  if (json !== undefined)
    return <TextOutput text={JSON.stringify(json, null, 2)} cell={cell} scroll={scroll} />;
  if (text !== undefined) return <TextOutput text={text} cell={cell} scroll={scroll} />;
  const kinds = Object.keys(data).join(", ");
  return (
    <p className="meta">
      {kinds === ""
        ? t`This output is empty.`
        : t`This output is of a kind that is not shown here (${kinds}).`}
    </p>
  );
}

/** Text of a cell, with the colour the kernel gave it; a long one scrolls in its own box (Shift+O). */
function TextOutput({
  text,
  cell,
  scroll,
  error = false,
}: {
  text: string;
  cell: number;
  scroll: boolean;
  /** What the cell wrote as a warning (stderr). */
  error?: boolean;
}) {
  const { t, i18n } = useLingui();
  const shown = longText(text);
  const box = shown.long && scroll;
  const more = shown.more;
  const count = i18n.number(more);
  const limit = shown.cut === undefined ? "" : size(shown.cut.limit);
  const lost = shown.cut === undefined ? "" : size(shown.cut.bytes);
  const words = [
    ...(box ? [more === 1 ? t`1 more line.` : t`${count} more lines.`] : []),
    ...(shown.cut === undefined
      ? []
      : [t`The output reached ${limit}, so ${lost} at its end were not kept.`]),
  ];
  return (
    <>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names these texts (notebook-output.html) */}
      <pre
        className={`out-text${error ? " nb-stderr" : ""}${box ? " out-long" : ""}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls must be reachable by keyboard
        tabIndex={box ? 0 : undefined}
        aria-label={error ? t`Warning` : box ? t`Long output of cell ${cell}` : undefined}
      >
        <Ansi text={shown.text} />
      </pre>
      {words.length > 0 && <p className="meta">{words.join(" ")}</p>}
    </>
  );
}

/** An error of a cell or of a script: what went wrong and where, and what can be done about it. */
/** What code printed or showed, with nothing to do on it. */
export function PrintedOutput({ output }: { output: Exclude<NbOutput, { output_type: "error" }> }) {
  const stream = output.output_type === "stream";
  const text = stream
    ? settleText(joined(output.text) ?? "")
    : imageOf(output.data) === undefined
      ? joined(output.data["text/plain"])
      : undefined;
  if (text !== undefined)
    return (
      <pre className={stream && output.name === "stderr" ? "nb-stderr" : undefined}>
        <Ansi text={longText(text).text.replace(/\n$/, "")} />
      </pre>
    );
  if (stream) return null;
  return (
    <div className="an-error">
      <Bundle data={output.data} metadata={output.metadata} cell={0} />
    </div>
  );
}

export function ErrorOutput({
  output,
  line,
  where,
  blocked,
  environment,
  onGoTo,
  onFix,
}: {
  output: Extract<NbOutput, { output_type: "error" }>;
  /** The line of the person's own code that raised, when the traceback names one. */
  line: number | undefined;
  /** That line in words, under the headline. */
  where: string | undefined;
  /** Why the line cannot be shown any more, in words. */
  blocked: string | undefined;
  environment: string | undefined;
  onGoTo(line: number): void;
  /** Without it, there is no agent to ask here. */
  onFix: (() => void) | undefined;
}) {
  const missing = missingModule(output.ename, output.evalue);
  return (
    <>
      <pre className="out-text is-error">
        {`${output.ename}: ${output.evalue}`}
        {where === undefined ? "" : `\n  ${where}`}
      </pre>
      <div className="error-actions">
        {missing !== undefined && environment !== undefined && (
          <a className="btn btn-sm" href={HREF.environments} onClick={() => goAdd(missing)}>
            <Icon name="plus" />
            <Trans>
              Add {missing} to {environment}…
            </Trans>
          </a>
        )}
        {line !== undefined && (
          <button
            className={`btn btn-sm${missing === undefined ? "" : " btn-ghost"}`}
            type="button"
            disabled={blocked !== undefined}
            title={blocked}
            onClick={() => onGoTo(line)}
          >
            <Icon name="corner-down" />
            <Trans>Go to line {line}</Trans>
          </button>
        )}
        {missing === undefined && onFix !== undefined && (
          <AgentButton className="btn btn-sm btn-ghost btn-ask" onClick={onFix}>
            <Icon name="sparkle" />
            <Trans>Ask the agent to fix it</Trans>
          </AgentButton>
        )}
      </div>
      <Trace output={output} />
    </>
  );
}

function One({
  output,
  cell,
  lineCount,
  scroll,
  environment,
  onGoTo,
  onFix,
}: {
  output: NbOutput;
  cell: number;
  lineCount: number;
  scroll: boolean;
  environment: string | undefined;
  onGoTo(line: number): void;
  onFix: (() => void) | undefined;
}) {
  const { t } = useLingui();
  switch (output.output_type) {
    case "stream":
      return (
        <TextOutput
          text={settleText(joined(output.text) ?? "")}
          cell={cell}
          scroll={scroll}
          error={output.name === "stderr"}
        />
      );
    case "error": {
      const line = failingLine([output]);
      return (
        <ErrorOutput
          output={output}
          line={line}
          where={line === undefined ? undefined : t`at line ${line} of this cell`}
          blocked={gotoBlocked(line, lineCount) ? t`The cell changed since this run` : undefined}
          environment={environment}
          onGoTo={onGoTo}
          onFix={onFix}
        />
      );
    }
    default:
      return <Bundle data={output.data} metadata={output.metadata} cell={cell} scroll={scroll} />;
  }
}

/** Every step of an error, as Python wrote them: Jupyter shows them all, so they are one press away. */
function Trace({ output }: { output: Extract<NbOutput, { output_type: "error" }> }) {
  const body = traceBody(output.ename, output.evalue, output.traceback, true);
  if (body.trim() === "") return null;
  return (
    <details className="ref-fold">
      <summary>
        <Icon name="chevron-right" size="sm" className="twisty" />
        <span className="label">
          <Trans>Details</Trans>
        </span>
      </summary>
      <pre className="out-text">
        <Ansi text={body} />
      </pre>
    </details>
  );
}

/** The mark of what is kept as a file, with the file's place. */
export const KeptLabel = ({ files }: { files: readonly string[] }) => (
  <span className="kept-label" title={files.join(", ")}>
    <Icon name="pin" />
    <Trans>Kept</Trans>
  </span>
);

/** What a person can do with a figure, a table or any output that can be a file: keep it and write about it. */
function OutActions({
  kind,
  keeping,
  output,
  onNote,
}: {
  kind: "figure" | "table" | undefined;
  keeping: Keeping | undefined;
  output: number;
  onNote(): void;
}) {
  const { t } = useLingui();
  const state = keptState(keeping, output);
  const files = keeping?.kept.filter((item) => item.output === output) ?? [];
  const damaged = files.some((item) => !item.intact);
  const label = <KeptLabel files={files.map((item) => item.file)} />;
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup's markup is a div with role="group" */}
      <div
        className="out-actions"
        role="group"
        aria-label={
          kind === "figure"
            ? t`Actions for this figure`
            : kind === "table"
              ? t`Actions for this table`
              : t`Actions for this output`
        }
      >
        {state === "kept" ? (
          <p className="kept" role="status">
            {label}
            {damaged && (
              <span>
                <Trans>The kept file is not what it was.</Trans>
              </span>
            )}
          </p>
        ) : (
          state === "no" && (
            <button
              className="btn btn-sm"
              type="button"
              disabled={keeping?.busy === true}
              title={t`Keep it to put it in the manuscript, to use it as evidence and to check it again`}
              onClick={() => keeping?.onKeep(output)}
            >
              <Icon name="pin" />
              <Trans>Keep</Trans>
            </button>
          )
        )}
        <button className="btn btn-sm btn-ghost" type="button" onClick={onNote}>
          <Icon name="pencil" />
          <Trans>Make a note</Trans>
        </button>
      </div>
      {state === "changed" && (
        <p className="kept" role="status">
          {label}{" "}
          <span>
            <Trans>The output changed since you kept it.</Trans>
          </span>{" "}
          <button
            className="btn btn-sm"
            type="button"
            disabled={keeping?.busy === true}
            onClick={() => keeping?.onKeep(output)}
          >
            <Trans>Keep this one too</Trans>
          </button>
        </p>
      )}
    </>
  );
}

/** A cell's outputs. Nothing here is ever inserted as markup: text is text, an image is an `<img>` and a page has its own frame. */
export function Outputs({
  outputs,
  cell,
  keeping,
  scroll,
  environment,
  lineCount,
  onNote,
  onGoTo,
  onFix,
  after,
  asking,
}: {
  outputs: readonly NbOutput[];
  /** Its cell, counted from one. */
  cell: number;
  keeping: Keeping | undefined;
  /** Long outputs scroll in their own box (Shift+O). */
  scroll: boolean;
  /** The environment the cells run in, where a missing package would be added. */
  environment: string | undefined;
  /** The lines the cell's source has now, so a line from an earlier run can be told from one that still exists. */
  lineCount: number;
  /** A note is to be made from the output at this place. */
  /** Without it, an output is neither kept nor written about: it is not of the project. */
  onNote: ((output: number) => void) | undefined;
  onGoTo(line: number): void;
  /** The agent is asked to mend the error. */
  onFix: (() => void) | undefined;
  /** What follows an output's actions: the line that says a note was made of it. */
  after?(output: number): ReactNode;
  /** The field for what a running cell asked with `input()`, after its outputs. */
  asking?: ReactNode;
}) {
  const { t } = useLingui();
  if (outputs.length === 0 && asking === undefined) return null;
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the block (notebook.html, `.out`)
    <div className="out" aria-label={t`Output of cell ${cell}`}>
      {outputs.map((output, index) => {
        const kind = richKind(output);
        const candidate = keeping?.candidates.some((item) => item.output === index) === true;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: outputs have no identity of their own; they only ever append or clear
          <div className="out-one" key={index} data-output={index}>
            <One
              output={output}
              cell={cell}
              lineCount={lineCount}
              scroll={scroll}
              environment={environment}
              onGoTo={onGoTo}
              onFix={onFix}
            />
            {onNote !== undefined &&
              (kind !== undefined || candidate || keptState(keeping, index) !== "no") && (
                <OutActions
                  kind={kind}
                  keeping={keeping}
                  output={index}
                  onNote={() => onNote(index)}
                />
              )}
            {after?.(index)}
          </div>
        );
      })}
      {asking}
    </div>
  );
}
