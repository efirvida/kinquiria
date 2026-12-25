/**
 * The agent's door to the project's manuscripts (ADR-0034, amendment of 2026-12-24): read one, and suggest a change that a
 * person accepts or rejects. There is no tool that writes a manuscript, and the general file tools refuse one here.
 */
import { createHash } from "node:crypto";
import type { InvariantChange } from "@kinquiria/formats";
import { opensFileEnding } from "./application-folder-guard.js";
import { answer, type NotebookExtensionHost, type NotebookTool } from "./notebook-tools.js";
import { renderVoice, type VoiceText } from "./voice.js";

/** Words that a suggestion has in a row, outside a quotation, as a source of the project's libraries has them. */
export interface RepeatedRun {
  /** The words, as the suggestion has them. */
  readonly words: string;
  readonly count: number;
  readonly source: { readonly id: string; readonly title: string; readonly library: string };
}

/**
 * A suggestion repeats a run of words of a source (ADR-0080 decision 6): it is not recorded and not offered to the person.
 * It goes back to the agent with the source, to be said in other words or quoted.
 */
export class RepeatsSource extends Error {
  readonly runs: readonly RepeatedRun[];
  constructor(runs: readonly RepeatedRun[]) {
    super("the suggestion repeats words of a source");
    this.runs = runs;
  }
}

export interface ManuscriptPort {
  list(): Promise<readonly string[]>;
  /** `voice`: the voice the person saved for this manuscript, or the project's (ADR-0080). */
  read(
    path: string,
  ): Promise<{ readonly path: string; readonly text: string; readonly voice?: VoiceText }>;
  /**
   * Records the suggestion for the person to decide. It throws what the agent has to put right: a quote that is not there,
   * or `RepeatsSource` when the replacement repeats a source.
   */
  suggest(input: {
    readonly path: string;
    readonly quote: string;
    readonly prefix: string;
    readonly suffix: string;
    readonly replacement: string;
    readonly why: string;
    /** Words the person wrote in this conversation; the port refuses any other. */
    readonly asked?: string;
    /** The language the person's words were put into, as a code. */
    readonly language?: string;
  }): Promise<{
    readonly proposalId: string;
    readonly blocked: boolean;
    readonly changes: readonly InvariantChange[];
  }>;
}

const MOST_LINES = 400;

export const MANUSCRIPT_REFUSAL =
  "A manuscript is not written directly: the person decides each change. Use manuscript_suggest for every passage you would change.";

const path = {
  type: "string",
  minLength: 1,
  description: "Project path of a LaTeX file, for example manuscript/main.tex",
};
const lineNumber = (description: string) => ({ type: "integer", minimum: 1, description });

/** `tool_call`: the general file tools do not write a manuscript. */
export function guardManuscriptCall(
  cwd: string,
  toolName: string,
  input: Readonly<Record<string, unknown>>,
): { block: true; reason: string } | undefined {
  if (toolName !== "write" && toolName !== "edit") return undefined;
  return typeof input.path === "string" && opensFileEnding(cwd, input.path, ".tex")
    ? { block: true, reason: MANUSCRIPT_REFUSAL }
    : undefined;
}

