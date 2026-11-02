import type { NbCell, NbOutput, Phase } from "./types";

/**
 * What a cell's chrome says, from what the notebook and the session know. Nothing here invents a
 * value: what the server does not record (run number, environment, usage, files) is drawn by the
 * view as not recorded (ADR-0043).
 */

/** The cell's run count as the file holds it. */
export const countOf = (cell: NbCell): number | null =>
  cell.cell_type === "code" ? (cell.execution_count ?? null) : null;

/** An error output is how a notebook records that a cell failed. */
export const hasErrorOutput = (outputs: readonly NbOutput[]): boolean =>
  outputs.some((output) => output.output_type === "error");

/** Whether the cell has run: in this session, or as the file says (a count). */
export const hasRun = (cell: NbCell, ran: boolean): boolean => ran || countOf(cell) !== null;

/** How a cell's run ended, for the words and the colour: the session's run first, else what the file shows. */
export type Outcome = "running" | "ok" | "fail" | "stopped" | "none";

export function outcomeOf(
  cell: NbCell,
  ran: boolean,
  outputs: readonly NbOutput[],
  phase: Phase | undefined,
): Outcome {
  if (phase === "running") return "running";
  if (phase === "ok") return "ok";
  if (phase === "error") return "fail";
  if (phase === "cancelled" || phase === "unavailable" || phase === "failed") return "stopped";
  if (!hasRun(cell, ran)) return "none";
  return hasErrorOutput(outputs) ? "fail" : "ok";
}

/** The region's accessible name: the mockup's (`Code cell, run 2, selected`). */
export function cellLabel(input: {
  kind: "code" | "markdown" | "raw";
  agent: boolean;
  count: number | null;
  ran: boolean;
  outcome: Outcome;
  selected: boolean;
}): string {
  const { kind, count, ran, outcome } = input;
  let label: string;
  if (kind === "markdown") label = "Markdown cell";
  else if (kind === "raw") label = "Raw cell";
  else {
    const run =
      count !== null
        ? `run ${count}`
        : ran || outcome !== "none"
          ? "run, number not recorded"
          : "not run";
    label = input.agent ? `Code cell written by the agent, ${run}` : `Code cell, ${run}`;
    if (outcome === "fail") label += ", failed";
  }
  return input.selected ? `${label}, selected` : label;
}

/** A cell the agent wrote and nobody has run: it shows the agent's bar. */
export const agentWaiting = (agent: boolean, cell: NbCell, ran: boolean): boolean =>
  agent && cell.cell_type === "code" && !hasRun(cell, ran);

const LINE = /(?:Cell In\[\d+\]|<ipython-input-[^>]*>|<cell[^>]*>)[^\n]*?,? line (\d+)/;
const ESCAPE = String.fromCharCode(27);
const ANSI = new RegExp(`${ESCAPE}\\[[0-9;]*[A-Za-z]`, "g");

/** The line of the cell that raised, when the traceback names one of the cell's own frames. */
export function failingLine(outputs: readonly NbOutput[]): number | undefined {
  for (const output of outputs) {
    if (output.output_type !== "error") continue;
    const text = output.traceback.join("\n").replace(ANSI, "");
    const found = LINE.exec(text);
    if (found?.[1] !== undefined) return Number(found[1]);
  }
  return undefined;
}

/** The kind of output a person can make a note or a reference from. */
export type Rich = "figure" | "table";

const joined = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : Array.isArray(value) && value.every((part) => typeof part === "string")
      ? value.join("")
      : undefined;

/** A figure is an image; a table is HTML that holds one. What an output is does not change how it is shown. */
export function richKind(output: NbOutput): Rich | undefined {
  if (output.output_type !== "execute_result" && output.output_type !== "display_data")
    return undefined;
  const data = output.data as Readonly<Record<string, unknown>>;
  if (data["image/png"] !== undefined || data["image/svg+xml"] !== undefined) return "figure";
  const html = joined(data["text/html"]);
  return html !== undefined && /<table[\s>]/i.test(html) ? "table" : undefined;
}
