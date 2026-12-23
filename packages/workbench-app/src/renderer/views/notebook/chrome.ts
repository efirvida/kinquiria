import type { KernelInfo, NbCell, Notebook, Row } from "./types";

/** A cell the agent wrote, as its metadata says (ADR-0033, decision 2). */
export function isAgentCell(cell: NbCell): boolean {
  const mark = (cell.metadata as Readonly<Record<string, unknown>>).kinquiria;
  return (
    typeof mark === "object" && mark !== null && (mark as { origin?: unknown }).origin === "agent"
  );
}

const isCode = (row: Row): boolean => row.cell.cell_type === "code";
const hasRun = (row: Row): boolean => row.ran || (row.cell as NbCell).execution_count != null;

/**
 * "3 of 4 code cells run": the code cells that have run, among the code cells. A cell whose run
 * ended in this session (`finishedHere`) counts even when it printed nothing and so left no mark in the file.
 */
export function runCount(
  rows: readonly Row[],
  finishedHere: (row: Row) => boolean = () => false,
): { run: number; code: number } {
  const code = rows.filter(isCode);
  return { run: code.filter((row) => hasRun(row) || finishedHere(row)).length, code: code.length };
}

/** How many cells the agent wrote, and how many of those have not run. */
export function agentCount(rows: readonly Row[]): { written: number; notRun: number } {
  const written = rows.filter((row) => isAgentCell(row.cell));
  return {
    written: written.length,
    notRun: written.filter((row) => isCode(row) && !hasRun(row)).length,
  };
}

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

export type KernelState = "idle" | "running" | "none";

/** `undefined` while the notebook has not been read. */
export function kernelState(
  kernel: KernelInfo | undefined,
  running: boolean,
): KernelState | undefined {
  if (kernel === undefined) return undefined;
  if (!kernel.available) return "none";
  return running ? "running" : "idle";
}

/** The kernel in one line, for the toolbar chip and the status bar's title. */
export function kernelLine(kernel: KernelInfo | undefined, running: boolean): string | undefined {
  const state = kernelState(kernel, running);
  if (state === undefined || kernel === undefined) return undefined;
  return state === "none"
    ? `No kernel: ${kernel.reason ?? "none is attached"}`
    : `Kernel: ${kernel.language ?? "unknown language"} · ${state}`;
}
