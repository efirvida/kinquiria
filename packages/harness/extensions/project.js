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
 * The agent knows the project (ADR-0025). The rendered brief joins each turn, for the session's
 * project directory (or the workspace GS_UI_STATE names); project_describe returns a section.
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
        workspace: { ...string, description: "Workspace root; the session's project when omitted" },
        section: { type: "string", enum: PROJECT_SECTIONS, description: "One section; the whole descriptor when omitted" },
      },
      required: [], additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const workspace = params.workspace ?? ctx?.cwd;
      const { descriptor, derived } = load(workspace);
      return result({ derived, problems: checkProject(workspace, descriptor), project: describeProject(descriptor, params.section) });
    },
  });
  pi.on("before_agent_start", (event, ctx) => {
    // The workbench runs the agent in the project directory; GS_UI_STATE, when written, names it too.
    const file = process.env.GS_UI_STATE;
    const state = file ? JSON.parse(readFileSync(file, "utf8")) : undefined;
    const workspace = typeof state?.workspace === "string" ? state.workspace : ctx?.cwd;
    if (typeof workspace !== "string") return undefined;
    let brief;
    try {
      const { descriptor, derived } = load(workspace);
      brief = renderProjectBrief(descriptor, derived ? "derived from the folder, no project.yaml" : undefined);
      // Entries that point to nothing are said every turn, not discovered by surprise (ADR-0025 decision 5).
      const problems = checkProject(workspace, descriptor);
      if (problems.length > 0) brief += `\nMissing on disk: ${problems.map((p) => `${p.where} (${p.path})`).join(", ")}. Tell the person.`;
    } catch (error) {
      // A broken file is said, not hidden and not fatal to the turn.
      brief = `project.yaml could not be read: ${error instanceof Error ? error.message : error}. Tell the person.`;
    }
    return { systemPrompt: `${event.systemPrompt}\nThe research project (do not ask the person where things are; use these):\n${brief}` };
  });
}
