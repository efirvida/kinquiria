import { libraryPlaces, readForReview } from "../dist/index.js";
import { judgeModel } from "./judge-model.js";

const string = { type: "string", minLength: 1 };

/**
 * The agent reads the works of a systematic review (ADR-0019): each by its own independent judge, which sees the
 * protocol and that one work. What it says is a proposal that a person accepts, rejects or settles.
 */
export default function systematic(pi) {
  pi.registerTool({
    name: "systematic_read",
    label: "Read the works of a systematic review",
    description:
      "Read every work of a systematic review that waits, each by its own independent and blind model call: the judge sees the protocol and that one work, never another work and never what a person decided. stage abstract: screens by title and abstract. stage full: reads the stored text of each work included before, decides whether it stays and reads the values the protocol asks for. Every sentence a judge quotes is looked for where it says it is: an exclusion whose words are not there is recorded as unclear, and a value whose words are not there is kept and marked as not found. Records agent proposals only: a person's decision is never replaced, and nothing is closed. Works the agent already read are skipped unless redo is true. limit caps how many works are read in this call (omit it to read all); concurrency 1–8 judges at once. Returns counts, not the decisions.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    parameters: {
      type: "object",
      properties: {
        workspace: { ...string, description: "Explicit authorized local workspace root" },
        review: { ...string, pattern: "^V-\\d{4,}$", description: "The review, as the task names it" },
        stage: { type: "string", enum: ["abstract", "full"] },
        limit: { type: "integer", minimum: 0, maximum: 5000 },
        concurrency: { type: "integer", minimum: 1, maximum: 8 },
        redo: { type: "boolean" },
      },
      required: ["workspace", "review", "stage"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      // A text read in full answers with every value of the protocol: more room than a screening answer.
      const { complete, model } = judgeModel(ctx, "reading", params.stage === "full" ? 3000 : 500, "the reading model");
      const details = await readForReview(params, { complete, model: model.id, places: libraryPlaces(params.workspace), ...(signal ? { signal } : {}) });
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
