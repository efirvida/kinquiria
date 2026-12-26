import { proposePackages } from "../dist/index.js";

/**
 * The agent may suggest packages for the environment the project's notebooks run in. It installs nothing: a person sees what
 * would change and accepts or rejects. The model recorded is the session's own.
 */
export default function environments(pi) {
  pi.registerTool({
    name: "environment_suggest_packages",
    label: "Suggest packages",
    description:
      "Suggest packages of conda-forge for the environment this project's notebooks run in, when code needs one that is not installed. A person sees what would change and decides; until then the packages are not there. Never install a package in another way. Name an environment only when it is not the project's own; one that does not exist is made if the person accepts.",
    executionMode: "sequential",
    defaultActive: false,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: "object",
      properties: {
        packages: {
          type: "array", minItems: 1, maxItems: 12,
          items: { type: "string", minLength: 1, maxLength: 80, description: "Its name on conda-forge, with a version only when the code needs that one: meshio, numpy>=2" },
        },
        reason: { type: "string", minLength: 1, maxLength: 240, description: "One sentence for the person: what needs it, with file names in backticks" },
        environment: { type: "string", pattern: "^[a-z0-9][a-z0-9_-]{0,39}$", description: "Omit for the project's own" },
        language: { type: "string", enum: ["python", "r"], description: "Only for an environment that does not exist" },
      },
      required: ["packages", "reason"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const { id, environment, packages, state } = proposePackages(ctx?.cwd ?? process.cwd(), params, { model: ctx?.model?.id });
      const details = { id, environment, packages, state, next: "A person decides in Analysis › Environments. Nothing is installed yet." };
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
