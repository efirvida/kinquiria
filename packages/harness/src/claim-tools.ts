/**
 * The agent's door to the claims of the project (ADR-0014): which there are, what each rests on, and which ones changed under
 * the person since they last checked them. The workbench knows where they are kept; the call names no folder. It only reads:
 * a claim is written, checked and accepted by a person.
 */
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface ClaimPort {
  /** Every claim of the project, the drafts too, in one line each. */
  list(): Promise<
    readonly {
      readonly id: string;
      readonly text: string;
      readonly status: string;
      /** What changed under it since a person last checked it, in words. */
      readonly lookAgain?: readonly string[];
    }[]
  >;
  /** One claim with its evidence, its checks and what speaks against it. It throws when there is none with that id. */
  read(id: string): Promise<Readonly<Record<string, unknown>>>;
}

export function claimTools(port: ClaimPort): readonly NotebookTool[] {
  return [
    {
      name: "ledger_claims",
      label: "Read the claims of the project",
      description:
        "Read the claims of this project: the sentences the person holds, each with an id such as C-001. Without an id, every claim with its state and, in lookAgain, what changed under it since a person last checked it (a retracted source, a newer result, a lost passage). With an id, that claim whole: its evidence with the words and the page, its checks, what would show that it is false and where anybody looked for that. A figure or a table it rests on has an id R-…: kept_results reads it, and the newer one when it was kept again. The person sees the claim itself with its checks where you write its show, alone on a line of your answer: write that line instead of copying its sentence. Read the claim before you speak of it or write it in a text, and say what stands against it.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", pattern: "^C-\\d+$", description: "A claim, for example C-001" },
        },
        additionalProperties: false,
      },
      execute: async (params) =>
        toolResult(
          params.id === undefined
            ? {
                claims: (await port.list()).map((claim) => ({ ...claim, show: `[[${claim.id}]]` })),
              }
            : {
                id: String(params.id),
                show: `[[${String(params.id)}]]`,
                ...(await port.read(String(params.id))),
              },
        ),
    },
  ];
}
