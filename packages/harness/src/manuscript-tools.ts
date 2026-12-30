/**
 * The agent's door to the project's manuscripts (ADR-0034, amendment of 2026-12-24): read one, and suggest a change that a
 * person accepts or rejects. There is no tool that writes a manuscript, and the general file tools refuse one here.
 */
import { createHash } from "node:crypto";
import type { ProposalRepeat } from "@kinquiria/core";
import type { InvariantChange } from "@kinquiria/formats";
import { opensFileEnding } from "./application-folder-guard.js";
import type { NotebookExtensionHost, NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";
import { renderVoice, type VoiceText } from "./voice.js";

interface Placed {
  readonly name: string;
  /** Each as `file:line`. */
  readonly at: readonly string[];
}
export interface ManuscriptOverview {
  readonly main: string;
  readonly language?: string;
  readonly files: readonly string[];
  readonly sections: readonly string[];
  readonly floats: readonly string[];
  /** How many works it cites. */
  readonly citations: number;
  /** The problems that could not be looked for, with the reason: that there is none of them is not known. */
  readonly notChecked: readonly string[];
  readonly problems: {
    readonly citationsWithoutEntry: readonly Placed[];
    readonly referencesWithoutLabel: readonly Placed[];
    readonly labelsWrittenTwice: readonly Placed[];
    readonly packagesNotInstalled: readonly string[];
    readonly commandsWithoutPackage: readonly {
      readonly name: string;
      readonly package: string;
      readonly at: string;
    }[];
  };
}

export interface ManuscriptPort {
  list(): Promise<readonly string[]>;
  /** The whole manuscript that a file belongs to, at a glance. */
  overview(path: string): Promise<ManuscriptOverview>;
  /** `voice`: the voice the person saved for this manuscript, or the project's (ADR-0080). */
  read(
    path: string,
  ): Promise<{ readonly path: string; readonly text: string; readonly voice?: VoiceText }>;
  /**
   * What the text can have of the project by reference, so that its numbers are never copied by hand. `file`: a table or a picture of
   * the project, of which a copy as it is now is kept. `definitions`: the line the main manuscript lacks for any of it to be printed.
   */
  have(input: {
    readonly type?: HaveType;
    readonly file?: string;
    readonly query?: string;
    /** With the type `source`: only these, by their ids in the libraries. */
    readonly sources?: readonly string[];
  }): Promise<{
    readonly rows: readonly {
      readonly id: string;
      readonly title: string;
      readonly from?: string;
      /** The exact LaTeX that puts it in. */
      readonly text?: string;
      readonly cannot?: string;
    }[];
    readonly definitions?: { readonly path: string; readonly line: string };
  }>;
  /** Records the suggestion for the person to decide. It throws what the agent has to put right: a quote that is not there. */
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
    /** The words of a source it repeats (ADR-0080 decision 6): it is blocked, and the person sees it with that source. */
    readonly repeats?: readonly ProposalRepeat[];
  }>;
}

const HAVE_TYPES = [
  "source",
  "figure",
  "table",
  "passage",
  "note",
  "methods",
  "slides",
  "poster",
] as const;
export type HaveType = (typeof HAVE_TYPES)[number];
/** The most things of the project one answer lists. */
const MOST_ROWS = 40;

