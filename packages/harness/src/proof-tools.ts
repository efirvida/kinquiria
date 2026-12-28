/**
 * The agent's door to Lean (ADR-0085 decision 8): what Lean says of a whole text, saved or only tried. Reading a Lean text
 * runs what is written in it, so one that the agent wrote runs isolated, with no network and nothing of the person in
 * reach; where a computer cannot do that, the person is asked with the text in sight. Nothing is written.
 */
import { allowNotebookChange, capped, type NotebookConfirmUi } from "./notebook-gate.js";
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface ProofVerdict {
  /**
   * `checked`: Lean accepts the file. `errors`: it does not. `refused`: its kernel refuses what was built. `failed`: there is
   * no verdict.
   */
  readonly state: "checked" | "errors" | "refused" | "failed";
  readonly why?: string;
  readonly messages: readonly {
    readonly severity: "error" | "warning" | "information";
    readonly line: number;
    readonly column: number;
    readonly text: string;
  }[];
  readonly theorems: readonly {
    readonly name: string;
    readonly line?: number;
    readonly state: "proved" | "gap" | "rests" | "assumes";
    readonly states?: string;
    readonly through: readonly string[];
    readonly axioms: readonly string[];
  }[];
}
export interface ProofPort {
  /** The Lean files of the project. */
  list(): Promise<readonly string[]>;
  /** The saved text of a file of the project; nothing when there is none. */
  read(path: string): Promise<string | undefined>;
  /** Whether a text runs isolated on this computer. */
  isolated(): Promise<boolean>;
  check(text: string, signal: AbortSignal | undefined): Promise<ProofVerdict>;
}

const MOST_MESSAGES = 20;
const MOST_TEXT = 1_500;
const MOST_STATES = 2_000;
const short = (text: string, most: number) =>
  text.length <= most ? text : `${text.slice(0, most)} … (cut)`;

function told({ state, why, messages, theorems }: ProofVerdict) {
  // An error is what has to be mended: a long list of warnings does not hide it.
  const sorted = [
    ...messages.filter(({ severity }) => severity === "error"),
    ...messages.filter(({ severity }) => severity !== "error"),
  ];
  return {
    status: state,
    ...(why === undefined ? {} : { why: short(why, MOST_TEXT) }),
    theorems: theorems.map(({ states, through, axioms, ...one }) => ({
      ...one,
      ...(states === undefined ? {} : { states: short(states, MOST_STATES) }),
      ...(through.length === 0 ? {} : { through }),
      ...(axioms.length === 0 ? {} : { axioms }),
    })),
    messages: sorted
      .slice(0, MOST_MESSAGES)
      .map((one) => ({ ...one, text: short(one.text, MOST_TEXT) })),
    ...(sorted.length > MOST_MESSAGES ? { moreMessages: sorted.length - MOST_MESSAGES } : {}),
  };
}

const path = {
  type: "string",
  minLength: 1,
  description: "Project path of the file, for example proofs/fatigue.lean",
};
const LEAN = /\.lean$/i;

export const proofTools = (port: ProofPort): readonly NotebookTool[] => [
  {
    name: "proof_read",
    label: "Read a proof",
    description:
      "Read one .lean file of the project, with the number of each line. Without a path, the Lean files there are. The numbers are not part of the text.",
    parameters: { type: "object", properties: { path }, additionalProperties: false },
    async execute(params) {
      if (params.path === undefined) return toolResult({ files: await port.list() });
      const file = String(params.path);
      const text = LEAN.test(file) ? await port.read(file) : undefined;
      return toolResult(
        text === undefined
          ? { status: "not_found", problem: `the project has no Lean file ${file}` }
          : {
              path: file,
              text: text
                .split("\n")
                .map((line, at) => `${at + 1}: ${line}`)
                .join("\n"),
            },
      );
    },
  },
  {
    name: "proof_check",
    label: "Check a proof with Lean",
    description:
      "Ask Lean 4 with Mathlib about one .lean file: the saved one, or `text`, a whole file you want to try before you suggest it. It takes up to a minute and writes nothing. `checked`: Lean accepts it, and each theorem says what it is: `proved` (accepted by the kernel, on Lean's usual axioms only), `gap` (a `sorry` in it), `rests` (on another with a gap, in `through`), `assumes` (on `axioms` of the file). `errors`: nothing of it counts as proved; `messages` say the line, and an unsolved goal comes with its hypotheses. To see a goal, write `trace_state` there; to look for a lemma, write `exact?`, and read its message. Only this answer says that something is proved: never say it from your own reading. Work on a copy in `text`, mend it by what Lean says, and when it is accepted suggest it with file_suggest: every proof that you finished, also when another of the file cannot be. Say which theorems of the saved file keep their gap until the person accepts. Do not change what a theorem states, its hypotheses or the definitions it uses to make a proof pass without saying so to the person first, in plain words. Whether a theorem states what a claim or a text says is for the person to judge: say what it states, and do not call it confirmed.",
    parameters: {
      type: "object",
      properties: {
        path,
        text: {
          type: "string",
          minLength: 1,
          maxLength: 200_000,
          description: "The whole text to try in its place; the saved file when absent",
        },
      },
      required: ["path"],
      additionalProperties: false,
    },
    async execute(params, context) {
      const file = String(params.path);
      if (!LEAN.test(file))
        return toolResult({ status: "invalid", problem: "path must be a .lean file" });
      const text = typeof params.text === "string" ? params.text : await port.read(file);
      if (text === undefined)
        return toolResult({ status: "not_found", problem: `the project has no file ${file}` });
      if (!(await port.isolated())) {
        const name = file.replace(/^.*\//, "");
        const allowed = await allowNotebookChange({
          kind: "run",
          notebook: file,
          title: `Let Lean read ${name}?`,
          message: capped(text),
          cell: { name, after: text },
          // Each text is another one: an answer given before does not cover it.
          script: { lines: text.split("\n").length, fresh: true },
          ui: context?.ui as NotebookConfirmUi | undefined,
          permissions: undefined,
        });
        if (!allowed) return toolResult({ status: "declined" });
      }
      return toolResult(told(await port.check(text, context?.signal)));
    },
  },
];
