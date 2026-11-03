import { readFileSync } from "node:fs";
import { GROUNDING_RULE } from "../dist/delegation/grounding.js";
import { checkProject, deriveProject, describeProject, libraryLanguages, PROJECT_SECTIONS, readProject, renderProjectBrief } from "../dist/index.js";

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const result = (details) => ({ content: [{ type: "text", text: JSON.stringify(details) }], details });
const string = { type: "string", minLength: 1 };
const BRIEF_TYPE = "project-brief";
const BRIEF_HEAD = "The research project (do not ask the person where things are; use these):";

/** The descriptor on disk, or one derived from the folder, said to be derived. */
function load(workspace, registry) {
  const stored = readProject(workspace);
  return stored ? { descriptor: stored, derived: false } : { descriptor: deriveProject({ workspace, ...(registry ? { registry } : {}) }), derived: true };
}

/**
 * The agent knows the project (ADR-0025). The rendered brief joins the system prompt each turn and the session once as a message, for the session's
 * project directory (or the workspace GS_UI_STATE names); project_describe returns a section.
 */
export default function project(pi) {
  pi.registerTool({
    name: "project_describe", label: "Describe the project",
    description: "Where this project keeps its libraries, ledger, manuscript, notes, maps, notebooks and data, and its conventions. Read-only.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    exposure: "deferred", // read-only: callable through capability_call without being declared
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
  /** What this turn knows of the project: the grounding rule (when there are libraries) and the brief. */
  async function turn(ctx) {
    // The workbench runs the agent in the project directory; GS_UI_STATE, when written, names it too.
    const file = process.env.GS_UI_STATE;
    const state = file ? JSON.parse(readFileSync(file, "utf8")) : undefined;
    const workspace = typeof state?.workspace === "string" ? state.workspace : ctx?.cwd;
    if (typeof workspace !== "string") return undefined;
    let brief;
    let rule = "";
    try {
      const { descriptor, derived } = load(workspace);
      // The rule leads the whole prompt, outside the brief and its cap, so nothing can cut it or push it down.
      if ((descriptor.libraries ?? []).length > 0) rule = `${GROUNDING_RULE}\n`;
      // What each library holds, by language: from the index when there is one, nothing when there is not or it cannot be read.
      const languages = {};
      for (const entry of descriptor.libraries ?? []) {
        if (entry.root === undefined) continue;
        try {
          const held = await libraryLanguages({ workspace, libraryRoot: entry.root });
          if (held.length > 0) languages[entry.id] = held;
        } catch {
          // A library that cannot be read has no languages to say; the brief still names it.
        }
      }
      brief = renderProjectBrief(descriptor, derived ? "derived from the folder, no project.yaml" : undefined, languages);
      // Entries that point to nothing are said every turn, not discovered by surprise (ADR-0025 decision 5).
      const problems = checkProject(workspace, descriptor);
      if (problems.length > 0) brief += `\nMissing on disk: ${problems.map((p) => `${p.where} (${p.path})`).join(", ")}. Tell the person.`;
    } catch (error) {
      // A broken file is said, not hidden and not fatal to the turn.
      brief = `project.yaml could not be read: ${error instanceof Error ? error.message : error}. Tell the person.`;
    }
    return { rule, text: `${BRIEF_HEAD}\n${brief}` };
  }
  pi.on("before_agent_start", async (event, ctx) => {
    const t = await turn(ctx);
    if (!t) return undefined;
    // A provider may forward only part of the system prompt (the Claude bridge forwards none of it, tests/live/retrieval-agent.mjs
    // --reach), so the rule also joins the turn as a message, which every provider sends. Uncapped, first-hand, one line.
    const message = t.rule === "" ? undefined : { customType: "grounding-rule", content: GROUNDING_RULE, display: false };
    return { ...(message ? { message } : {}), systemPrompt: `${t.rule}${event.systemPrompt}\n${t.text}` };
  });
  // The brief joins the session as a message too, once, not each turn (issue #245): the history would grow by the brief every turn.
  // Pi keeps one message per handler result, so this is its own handler. The session itself says whether the brief is already
  // there (a resumed session holds it); a changed brief is sent again, an unchanged one never.
  pi.on("before_agent_start", async (_event, ctx) => {
    const t = await turn(ctx);
    if (!t) return undefined;
    const sent = (ctx?.sessionManager?.getBranch?.() ?? []).filter((e) => e.type === "custom_message" && e.customType === BRIEF_TYPE);
    if (sent.at(-1)?.content === t.text) return undefined;
    return { message: { customType: BRIEF_TYPE, content: t.text, display: false } };
  });
}
