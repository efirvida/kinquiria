/**
 * The agent's door to the claims of the project (ADR-0014): which there are, what each rests on, and which ones changed under
 * the person since they last checked them. The workbench knows where they are kept; the call names no folder. A claim is written
 * and accepted by a person; what the agent found when it checked one is recorded with its name when the person lets it.
 */
import { ALL_CHECK_DIMENSIONS, type CheckDimension } from "@kinquiria/core";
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
  /** Records a check on the claim as it is now. Absent: nothing can be recorded from here. */
  check?(check: ClaimCheck): Promise<void>;
}

/** What the agent found when it checked a claim, in one dimension; the workbench pins the version of the claim. */
export interface ClaimCheck {
  readonly id: string;
  readonly dimension: CheckDimension;
  readonly outcome: "pass" | "fail" | "inconclusive";
  readonly reason: string;
  readonly limitations: readonly string[];
}

const MOST_WORDS = 2000;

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
    ...(port.check === undefined ? [] : [checkTool(port, port.check)]),
  ];
}

const checkTool = (port: ClaimPort, record: NonNullable<ClaimPort["check"]>): NotebookTool => ({
  name: "claim_check",
  label: "Record a check of a claim",
  writes: true,
  description:
    "Record what you found when you checked a claim of the project, in one dimension: methodological-assessment (the method and the statistics), semantic-support (the source says it), execution-reproduction (the result came out again). The person is asked, and the check is kept with your name on the claim as it is now. Use it when the person asks you to check a claim or to note what you found; read the claim, its results and the code that made them first. reason: what you looked at and what it shows. For statistics it names the test or the fit, says whether each assumption holds in these data and what shows it, gives the size of the effect with its interval, and says how many comparisons were made. limitations: the scope, that is the population, range and conditions it holds for, and what you did not look at. outcome is inconclusive when you cannot tell; it is never a verdict on the claim as a whole. A claim that is still a draft takes no check.",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string", pattern: "^C-\\d+$", description: "The claim, for example C-001" },
      dimension: {
        type: "string",
        enum: ALL_CHECK_DIMENSIONS.filter((one) => one !== "locator-validity"),
      },
      outcome: { type: "string", enum: ["pass", "fail", "inconclusive"] },
      reason: { type: "string", minLength: 1, maxLength: MOST_WORDS },
      limitations: {
        type: "array",
        items: { type: "string", minLength: 1, maxLength: 500 },
        minItems: 1,
        maxItems: 8,
      },
    },
    required: ["id", "dimension", "outcome", "reason", "limitations"],
    additionalProperties: false,
  },
  execute: async (params, context) => {
    const check = params as unknown as ClaimCheck;
    const claim = await port.read(check.id);
    if (claim.status === "draft")
      return toolResult({
        status: "draft",
        problem:
          "it is a draft, and a check is recorded only on a claim the person accepted. Say so, and give your finding in the answer or suggest it as a note.",
      });
    if (!context?.ui?.hasUI) return toolResult({ status: "unavailable", reason: "nobody to ask" });
    const allowed = await context.ui.confirm(
      `May the agent record this check of ${check.id}?`,
      [
        String(claim.text ?? ""),
        "",
        `${check.dimension}: ${check.outcome}`,
        check.reason,
        "",
        ...check.limitations.map((one) => `- ${one}`),
      ].join("\n"),
    );
    if (allowed !== true) return toolResult({ status: "declined" });
    await record(check);
    return toolResult({
      status: "recorded",
      now: "it is on the claim, with your name; the person has nothing left to accept",
      show: `[[${check.id}]]`,
    });
  },
});
