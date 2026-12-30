/**
 * The agent's door to the package a person deposits with a study (ADR-0093): what goes in, what it lacks and what the two
 * statements say. It only reads: what is made public, under which licence and who did what are the person's to say.
 */
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface DepositRead {
  readonly parts: readonly {
    readonly id: string;
    readonly goes: boolean;
    readonly files: readonly { readonly path: string; readonly goes: boolean }[];
  }[];
  readonly lacks: readonly object[];
}
/** Files that are named one by one, of each part. */
const MOST = 60;

export const depositTools = <T extends DepositRead>(
  read: () => Promise<T>,
): readonly NotebookTool[] => [
  {
    name: "deposit_package",
    label: "Read the package to deposit",
    description:
      "Read the package of data, code, results and environment that the person deposits with the study (an RO-Crate folder and its .zip): in `parts`, what goes in and what stays out, with `says` when a file has e-mail addresses (mail), a folder of this computer (folder) or something like a password (key), and of an article of the library whether its own text says that it has a Creative Commons licence (licensed: which one and its terms are in the article), anybody can read it (open), or nobody says so (theirs); of the part `references`, how many references the work uses and how many passages its accepted claims quote; in `lacks`, what to look at before it is public (no licence, a script that reads a file that stays out, results that did not come out the same); title, description, licences, people with their CRediT roles; and in `statements` the text on the availability of the data and the one on the contributions of the authors, as they would go in the manuscript. Read it when the person asks about sharing or depositing the data or the code, about reproducing the study from outside, or about those two statements. Tell the person in plain words, never with the names of these fields. Use the words of `statements`; when one is empty, say what the person has to give first, and never make up an address, a DOI, a licence or a role. `made` is the package made last. Only the person changes and makes it, in Analysis, Package to deposit.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => {
      const { parts, ...rest } = await read();
      return toolResult({
        ...rest,
        parts: parts.map((part) => ({
          ...part,
          files: part.files.slice(0, MOST),
          ...(part.files.length > MOST ? { more: part.files.length - MOST } : {}),
        })),
      });
    },
  },
];
