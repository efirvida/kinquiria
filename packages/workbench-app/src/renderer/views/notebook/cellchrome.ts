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

/** A cell the agent wrote and nobody has run: it shows the agent's bar. */
export const agentWaiting = (agent: boolean, cell: NbCell, ran: boolean): boolean =>
  agent && cell.cell_type === "code" && !hasRun(cell, ran);

/**
 * Where an error points in its own cell: the line the traceback names in a frame of the cell
 * (`File "<cell>", line N`, ADR-0044 decision 4; the forms IPython writes are read too). Pure.
 */
const FRAME = /(?:Cell In\[\d+\]|<ipython-input-[^>]*>|<cell[^>]*>)[^\n]*?,? line (\d+)/g;
const ESCAPE = String.fromCharCode(27);
const ANSI = new RegExp(`${ESCAPE}\\[[0-9;]*[A-Za-z]`, "g");

/** The line of the LAST frame of the cell in a traceback (the innermost one the cell owns), or undefined. */
export function cellLine(traceback: readonly string[]): number | undefined {
  const text = traceback.join("\n").replace(ANSI, "");
  let line: number | undefined;
  for (const found of text.matchAll(FRAME)) {
    const n = Number(found[1]);
    line = Number.isSafeInteger(n) && n >= 1 ? n : undefined;
  }
  return line;
}

/** Whether the line an error names is not in the cell any more: it was edited since the run. */
export const gotoBlocked = (line: number | undefined, lineCount: number): boolean =>
  line === undefined || line > lineCount;

/** The package an `import` did not find: the first part of the module's name. One of R's is called `r-` and its name in small letters. */
export function missingModule(ename: string, evalue: string): string | undefined {
  if (ename === "ModuleNotFoundError") return /No module named '([A-Za-z0-9_]+)/.exec(evalue)?.[1];
  const ofR = /there is no package called [‘'"]([A-Za-z][\w.]*)/.exec(evalue)?.[1];
  return ofR === undefined ? undefined : `r-${ofR.toLowerCase()}`;
}

/** The line of the cell that raised, when the traceback names one of the cell's own frames. */
export function failingLine(outputs: readonly NbOutput[]): number | undefined {
  for (const output of outputs) {
    if (output.output_type !== "error") continue;
    const found = cellLine(output.traceback);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * What an error shows under its headline: the traceback without the closing line that repeats the
 * headline (`ename: evalue`), which the headline already says.
 */
export function traceBody(
  ename: string,
  evalue: string,
  traceback: readonly string[],
  colour = false,
): string {
  const headline = `${ename}: ${evalue}`.trim();
  const lines = traceback.join("\n").split("\n");
  const plain = (line: string | undefined) => line?.replace(ANSI, "").trim();
  while (lines.length > 0 && plain(lines[lines.length - 1]) === "") lines.pop();
  if (plain(lines[lines.length - 1]) === headline) lines.pop();
  const body = lines.join("\n");
  // The colour the kernel chose is kept for the view to draw; otherwise the text is plain.
  return colour ? body : body.replace(ANSI, "");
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