const MOST_LINES = 400;
const MOST_PARTS = 200;
const CHECKED =
  "All these files were looked at for: citationsWithoutEntry, referencesWithoutLabel, labelsWrittenTwice, packagesNotInstalled, commandsWithoutPackage. One that is neither under problems nor under notChecked has none: do not look for it again, answer from this.";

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
      description: `Read a LaTeX file of the project, or its .bib, with the number of each line, ${MOST_LINES} lines at most at a time. Without a path, the LaTeX files there are. To know what a manuscript has and where, or whether its citations and references are right, use manuscript_overview first.`,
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
        if (params.path === undefined) return toolResult({ manuscripts: await port.list() });
        const file = await port.read(String(params.path));
        const lines = file.text.split("\n");
        const from = Math.min(Number(params.from ?? 1), lines.length);
        const to = Math.min(Number(params.to ?? lines.length), from + MOST_LINES - 1, lines.length);
        return toolResult({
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
      name: "manuscript_overview",
      label: "See a manuscript whole",
      description:
        "A whole manuscript at a glance, from any of its files: its sections, figures and tables with the number LaTeX gives them, each with its file and line, how many works it cites, and what does not add up: citation keys that no library and no .bib of it has, references to labels that do not exist, labels written twice, packages this computer does not have and commands whose package is not loaded. The program looked at every file for these, so you do not have to check them by hand; notChecked says what it could not know. It does not judge what the text says: read the part with manuscript_read.",
      parameters: {
        type: "object",
        properties: { path },
        required: ["path"],
        additionalProperties: false,
      },
      execute: async (params) => {
        const { sections, floats, problems, notChecked, ...rest } = await port.overview(
          String(params.path),
        );
        const more =
          Math.max(0, sections.length - MOST_PARTS) + Math.max(0, floats.length - MOST_PARTS);
        return toolResult({
          ...rest,
          checked: CHECKED,
          ...(notChecked.length > 0 ? { notChecked } : {}),
          problems: Object.fromEntries(
            Object.entries(problems).filter(([, all]) => all.length > 0),
          ),
          sections: sections.slice(0, MOST_PARTS),
          floats: floats.slice(0, MOST_PARTS),
          ...(more > 0 ? { partsNotListed: more } : {}),
        });
      },
    },
    {
      name: "manuscript_have",
      label: "Find what a manuscript can have",
      description:
        "What the text of a manuscript can have from the project, each with the exact LaTeX that puts it in: a source with its citation, a table, a figure, a passage of a source, a note or the methods. Use it before you suggest a table or a figure, and never copy the numbers of a table into the text: what is put in this way keeps where it is from, and a change of it is noticed. For a citation take the type source, with the ids of the sources in sources: it gives the key of each, which is never to be guessed from the author and the year. Several can go in together, each with its own LaTeX. For a CSV or a picture that is a file of the project give file: a copy of it as it is now is kept, and the answer is that one. Then suggest the text, unchanged but for its caption, with manuscript_suggest, and with the person's words that ask for it in asked: without them it is blocked. The type methods is what the records show was done, in the language of the manuscript: the searches, the analyses, the programs and each systematic review. When you are asked for the methods, start from it, and say nothing of the search, the data, the analyses or the versions that it or the person does not say. The types slides and poster are a new LaTeX file begun from the manuscript, with the sentences that give a value, the figures and the tables: when you are asked for either, start from its text, shorten its sentences without changing what they say, keep every \\kq macro, citation and formula as it is and never write the number it stands for, and suggest the whole file with file_suggest at the path that is its id. When the answer has definitions, suggest that line too, right before \\begin{document} of that file: without it nothing of this is printed.",
      parameters: {
        type: "object",
        properties: {
          type: { type: "string", enum: [...HAVE_TYPES], description: "The kind of thing to list" },
          file: {
            type: "string",
            minLength: 1,
            description:
              "Project path of a CSV, TSV, PNG, JPEG or SVG to put in, for example data/life.csv",
          },
          query: { type: "string", description: "Words of its title or of where it is from" },
          sources: {
            type: "array",
            items: { type: "string", minLength: 1 },
            maxItems: MOST_ROWS,
            description: "With the type source: the ids of the sources to cite, for example S-0012",
          },
        },
        additionalProperties: false,
      },
      execute: async (params) => {
        const type = HAVE_TYPES.find((one) => one === params.type);
        if (type === undefined && params.file === undefined)
          return toolResult({ status: "refused", reason: "Give type, or the file to put in." });
        try {
          const { rows, definitions } = await port.have({
            ...(type === undefined ? {} : { type }),
            ...(params.file === undefined ? {} : { file: String(params.file) }),
            ...(params.query === undefined ? {} : { query: String(params.query) }),
            ...(Array.isArray(params.sources) ? { sources: params.sources.map(String) } : {}),
          });
          return toolResult({
            rows: rows.slice(0, MOST_ROWS),
            ...(rows.length > MOST_ROWS ? { more: rows.length - MOST_ROWS } : {}),
            ...(definitions === undefined ? {} : { definitions }),
          });
        } catch (error) {
          return toolResult({ status: "refused", reason: (error as Error).message });
        }
      },
    },
    {
      name: "manuscript_suggest",
      label: "Suggest a change to a manuscript",
      description:
        "Suggest a change to a LaTeX file of the project. It changes nothing: the person sees the suggestion beside the text and accepts or rejects it. This is the only way to change a manuscript. Make one call for each passage, with the shortest quote that holds the change. A sentence that rests on several sources cites them all, in one citation: \\cite{key1,key2}, and a key that is already there stays; what is of the same place and kind (several values, references or passages) goes in one suggestion too, not one each. Cite only the sources that say it. A rewording keeps every citation, reference, label, \\kq macro, formula and number as it is; a suggestion that changes one is blocked and cannot be accepted. When reading the manuscript gave a voice, write in that manner for the section: it is manner only, and what is said and how strongly it is said stay as they are. A replacement that repeats eight words in a row of a source of the library, outside a quotation, is blocked too: it comes back with that source, to be said in other words or quoted. Only when the person asked for that very change, put their exact words from this conversation in asked.",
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
              "One or two plain sentences for the person, in the language of their last message: what it makes better, and what they should check. Say it when the change makes a statement stronger or weaker.",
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
          const { proposalId, blocked, changes, repeats } = await port.suggest({
            path: String(params.path),
            quote: String(params.quote),
            prefix: String(params.prefix ?? ""),
            suffix: String(params.suffix ?? ""),
            replacement: String(params.replacement),
            why: String(params.why),
            ...(params.asked === undefined ? {} : { asked: String(params.asked) }),
            ...(params.language === undefined ? {} : { language: String(params.language) }),
          });
          return toolResult(
            blocked
              ? {
                  status: "blocked",
                  proposalId,
                  reason:
                    repeats === undefined
                      ? "It changes something a rewording must keep, so the person cannot accept it. Suggest it again without that change."
                      : "It repeats words of a source, so the person cannot accept it. Say it in other words, or quote it between quotation marks with its citation, and suggest it again.",
                  changes,
                  ...(repeats === undefined ? {} : { repeats }),
                }
              : {
                  status: "waiting",
                  proposalId,
                  reason: "The person decides it beside the text.",
                  changes,
                },
          );
        } catch (error) {
          return toolResult({ status: "refused", reason: (error as Error).message });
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
      const readOnly = name === "manuscript_read" || name === "manuscript_overview";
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
          idempotentHint: name !== "manuscript_suggest",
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
