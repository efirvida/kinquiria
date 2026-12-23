import { DelegationService, thinkingCeiling } from "../dist/delegation/service.js";
import { PiSubagentsRuntime, nativeLoadoutBridge } from "../dist/delegation/pi-subagents.js";
import { codeDelegate } from "../dist/delegation/code.js";
import { CONVERSATION_PROMPT, ORCHESTRATOR_PROMPT } from "../dist/delegation/prompt.js";
import { CODE_MODE_PROMPT } from "../dist/delegation/grounding.js";
import { parentModel, personOverride } from "../dist/delegation/override.js";
import { PANEL_MAX, childThinking, hasRoutes, panelModels, routeFor, routedCeiling } from "../dist/delegation/routes.js";
import { recordChecks } from "../dist/write-tools.js";

const string = { type: "string", minLength: 1 };
const posture = { type: "string", enum: ["scout", "reader", "analyst", "writer", "verifier", "critic"] };
const thinking = { type: "string", enum: ["low", "medium", "high"] };
const subject = { type: "object", properties: { kind: string, id: string, revision: string }, required: ["kind", "id", "revision"], additionalProperties: false };
const result = details => ({ content: [{ type: "text", text: JSON.stringify(details) }], details });

/** Always-visible orchestration. The native peer's names/schema never reach the model. */
export default function delegation(pi) {
  const bridge = nativeLoadoutBridge();
  let service;
  let runtime;
  const getRuntime = () => runtime ??= new PiSubagentsRuntime(pi.events, bridge.execute);
  const getService = () => service ??= new DelegationService(getRuntime(), { get ceiling() { return routedCeiling() ?? thinkingCeiling(); } });
  const reset = () => { runtime?.dispose(); service = undefined; runtime = undefined; };
  pi.on("session_start", reset);
  pi.on("session_shutdown", reset);
  pi.on("context", bridge.context);
  // The orchestrator prompt is for the parent only. Children have no delegate tool (their agents do not
  // declare it); in pi-subagents 0.82.1 they run in-process, so PI_SUBAGENT_CHILD alone does not reach them.
  const isChild = () => process.env.PI_SUBAGENT_CHILD === "1" || (typeof pi.getActiveTools === "function" && !pi.getActiveTools().includes("delegate"));
  pi.on("before_agent_start", event => isChild() ? undefined : ({ systemPrompt: `${event.systemPrompt}\n${ORCHESTRATOR_PROMPT}${CONVERSATION_PROMPT}${process.env.GS_SESSION_KIND === "code" ? `\n${CODE_MODE_PROMPT}` : ""}` }));
  // In the application the person chooses the models in Settings (ADR-0078 decision 5); in plain Pi the caller names them.
  const chosenByPerson = hasRoutes();
  const register = (name, description, properties, required, execute) => pi.registerTool({
    name, label: name, description, executionMode: "sequential",
    prepareLoadout: bridge.prepareLoadout,
    parameters: { type: "object", properties, required, additionalProperties: false },
    async execute(_id, params, signal, _update, ctx) {
      signal?.throwIfAborted();
      try {
        if (["delegate", "delegate_wait", "delegate_reply", "review_panel"].includes(name)) await getRuntime().ready();
        return result(await execute(params, ctx));
      }
      catch (error) {
        const details = { status: "blocked", reason: error instanceof Error ? error.message : "delegation failed" };
        return { ...result(details), isError: true };
      }
    },
  });
  register("delegate", "Delegate one bounded task to a posture with fresh context; return its validated report or a background run id.",
    { posture, brief: { ...string, maxLength: 16000 }, thinking, background: { type: "boolean" }, ...(chosenByPerson ? {} : { model: string }), personApprovedOverride: { type: "boolean", description: "Request a relaunch of an identical task; the person is asked to confirm it." } }, ["posture", "brief", "thinking", "background"],
    async (p, ctx) => {
      const route = routeFor(p.posture);
      return getService().delegate({ ...p, model: route ? route.models[0] ?? parentModel(ctx) : p.model ?? parentModel(ctx), thinking: childThinking(route?.thinking) ?? p.thinking, personApprovedOverride: await personOverride(p.personApprovedOverride, ctx, p.posture, p.brief), context: "fresh", cwd: ctx.cwd });
    });
  register("delegate_wait", "Wait for an owned child; return its validated report, pending question with request id, or pending state.",
    { runId: string }, ["runId"], p => getService().wait(p.runId));
  register("delegate_reply", "Answer an owned child's pending question by exact run id and request id; never grants record-changing authority.",
    { runId: string, requestId: string, message: { ...string, maxLength: 4000 } }, ["runId", "requestId", "message"],
    p => getService().reply(p.runId, p.requestId, p.message));
  register("review_panel", "Run 2–5 fresh blind verifier or critic reviews in parallel, save reports, then ask judge to map agreement and disagreement. No verdict.",
    { posture: { type: "string", enum: ["verifier", "critic"] }, brief: { ...string, maxLength: 16000 }, subjects: { type: "array", items: subject, minItems: 1, maxItems: 40 }, ...(chosenByPerson ? {} : { models: { type: "array", items: string, minItems: 2, maxItems: PANEL_MAX } }), lenses: { type: "array", items: string, maxItems: 4, uniqueItems: true, description: "Review lens ids (methodological-rigour, statistical-validity, citation-integrity); their questions go into every reviewer's brief" }, personApprovedOverride: { type: "boolean", description: "Request a repeat of this panel; the person is asked to confirm it." } }, ["posture", "brief", "subjects", ...(chosenByPerson ? [] : ["models"])],
    async (p, ctx) => {
      const reviewing = routeFor(p.posture);
      const judging = routeFor("judge");
      const own = reviewing ? { models: panelModels(reviewing.models, parentModel(ctx)), thinking: childThinking(reviewing.thinking), judgeModel: judging?.models[0] ?? parentModel(ctx), judgeThinking: childThinking(judging?.thinking) } : {};
      return getService().panel({ ...p, ...own, personApprovedOverride: await personOverride(p.personApprovedOverride, ctx, p.posture, p.brief), cwd: ctx.cwd });
    });
  register("code_delegate", "Run gentle-pi as a separate timed pi process in a separate git code subject; return exit code, handoff path and changed paths.",
    { repo: string, researchDir: string, brief: { ...string, maxLength: 16000 }, timeoutMs: { type: "integer", minimum: 1, maximum: 600000 }, grounding: { type: "object", properties: { ledgerRoot: string, libraryRoot: string, notesDir: string, proposalsRoot: string }, additionalProperties: false, description: "Where the code process's read-only grounding tools read, relative to researchDir" } }, ["repo", "researchDir", "brief"],
    p => codeDelegate(p));
  register("ledger_record_checks", "Record a batch of revision-bound CheckRecords through the ledger transaction API after one person confirmation; refuses without UI.",
    { workspace: string, ledgerRoot: string, checks: { type: "array", items: { type: "object" }, minItems: 1, maxItems: 160 } }, ["workspace", "ledgerRoot", "checks"],
    (p, ctx) => recordChecks(p, { ui: { hasUI: ctx.hasUI, confirm: (title, message) => ctx.ui.confirm(title, message) }, session: ctx.sessionManager.getSessionId() }));
}
