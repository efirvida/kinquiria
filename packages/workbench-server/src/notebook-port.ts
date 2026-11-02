/**
 * The agent's notebook port over the notebook service (feature `agent-notebook-tools`, S3).
 *
 * The tools speak {@link NotebookPort}; the workbench owns the protocol and, with it, the kernel and
 * the file. This adapter is the only place that translates one into the other, so the tools never
 * learn a protocol shape and the protocol never learns a tool shape.
 *
 * An edit is a read-modify-write bound to the revision the caller read: read the notebook, refuse if
 * the file moved underneath, replace exactly one cell's source, save under that revision. Nothing
 * else in the notebook changes — not the cell type, not the outputs, not the neighbours.
 */
import type {
  NotebookAddress,
  NotebookCellEdit,
  NotebookCellView,
  NotebookPort,
  NotebookRead,
  NotebookRun,
  NotebookSummary,
} from "@kinquiria/harness";
import { domainAsync, InvalidParams, MethodError } from "./errors.js";
import { type NbCell, sourceText } from "./ipynb.js";
import type { createNotebookService } from "./notebook.js";

type Service = ReturnType<typeof createNotebookService>;

const cellView = (cell: NbCell, index: number): NotebookCellView => ({
  index,
  ...(cell.id === undefined ? {} : { id: cell.id }),
  type: cell.cell_type,
  source: sourceText(cell),
  ...(cell.cell_type === "code"
    ? { executionCount: cell.execution_count, outputs: cell.outputs.length }
    : {}),
});

/** The cell position an address names, or a refusal that says which address was wrong. */
function positionOf(cells: readonly NbCell[], address: NotebookAddress): number {
  if ("cellId" in address) {
    const index = cells.findIndex((cell) => cell.id === address.cellId);
    if (index < 0) throw new MethodError("not_found", "no such cell");
    return index;
  }
  const { cellIndex } = address;
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= cells.length)
    throw new MethodError(
      "not_found",
      `no cell at index ${cellIndex}: the notebook has ${cells.length} cells`,
    );
  return cellIndex;
}

export function createNotebookPort(service: Service): NotebookPort {
  return {
    list: async (): Promise<readonly NotebookSummary[]> => service.list(),
    read: async (path: string): Promise<NotebookRead> => {
      const answer = await service.read({ path });
      return {
        path,
        revision: answer.revision,
        cells: answer.notebook.cells.map(cellView),
        kernel: answer.kernel,
      };
    },
    run: async (input): Promise<NotebookRun> => service.run(input),
    save: (input: {
      readonly path: string;
      readonly cells: readonly NotebookCellEdit[];
      readonly baseRevision: string;
    }) =>
      domainAsync(async () => {
        if (input.cells.length !== 1)
          throw new InvalidParams("one cell per call, no more and no fewer");
        const [edit] = input.cells;
        if (edit === undefined) throw new InvalidParams("one cell per call");
        const current = await service.read({ path: input.path });
        if (current.revision !== input.baseRevision)
          throw new MethodError("conflict", "the file changed since it was read", {
            revision: current.revision,
          });
        const position = positionOf(current.notebook.cells, edit.address);
        const cells = current.notebook.cells.map((cell, index) =>
          index === position ? { ...cell, source: edit.source } : cell,
        );
        return service.save({
          path: input.path,
          notebook: { ...current.notebook, cells },
          baseRevision: current.revision,
        });
      }),
  };
}