export function manuscriptTools(port: ManuscriptPort): readonly NotebookTool[] {
  return [
    {
      name: "manuscript_read",
      label: "Read a manuscript",
      description: `Read a LaTeX file of the project with the number of each line, ${MOST_LINES} lines at most at a time. Without a path, the LaTeX files there are.`,
      parameters: {
        type: "object",
        properties: {
          path,
          from: lineNumber("First line to read; the first of the file when absent"),
          to: lineNumber("Last line to read"),
        },
        additionalProperties: false,
      },
      execute: async (params) => {
        if (params.path === undefined) return answer({ manuscripts: await port.list() });
        const file = await port.read(String(params.path));
        const lines = file.text.split("\n");
        const from = Math.min(Number(params.from ?? 1), lines.length);
        const to = Math.min(Number(params.to ?? lines.length), from + MOST_LINES - 1, lines.length);
        return answer({
          path: file.path,
          lines: lines.length,
          text: lines
            .slice(from - 1, to)
            .map((text, at) => `${from + at}: ${text}`)
            .join("\n"),
          ...(to < lines.length ? { next: to + 1 } : {}),
          // With the start of the text, once: the manner to write this manuscript in.
          ...(file.voice !== undefined && from === 1 ? { voice: renderVoice(file.voice) } : {}),
        });
      },
    },
    {
      name: "manuscript_suggest",
      label: "Suggest a change to a manuscript",
      description:
        "Suggest a change to a LaTeX file of the project. It changes nothing: the person sees the suggestion beside the text and accepts or rejects it. This is the only way to change a manuscript. Make one call for each passage, with the shortest quote that holds the change. A rewording keeps every citation, reference, label, \\kq macro, formula and number as it is; a suggestion that changes one is blocked and cannot be accepted. When reading the manuscript gave a voice, write in that manner for the section: it is manner only, and what is said and how strongly it is said stay as they are. A replacement that repeats eight words in a row of a source of the library, outside a quotation, is not offered: it comes back with that source, to be said in other words or quoted. Only when the person asked for that very change, put their exact words from this conversation in asked.",
      parameters: {
        type: "object",
        properties: {
          path,
          quote: {
            type: "string",
            minLength: 1,
            description:
              "The words to change, exactly as they are in the file, without line numbers. To add something, quote the words beside its place and repeat them in replacement.",
          },
          prefix: {
            type: "string",
            description:
              "The text right before the quote, when the quote is in the file more than once",
          },
          suffix: {
            type: "string",
            description:
              "The text right after the quote, when the quote is in the file more than once",
          },
          replacement: { type: "string", description: "What takes the place of the quote" },
          why: {
            type: "string",
            minLength: 1,
            maxLength: 600,
            description:
              "One or two plain sentences for the person, in their language: what it makes better, and what they should check. Say it when the change makes a statement stronger or weaker.",
          },
          asked: {
            type: "string",
            minLength: 1,
            maxLength: 1000,
            description:
              "The person's exact words that ask for a citation, reference, label, value, formula or number to change",
          },
          language: {
            type: "string",
            pattern: "^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$",
            description:
              "Only when the person asked to put their text in another language: the code of that language, for example en. Then quote the whole paragraph and give the whole paragraph in replacement, with every citation, label, macro and formula as it is. A number of the text keeps its value, written as that language writes it: 1,5 in Spanish is 1.5 in English, and 1.500 is 1,500. Everything else of a number stays: its digits, its unit, its sign. Their own words are kept beside it. The person can turn translation off for the project; then it is refused.",
          },
        },
        required: ["path", "quote", "replacement", "why"],
        additionalProperties: false,
      },
      execute: async (params) => {
        try {
          const { proposalId, blocked, changes } = await port.suggest({
            path: String(params.path),
            quote: String(params.quote),
            prefix: String(params.prefix ?? ""),
            suffix: String(params.suffix ?? ""),
            replacement: String(params.replacement),
            why: String(params.why),
            ...(params.asked === undefined ? {} : { asked: String(params.asked) }),
            ...(params.language === undefined ? {} : { language: String(params.language) }),
          });
          return answer(
            blocked
              ? {
                  status: "blocked",
                  proposalId,
                  reason:
                    "It changes something a rewording must keep, so the person cannot accept it. Suggest it again without that change.",
                  changes,
                }
              : {
                  status: "waiting",
                  proposalId,
                  reason: "The person decides it beside the text.",
                  changes,
                },
          );
        } catch (error) {
          if (error instanceof RepeatsSource)
            return answer({
              status: "repeats_source",
              reason:
                "It repeats words of a source, so the person is not offered it. Say it in other words, or quote it between quotation marks with its citation, and suggest it again.",
              repeats: error.runs,
            });
          return answer({ status: "refused", reason: (error as Error).message });
        }
      },
    },
  ];
}

/**
 * A short hash of what the agent is told about suggesting a change, kept with every suggestion (ADR-0022 decision 7): changed
 * instructions are a new version.
 */
export const MANUSCRIPT_PROMPT_VERSION = createHash("sha256")
  .update(
    JSON.stringify([
      MANUSCRIPT_REFUSAL,
      manuscriptTools({} as ManuscriptPort).map(({ name, description, parameters }) => [
        name,
        description,
        parameters,
      ]),
    ]),
  )
  .digest("hex")
  .slice(0, 8);

interface ManuscriptExtensionHost extends NotebookExtensionHost {
  on(
    event: "tool_call",
    handler: (
      event: { toolName: string; input?: Record<string, unknown> },
      context: { cwd: string },
    ) => { block: true; reason: string } | undefined,
  ): void;
}

export function manuscriptExtension(port: ManuscriptPort): (pi: ManuscriptExtensionHost) => void {
  return (pi) => {
    pi.on("tool_call", (event, { cwd }) =>
      guardManuscriptCall(cwd, event.toolName, event.input ?? {}),
    );
    for (const { name, label, description, parameters, execute } of manuscriptTools(port)) {
      const readOnly = name === "manuscript_read";
      pi.registerTool({
        name,
        label,
        description,
        parameters,
        executionMode: "sequential",
        defaultActive: true,
        exposure: "direct",
        // A suggestion destroys nothing: it waits beside the text.
        annotations: {
          readOnlyHint: readOnly,
          destructiveHint: false,
          idempotentHint: readOnly,
          openWorldHint: false,
        },
        async execute(_id, params, signal) {
          signal?.throwIfAborted();
          return execute(params);
        },
      });
    }
  };
}
