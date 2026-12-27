/**
 * The agent's door to the results a person kept (ADR-0067 decision 6 as amended): the figures and tables that claims, notes and
 * texts rest on. They are in the application's folder, so no file tool finds them. It only reads.
 */
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface KeptResult {
  /** The id of its reference, `R-…`: what a claim rests on and what a text names. */
  readonly id: string;
  readonly title: string;
  readonly type: "figure" | "table";
  /** What made it, in words. */
  readonly madeBy?: string;
  readonly keptAt: string;
  /** Present when the file is not what was kept. */
  readonly problem?: string;
  /** The result kept later from the same place, when it is not the same. */
  readonly newer?: { readonly id?: string; readonly title: string; readonly keptAt: string };
}
export interface KeptPort {
  list(): Promise<readonly KeptResult[]>;
  /** One result; a table with its cells, as CSV. It throws when there is none with that id. */
  read(id: string): Promise<
    KeptResult & {
      readonly csv?: string;
      /** Rows under the header, and how many of them are in `csv` when it is cut. */
      readonly rows?: number;
      readonly rowsShown?: number;
    }
  >;
}

export const keptTools = (port: KeptPort): readonly NotebookTool[] => [
  {
    name: "kept_results",
    label: "Read the kept figures and tables",
    description:
      "Read the figures and tables the person kept from notebooks, scripts and charts: what claims and texts rest on. Each has an id such as R-4645c63a, the one the evidence of a claim names. Without an id, all of them: what made each, when it was kept, and in newer the one kept later from the same place. With an id, that one, and a table with its cells as CSV: read a table and its newer one to say what changed. They stay as they were kept: no tool changes or deletes one, so say so when you are asked to.",
    parameters: {
      type: "object",
      properties: {
        id: {
          type: "string",
          pattern: "^R-[0-9a-f]{8}$",
          description: "A kept figure or table, for example R-4645c63a",
        },
      },
      additionalProperties: false,
    },
    execute: async (params) =>
      toolResult(
        params.id === undefined
          ? { results: await port.list() }
          : { ...(await port.read(String(params.id))) },
      ),
  },
];
