/**
 * What the agent offers a person to accept or reject (ADR-0035, ADR-0014 decision 5): a note, a new file or a change in a
 * file. Nothing is written until the person accepts, and there is no tool here to accept anything. The port knows the
 * project: a call names no workspace and no folder of records.
 */
import type { NotebookExtensionHost, NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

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

/** A note, and the map it goes on. */
export interface SuggestedCard extends SuggestedNote {
  readonly map: string;
  /** The card it is joined to: its id, or its words. */
  readonly to?: string;
  readonly label?: string;
  readonly reference?: string;
  readonly page?: number;
  readonly why: string;
}

/** Each records the suggestion and answers its id, which is how the conversation shows it. It throws what is to be put right. */
export interface SuggestionPort {
  file(input: SuggestedFile): Promise<{ readonly proposalId: string }>;
  note(input: SuggestedNote): Promise<{ readonly proposalId: string }>;
  card(input: SuggestedCard): Promise<{ readonly proposalId: string }>;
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

const DECIDES = "The person sees it in this conversation and decides. Do not ask them again.";
const waiting = async (made: Promise<{ readonly proposalId: string }>, next = DECIDES) => {
  try {
    const { proposalId } = await made;
    return toolResult({
      status: "waiting",
      proposalId,
      reason: next,
    });
  } catch (error) {
    return toolResult({ status: "refused", reason: (error as Error).message });
  }
};

export function suggestionTools(port: SuggestionPort): readonly NotebookTool[] {
  return [
    {
      name: "file_suggest",
      label: "Suggest a file or a change in one",
      description:
        "Suggest a new text file of the project (give content), or a change in one that exists (give quote and replacement). It writes nothing: the person sees it in the conversation and accepts or rejects it. A new LaTeX file is suggested here; a change in one that exists, a notebook and a map have their own tools.",
      parameters: {
        type: "object",
        properties: {
          path: text("Project path of the file, for example analysis/sn_fit.py", 400),
          content: { type: "string", maxLength: 200_000, description: "The text of a new file" },
          quote: text("The words to change, exactly as they are in the file", 20_000),
          prefix: beside("before"),
          suffix: beside("after"),
          replacement: { type: "string", description: "What takes the place of the quote" },
          why: text(
            "One or two plain sentences for the person, in the language of their last message",
            600,
          ),
        },
        required: ["path", "why"],
        additionalProperties: false,
      },
      execute: async (params) => {
        const { path, content, quote, prefix, suffix, replacement, why } = params;
        if ((content === undefined) === (quote === undefined || replacement === undefined))
          return toolResult({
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
          content !== undefined && /\.py$/i.test(String(path))
            ? `${DECIDES} To answer with what it computes, go on now with run_script on this path: the person is asked once, to add it and run it.`
            : undefined,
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
    {
      name: "map_suggest",
      label: "Suggest a card for a map",
      description:
        "Suggest a card for one of the project's maps: a note with one idea, joined to a card that is there. It writes nothing: the person sees it on the map and in the conversation, and accepts or rejects it.",
      parameters: {
        type: "object",
        properties: {
          map: text("Project path of the map, ending in .canvas", 400),
          title: text("What the card says, in one line", 200),
          text: text("The note, in Markdown, short: what it adds and where it is from", 4_000),
          to: text("The card it is joined to: its id, or its words", 200),
          label: text("A few words for the line, for example 'answers'", 60),
          reference: text("The reference it is based on, as library:source", 200),
          page: { type: "integer", minimum: 1, description: "The page of that reference" },
          why: text(
            "One or two plain sentences for the person, in the language of their last message",
            600,
          ),
        },
        required: ["map", "title", "text", "why"],
        additionalProperties: false,
      },
      execute: async ({ map, title, text: words, to, label, reference, page, why }) =>
        waiting(
          port.card({
            map: String(map),
            title: String(title),
            text: String(words),
            tags: [],
            why: String(why),
            ...(to === undefined ? {} : { to: String(to) }),
            ...(label === undefined ? {} : { label: String(label) }),
            ...(reference === undefined ? {} : { reference: String(reference) }),
            ...(typeof page === "number" ? { page } : {}),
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
