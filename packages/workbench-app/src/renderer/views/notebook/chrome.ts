import type { NbCell, Row } from "../../outputs/types";

/** A cell the agent wrote, as its metadata says (ADR-0033, decision 2). */
export function isAgentCell(cell: NbCell): boolean {
  const mark = (cell.metadata as Readonly<Record<string, unknown>>).kinquiria;
  return (
    typeof mark === "object" && mark !== null && (mark as { origin?: unknown }).origin === "agent"
  );
}

/** The session in which the agent wrote the cell, if it was recorded (ADR-0033). */
export function agentWroteIn(cell: NbCell): string | undefined {
  const mark = (cell.metadata as Readonly<Record<string, unknown>>).kinquiria;
  const session = isAgentCell(cell) ? (mark as { session?: unknown }).session : undefined;
  return typeof session === "string" ? session : undefined;
}

/** When the agent wrote the cell (ISO), if it was recorded. */
export function agentWroteAt(cell: NbCell): string | undefined {
  const mark = (cell.metadata as Readonly<Record<string, unknown>>).kinquiria;
  const at = isAgentCell(cell) ? (mark as { at?: unknown }).at : undefined;
  return typeof at === "string" ? at : undefined;
}

const isCode = (row: Row): boolean => row.cell.cell_type === "code";
const hasRun = (row: Row): boolean => row.ran || (row.cell as NbCell).execution_count != null;

/** How many cells the agent wrote, and how many of those have not run. */
export function agentCount(rows: readonly Row[]): { written: number; notRun: number } {
  const written = rows.filter((row) => isAgentCell(row.cell));
  return {
    written: written.length,
    notRun: written.filter((row) => isCode(row) && !hasRun(row)).length,
  };
}
