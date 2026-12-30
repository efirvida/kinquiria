import { readFileSync } from "node:fs";
import { GROUNDING_RULE } from "../dist/delegation/grounding.js";
import { checkProject, documentsToReview, envSetting, deriveProject, describeProject, libraryLanguages, PROJECT_SECTIONS, readProject, renderProjectBrief } from "../dist/index.js";
import { instruct, result, tellOnce } from "./_shared.js";

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const string = { type: "string", minLength: 1 };
const BRIEF_TYPE = "project-brief";
const BRIEF_HEAD = "The research project (do not ask the person where things are; use these):";

/** The descriptor on disk, or one derived from the folder, said to be derived. */
function load(workspace, registry) {
  const stored = readProject(workspace);
  return stored ? { descriptor: stored, derived: false } : { descriptor: deriveProject({ workspace, ...(registry ? { registry } : {}) }), derived: true };
}

/**
 * The agent knows the project (ADR-0025). The rendered brief joins the session as a message, once and when it changes, for the session's
 * project directory (or the workspace KINQUIRIA_UI_STATE names); project_describe returns a section.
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
    // The workbench runs the agent in the project directory; KINQUIRIA_UI_STATE, when written, names it too.
    const file = envSetting("UI_STATE");
    const state = file ? JSON.parse(readFileSync(file, "utf8")) : undefined;
    const workspace = typeof state?.workspace === "string" ? state.workspace : ctx?.cwd;
    if (typeof workspace !== "string") return undefined;
    let brief;
    let rule = "";
    try {
      const { descriptor, derived } = load(workspace);
      // The rule goes apart from the brief and its cap, so nothing can cut it.
      if ((descriptor.libraries ?? []).length > 0) rule = GROUNDING_RULE;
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
      const waiting = documentsToReview(workspace);
      if (waiting > 0) brief += `\nIn Documents to review, in the page Library: ${waiting} imported ${waiting === 1 ? "document waits" : "documents wait"} for the person to put in a library. Until then no tool searches, reads or cites them: when a work or its PDF is not found, tell the person this first.`;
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
    if (!t || t.rule === "") return undefined;
    instruct(event, "grounding_rule", t.rule);
    // A provider may forward only part of the instructions (the Claude bridge forwards none of them, tests/live/retrieval-agent.mjs
    // --reach), so the rule also joins the turn as a message, which every provider sends. Uncapped, first-hand, one line.
    return { message: { customType: "grounding-rule", content: t.rule, display: false } };
  });
  // The brief joins the session as a message, once and again when it changes, not each turn (issue #245): the history would
  // grow by the brief every turn. Pi keeps one message per handler result, so this is its own handler.
  pi.on("before_agent_start", async (_event, ctx) => {
    const t = await turn(ctx);
    return t && tellOnce(ctx, BRIEF_TYPE, t.text);
  });
}
