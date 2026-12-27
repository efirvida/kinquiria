/**
 * The agent's door to what the columns of a table are (ADR-0097): it reads what the person said and, when they allow it, writes
 * what they left unsaid.
 */
import { unitOf } from "@kinquiria/formats";
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface ColumnSaid {
  readonly name: string;
  readonly what?: string;
  readonly unit?: string;
}
export interface ColumnsPort {
  /** Every column the table has now, in its order. */
  readonly read: (path: string) => Promise<readonly ColumnSaid[]>;
  readonly describe: (
    path: string,
    columns: readonly { name: string; what: string; unit: string }[],
  ) => Promise<void>;
}

const PATH = {
  type: "string",
  minLength: 1,
  description: "The table, by its path in the project: data/coupons.csv",
} as const;

export const columnTools = (port: ColumnsPort): readonly NotebookTool[] => [
  {
    name: "table_columns",
    label: "Read what the columns of a table are",
    description:
      "Read what each column of a .csv or .tsv of the project is, and its unit, as the person said it. Read it before you analyse a table, convert a unit, name an axis or write a number of it. A column without `what` was not described, and one without `unit` has no unit that anybody said: do not state one as known. Ask the person, or say that you read it from its name. `unitInName` is only what the name of the column says.",
    parameters: {
      type: "object",
      properties: { path: PATH },
      required: ["path"],
      additionalProperties: false,
    },
    execute: async (params) => {
      const columns = (await port.read(String(params.path))).map((one) => {
        const unitInName = unitOf(one.name);
        return one.unit !== undefined || unitInName === undefined ? one : { ...one, unitInName };
      });
      const said = columns.filter(({ what }) => what !== undefined).length;
      return toolResult({
        status: said === 0 ? "not_described" : said < columns.length ? "partly" : "described",
        columns,
      });
    },
  },
  {
    name: "table_describe",
    label: "Say what the columns of a table are",
    writes: true,
    description:
      "Write what columns of a table are, and their unit, for the columns you give. The person is asked first and sees every sentence. Use it when they ask you to describe a table. what: one short sentence in the language the person writes in: what was measured or noted, and what its values mean when they are codes. unit: as it is written after a number (MPa, °C, g/cm³); empty when the column has none or you do not know it. Write only what a source says: the person, a protocol, the code that made the table, the file it came from. What you only read from the name of the column you leave out, and you tell the person which ones they have to say. What they wrote before is replaced only for a column you give.",
    parameters: {
      type: "object",
      properties: {
        path: PATH,
        columns: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: {
            type: "object",
            properties: {
              name: { type: "string", minLength: 1, description: "As the table writes it" },
              what: { type: "string", minLength: 1, maxLength: 400 },
              unit: { type: "string", maxLength: 40 },
            },
            required: ["name", "what", "unit"],
            additionalProperties: false,
          },
        },
      },
      required: ["path", "columns"],
      additionalProperties: false,
    },
    execute: async (params, context) => {
      const { path, columns } = params as unknown as {
        path: string;
        columns: { name: string; what: string; unit: string }[];
      };
      const before = new Map((await port.read(path)).map((one) => [one.name, one]));
      const unknown = columns.filter(({ name }) => !before.has(name)).map(({ name }) => name);
      if (unknown.length > 0)
        return toolResult({ status: "unknown_columns", unknown, has: [...before.keys()] });
      if (!context?.ui?.hasUI)
        return toolResult({ status: "unavailable", reason: "nobody to ask" });
      const line = ({ name, what, unit }: ColumnSaid) =>
        `${name}${unit ? ` (${unit})` : ""}: ${what ?? "–"}`;
      const allowed = await context.ui.confirm(
        `May the agent say what these columns of ${path} are?`,
        columns
          .flatMap((one) => {
            const was = before.get(one.name);
            return was?.what === undefined && was?.unit === undefined
              ? [line(one)]
              : [line(one), `  before: ${line(was)}`];
          })
          .join("\n"),
      );
      if (allowed !== true) return toolResult({ status: "declined" });
      await port.describe(path, columns);
      return toolResult({
        status: "written",
        left: [...before.values()]
          .filter(
            ({ name, what }) => what === undefined && !columns.some((one) => one.name === name),
          )
          .map(({ name }) => name),
      });
    },
  },
];
