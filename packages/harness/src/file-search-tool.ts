/**
 * The agent's search in the text of the project's files, the one that a person has in Files: where a word, a citation key
 * or a label is, without reading whole files for it. It only reads.
 */
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface FileSearch {
  readonly query: string;
  readonly wholeWord: boolean;
  /** Globs or folders, with commas between. */
  readonly only?: string;
  readonly limit: number;
}
export interface FileSearchFound {
  readonly files: readonly {
    readonly path: string;
    readonly hits: readonly { readonly line: number; readonly text: string }[];
  }[];
  readonly truncated: boolean;
}

const MOST_LINES = 60;

export const fileSearchTools = (
  search: (asked: FileSearch) => Promise<FileSearchFound>,
): readonly NotebookTool[] => [
  {
    name: "files_search",
    label: "Search in the files",
    description: `Find where a text is in the project's files: manuscripts, .bib files, scripts, notes and tables. Use it to find a citation key, a label, a name or a phrase, instead of reading whole files. It finds the text as it is written, without regard to capitals, and gives the file and the number of each line, ${MOST_LINES} lines at most. It does not look in the PDFs of the library: that is library_retrieve.`,
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, description: "The text, for example smith2019" },
        only: {
          type: "string",
          minLength: 1,
          description: "Only these files or folders, with commas between: *.tex, *.bib, sections/",
        },
        wholeWord: { type: "boolean", description: "Not inside a longer word" },
      },
      required: ["query"],
      additionalProperties: false,
    },
    execute: async (params) => {
      const { files, truncated } = await search({
        query: String(params.query),
        wholeWord: params.wholeWord === true,
        limit: MOST_LINES,
        ...(params.only === undefined ? {} : { only: String(params.only) }),
      });
      return toolResult({
        files: files.map(({ path, hits }) => ({
          path,
          lines: hits.map(({ line, text }) => `${line}: ${text.trim()}`),
        })),
        ...(truncated
          ? { more: "There are more: search for a longer text, or only in some files." }
          : {}),
      });
    },
  },
];
