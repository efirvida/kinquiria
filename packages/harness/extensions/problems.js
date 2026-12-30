import { proposeProblemInLibrary, proposeSameProblemInLibrary, sessionLibraryDefaults } from "../dist/index.js";
import { judgeModel } from "./judge-model.js";
import { result } from "./_shared.js";

const string = { type: "string", minLength: 1 };

/** Who reads again what a work is said to have solved or disputed; nobody when no model can be called from here. */
function secondReader(ctx, signal) {
  if (!ctx?.model || typeof ctx.modelRegistry?.streamSimple !== "function") return undefined;
  const { complete, model } = judgeModel(ctx, "reading", 500, "the second reader");
  return { complete, model: model.id, signal };
}

/**
 * An agent may say that a source states an open problem, or what a later source does about one (ADR-0017).
 * It is a proposal: only a person keeps it. The model recorded is the session's own.
 */
export default function problems(pi) {
  pi.registerTool({
    name: "problems_propose",
    label: "Propose an open problem",
    description:
      "Record, for a person to review, something that a source of this library says is not known, with its exact words; or, with problem, what other sources do about a problem of the project. Every quote is looked for in its PDF: one that is not on that page is refused, so copy the words as library_read gives them. relation: poses (says it is not known, or leaves it for future work), reaffirms (a later source says it is still not known), addresses (works on it without claiming to solve it), resolves (claims to solve it under the scope), disputes (shows that a solution falls short). It keeps nothing by itself.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        workspace: { ...string, description: "Workspace root; this session's project when omitted" },
        libraryRoot: { ...string, description: "Library directory; the project's only library when omitted" },
        problem: { type: "string", pattern: "^P-\\d+$", description: "The problem these works are about, when it is one of the project" },
        text: { type: "string", minLength: 1, maxLength: 400, description: "A new problem: what is not known, in one sentence" },
        scope: { type: "string", minLength: 1, maxLength: 400, description: "A new problem: the conditions the source states it for; omit when it states none" },
        theme: { ...string, description: "The id of the theme you were asked about" },
        works: {
          type: "array", minItems: 1, maxItems: 8,
          items: {
            type: "object",
            properties: {
              sourceId: string,
              relation: { type: "string", enum: ["poses", "reaffirms", "addresses", "resolves", "disputes"] },
              page: { type: "integer", minimum: 1 },
              quote: { type: "string", minLength: 12, maxLength: 1000, description: "The exact words, on one page" },
            },
            required: ["sourceId", "relation", "page", "quote"],
            additionalProperties: false,
          },
        },
      },
      required: ["works"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const filled = sessionLibraryDefaults(params, ctx?.cwd, { libraryRoot: true });
      const details = await proposeProblemInLibrary(filled, { model: ctx?.model?.id, reader: secondReader(ctx, signal) });
      return result(details);
    },
  });
  pi.registerTool({
    name: "problems_same",
    label: "Propose that two problems are one",
    description:
      "Record, for a person to decide, that two open problems of the project are one problem said twice: a source that solves one under its scope solves the other. The same subject or the same words are not enough, and problems whose scopes differ are two. It merges nothing by itself.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        workspace: { ...string, description: "Workspace root; this session's project when omitted" },
        libraryRoot: { ...string, description: "Library directory; the project's only library when omitted" },
        problem: { type: "string", pattern: "^P-\\d+$", description: "One of the two" },
        other: { type: "string", pattern: "^P-\\d+$", description: "The other one" },
        why: { type: "string", minLength: 1, maxLength: 400, description: "In one sentence for the person: why what solves one solves the other, their conditions included" },
      },
      required: ["problem", "other", "why"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const filled = sessionLibraryDefaults(params, ctx?.cwd, { libraryRoot: true });
      return result(await proposeSameProblemInLibrary(filled, { model: ctx?.model?.id }));
    },
  });
}
