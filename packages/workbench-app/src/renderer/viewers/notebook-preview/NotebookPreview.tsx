import { useLingui } from "@lingui/react/macro";
import { MarkdownText } from "../../ui/Markdown";
import { baseName } from "../../ui/paths";
import { traceBody } from "../../views/notebook/cellchrome";
import { Bundle } from "../../views/notebook/Outputs";
import type { NbCell, NbOutput, Notebook } from "../../views/notebook/types";
import { lookMenu } from "../shared/fileMenu";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";

const joined = (text: unknown): string =>
  Array.isArray(text) ? text.join("") : typeof text === "string" ? text : "";

function Output({ output, cell }: { output: NbOutput; cell: number }) {
  if (output.output_type === "stream") return <div className="out">{joined(output.text)}</div>;
  if (output.output_type === "error")
    return (
      <div className="out">{traceBody(output.ename, output.evalue, output.traceback, true)}</div>
    );
  const text = joined(output.data["text/plain"]);
  const plain = Object.keys(output.data).every((kind) => kind === "text/plain");
  return <div className="out">{plain ? text : <Bundle data={output.data} cell={cell} />}</div>;
}

function Cell({ cell, at }: { cell: NbCell; at: number }) {
  const source = joined(cell.source);
  if (cell.cell_type === "markdown")
    return (
      <div className="nb-text">
        <MarkdownText text={source} plain page math />
      </div>
    );
  return (
    <>
      {source !== "" && <pre>{source}</pre>}
      {cell.cell_type === "code" &&
        ((cell.outputs ?? []) as readonly NbOutput[]).map((output, n) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: outputs have no identity but their place
          <Output key={n} output={output} cell={at + 1} />
        ))}
    </>
  );
}

/** A notebook to read: its text, its code and what the last run left. It is edited and run in Analysis (ADR-0060 §4a). */
export default function NotebookPreview({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const name = baseName(document.path);
  useContribution(host, { menu: lookMenu(host) }, "");
  const { content } = document.read;
  const notebook =
    content !== undefined && "json" in content ? (content.json as Notebook) : undefined;
  const problem = document.read.format === "ipynb" ? document.read.facts.problem : undefined;
  if (notebook === undefined || problem !== undefined)
    return (
      <div className="fx-empty">
        <h2>{t`This notebook cannot be shown`}</h2>
        <p>{problem ?? document.read.limit?.reason}</p>
      </div>
    );
  const label = t`${name}, read only`;
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the scroll area on the div
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
    <div className="stage-doc" tabIndex={0} aria-label={label}>
      <div className="nb-read">
        {notebook.cells.map((cell, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: cells of older files have no id
          <Cell key={at} cell={cell} at={at} />
        ))}
      </div>
    </div>
  );
}
