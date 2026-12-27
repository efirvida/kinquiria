/**
 * The agent's door to the claims of the project (ADR-0014): which there are, what each rests on, and which ones changed under
 * the person since they last checked them. The workbench knows where they are kept; the call names no folder. It only reads:
 * a claim is written, checked and accepted by a person.
 */
import { answer, type NotebookExtensionHost, type NotebookTool } from "./notebook-tools.js";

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
        "Read the claims of this project: the sentences the person holds, each with an id such as C-001. Without an id, every claim with its state and, in lookAgain, what changed under it since a person last checked it (a retracted source, a newer result, a lost passage). With an id, that claim whole: its evidence with the words and the page, its checks, what would show that it is false and where anybody looked for that. A figure or a table it rests on names its file, and newerFile when it was kept again: read both with the read tool to say what changed. Read the claim before you speak of it or write it in a text, and say what stands against it.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", pattern: "^C-\\d+$", description: "A claim, for example C-001" },
        },
        additionalProperties: false,
      },
      execute: async (params) =>
        answer(
          params.id === undefined
            ? { claims: await port.list() }
            : { id: String(params.id), ...(await port.read(String(params.id))) },
        ),
    },
  ];
}

export function claimExtension(
  port: ClaimPort,
): (pi: Pick<NotebookExtensionHost, "registerTool">) => void {
  return (pi) => {
    for (const { name, label, description, parameters, execute } of claimTools(port))
      pi.registerTool({
        name,
        label,
        description,
        parameters,
        executionMode: "sequential",
        defaultActive: true,
        exposure: "direct",
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        async execute(_id, params, signal) {
          signal?.throwIfAborted();
          return execute(params);
        },
      });
  };
}
