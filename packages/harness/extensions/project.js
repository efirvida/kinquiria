import { readFileSync } from "node:fs";
import { checkProject, deriveProject, describeProject, PROJECT_SECTIONS, readProject, renderProjectBrief } from "../dist/index.js";

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const result = (details) => ({ content: [{ type: "text", text: JSON.stringify(details) }], details });
const string = { type: "string", minLength: 1 };

/** The descriptor on disk, or one derived from the folder, said to be derived. */
function load(workspace, registry) {
  const stored = readProject(workspace);
  return stored ? { descriptor: stored, derived: false } : { descriptor: deriveProject({ workspace, ...(registry ? { registry } : {}) }), derived: true };
}

/**
 * The agent knows the project (ADR-0025). The rendered brief joins each turn when the workbench
 * names the workspace in GS_UI_STATE; project_describe returns a section on demand.
 */
export default function project(pi) {
  pi.registerTool({
    name: "project_describe", label: "Describe the project",
    description: "Where this project keeps its libraries, ledger, manuscript, notes, maps, notebooks and data, and its conventions. Read-only.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations,
    parameters: {
      type: "object",
      properties: {
        workspace: { ...string, description: "Explicit authorized local workspace root" },
        section: { type: "string", enum: PROJECT_SECTIONS, description: "One section; the whole descriptor when omitted" },
      },
      required: ["workspace"], additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      const { descriptor, derived } = load(params.workspace);
      return result({ derived, problems: checkProject(params.workspace, descriptor), project: describeProject(descriptor, params.section) });
    },
  });
  pi.on("before_agent_start", (event) => {
    const file = process.env.GS_UI_STATE;
    if (!file) return undefined;
    const state = JSON.parse(readFileSync(file, "utf8"));
    if (typeof state?.workspace !== "string") return undefined;
    let brief;
    try {
      const { descriptor, derived } = load(state.workspace);
      brief = renderProjectBrief(descriptor, derived ? "derived from the folder, no project.yaml" : undefined);
    } catch (error) {
      // A broken file is said, not hidden and not fatal to the turn.
      brief = `project.yaml could not be read: ${error instanceof Error ? error.message : error}. Tell the person.`;
    }
    return { systemPrompt: `${event.systemPrompt}\nThe research project (do not ask the person where things are; use these):\n${brief}` };
  });
}
