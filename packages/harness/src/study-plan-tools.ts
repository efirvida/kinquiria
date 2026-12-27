/**
 * The agent's door to the plan of the study (ADR-0092): what the person fixed before the data were looked at, and which claims
 * follow from it. It only reads: a plan that the agent could write or fix would say nothing of when the person decided.
 */
import type { NotebookTool } from "./notebook-tools.js";
import { toolResult } from "./tool-result.js";

export interface StudyPlanRead {
  /** The figures and tables the person keeps now. */
  readonly results: number;
  readonly versions: readonly { readonly at: string; readonly results: number }[];
  readonly draft?: Readonly<Record<string, unknown>>;
}

export const studyPlanTools = (read: () => Promise<StudyPlanRead>): readonly NotebookTool[] => [
  {
    name: "study_plan",
    label: "Read the plan of the study",
    description:
      "Read the plan of the study: the question, what the person expects to find, what is measured and how many, the analysis, what is left out and what would show that they are wrong. `versions` are the plans they fixed, the newest first, each with its date, the reason of the change and in `results` how many figures and tables were kept before it; under each expectation, the claims that answer it. `found` are the claims found on the way and `unsaid` those that do not say which they are. An empty answer was not said by the person. Read it before you propose an analysis, draft a claim, or write methods, results or a discussion. An analysis or a finding that is not in it is exploratory: say so, and never present it as planned. Say it too when what was done departs from the plan. A plan that is still a `draft` is not fixed, and one fixed after results were kept does not come before them. Only the person writes and fixes the plan, in Claims, Study plan.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => {
      const plan = await read();
      return toolResult({
        status:
          plan.versions.length > 0 ? "fixed" : plan.draft === undefined ? "not_written" : "draft",
        ...plan,
      });
    },
  },
];
