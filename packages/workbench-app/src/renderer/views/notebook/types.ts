import type { Events, Methods } from "@kinquiria/workbench-server/protocol";

export type Notebook = Methods["notebook.read"]["result"]["notebook"];
export type NbCell = Notebook["cells"][number];
export type NbOutput = Events["notebook.output"]["output"];
export type KernelInfo = Methods["notebook.read"]["result"]["kernel"];
export type NotebookFile = Methods["notebook.list"]["result"]["notebooks"][number];

/** One cell as the person has it. `key` is the view's own identity: a cell's `id` is optional in older files. */
export interface Row {
  key: string;
  cell: NbCell;
  /** Its outputs came from a run in this session. */
  ran: boolean;
}

export type Phase = "running" | "ok" | "error" | "cancelled" | "unavailable" | "failed";

/** A cell's latest run, as far as this view knows. */
export interface RunInfo {
  phase: Phase;
  runId?: string;
  received: number;
  message?: string;
  /** The kernel is busy with a cell asked for before this one. */
  waiting?: boolean;
  /** When this run's turn came (`Date.now()`), to say how long it has been going. */
  since?: number;
  /** The cell called `input()` or `getpass()` and waits for an answer. */
  input?: { prompt: string; password: boolean } | undefined;
}

/** Which row a run's outputs belong to: a cell's `id` when it has one, else the view's own key. */
export type CellRef = { readonly id: string } | { readonly key: string };

export const refersTo = (ref: CellRef, row: Row): boolean =>
  "id" in ref ? row.cell.id === ref.id : row.key === ref.key;

export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
export const notebookName = (path: string): string => baseName(path).replace(/\.ipynb$/i, "");
