import type { Events, Methods } from "@gentle-science/workbench-server/protocol";

export type Notebook = Methods["notebook.read"]["result"]["notebook"];
export type NbCell = Notebook["cells"][number];
export type NbOutput = Events["notebook.output"]["output"];
export type KernelInfo = Methods["notebook.read"]["result"]["kernel"];
export type NotebookFile = Methods["notebook.list"]["result"][number];

/** One cell as the person has it. `key` is the view's own identity: a cell's `id` is optional in older files. */
export interface Row {
  key: string;
  cell: NbCell;
  /** Its outputs came from a run in this session. */
  ran: boolean;
}

export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
export const notebookName = (path: string): string => baseName(path).replace(/\.ipynb$/i, "");
