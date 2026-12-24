/**
 * What the agent offers a person to accept or reject (ADR-0035, ADR-0014 decision 5): a note, a new file or a change in a
 * file. Nothing is written until the person accepts, and there is no tool here to accept anything. The port knows the
 * project: a call names no workspace and no folder of records.
 */
import { answer, type NotebookExtensionHost, type NotebookTool } from "./notebook-tools.js";

export interface SuggestedFile {
  readonly path: string;
  /** The whole text of a new file, or the words that change in one that exists. */
  readonly change:
    | { readonly type: "create"; readonly content: string }
    | {
        readonly type: "replace";
        readonly quote: string;
        readonly prefix: string;
        readonly suffix: string;
        readonly replacement: string;
      };
  readonly why: string;
}
export interface SuggestedNote {
  readonly title: string;
  readonly text: string;
  readonly tags: readonly string[];
}

/** Each records the suggestion and answers its id, which is how the conversation shows it. It throws what is to be put right. */
export interface SuggestionPort {
  file(input: SuggestedFile): Promise<{ readonly proposalId: string }>;
  note(input: SuggestedNote): Promise<{ readonly proposalId: string }>;
}

const text = (description: string, maxLength: number) => ({
  type: "string",
  minLength: 1,
  maxLength,
  description,
});
const beside = (side: string) => ({
  type: "string",
  description: `The text right ${side} the quote, when the quote is in the file more than once`,
});

const waiting = async (made: Promise<{ readonly proposalId: string }>) => {
  try {
    const { proposalId } = await made;
    return answer({
      status: "waiting",
      proposalId,
      reason: "The person sees it in this conversation and decides. Do not ask them again.",
    });
  } catch (error) {
    return answer({ status: "refused", reason: (error as Error).message });
  }
};

export function suggestionTools(port: SuggestionPort): readonly NotebookTool[] {
  return [
    {
      name: "file_suggest",
      label: "Suggest a file or a change in one",
      description:
        "Suggest a new text file of the project (give content), or a change in one that exists (give quote and replacement). It writes nothing: the person sees it in the conversation and accepts or rejects it. A manuscript, a notebook and a map have their own tools.",
      parameters: {
        type: "object",
        properties: {
          path: text("Project path of the file, for example analysis/sn_fit.py", 400),
          content: { type: "string", maxLength: 200_000, description: "The text of a new file" },
          quote: text("The words to change, exactly as they are in the file", 20_000),
          prefix: beside("before"),
          suffix: beside("after"),
          replacement: { type: "string", description: "What takes the place of the quote" },
          why: text("One or two plain sentences for the person, in their language", 600),
        },
        required: ["path", "why"],
        additionalProperties: false,
      },
      execute: async (params) => {
        const { path, content, quote, prefix, suffix, replacement, why } = params;
        if ((content === undefined) === (quote === undefined || replacement === undefined))
          return answer({
            status: "refused",
            reason: "Give content for a new file, or quote and replacement for a change.",
          });
        return waiting(
          port.file({
            path: String(path),
            why: String(why),
            change:
              content !== undefined
                ? { type: "create", content: String(content) }
                : {
                    type: "replace",
                    quote: String(quote),
                    prefix: String(prefix ?? ""),
                    suffix: String(suffix ?? ""),
                    replacement: String(replacement),
                  },
          }),
        );
      },
    },
    {
      name: "note_suggest",
      label: "Suggest a note",
      description:
        "Suggest a note for the project: something found that is worth keeping, in the person's language. It writes nothing: the person sees it in the conversation and accepts or rejects it.",
      parameters: {
        type: "object",
        properties: {
          title: text("What the note says, in one line", 200),
          text: text("The note, in Markdown, without the title", 20_000),
          tags: { type: "array", maxItems: 8, items: text("A tag", 60) },
        },
        required: ["title", "text"],
        additionalProperties: false,
      },
      execute: async ({ title, text: words, tags }) =>
        waiting(
          port.note({
            title: String(title),
            text: String(words),
            tags: Array.isArray(tags) ? tags.map(String) : [],
          }),
        ),
    },
  ];
}

export function suggestionExtension(port: SuggestionPort): (pi: NotebookExtensionHost) => void {
  return (pi) => {
    for (const { name, label, description, parameters, execute } of suggestionTools(port))
      pi.registerTool({
        name,
        label,
        description,
        parameters,
        executionMode: "sequential",
        defaultActive: true,
        exposure: "direct",
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
        async execute(_id, params, signal) {
          signal?.throwIfAborted();
          return execute(params);
        },
      });
  };
}
