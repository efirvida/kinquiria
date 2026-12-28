import { DelegationService, thinkingCeiling } from "../dist/delegation/service.js";
import { HelperRuntime } from "../dist/delegation/helper-runtime.js";
import { helperHost } from "../dist/delegation/helpers.js";
import { modelCaller } from "../dist/delegation/nested.js";
import { codeDelegate } from "../dist/delegation/code.js";
import { CONVERSATION_PROMPT, ORCHESTRATOR_PROMPT } from "../dist/delegation/prompt.js";
import { parentModel, personOverride } from "../dist/delegation/override.js";
import { DIFFICULTIES, KIND_OF, THINKING_OF, childThinking, panelModels, routeFor, routedCeiling } from "../dist/delegation/routes.js";
import { loadLenses } from "../dist/lenses.js";
import { recordChecks } from "../dist/write-tools.js";
import { instruct, result } from "./_shared.js";

const string = { type: "string", minLength: 1 };
const posture = { type: "string", enum: ["scout", "reader", "analyst", "writer", "reviewer"] };
const difficulty = { type: "string", enum: [...DIFFICULTIES], description: "How hard this task is: light, to find, copy or list; usual, to put several places together; hard, reasoning that can go wrong unseen" };
const subject = { type: "object", properties: { kind: string, id: string, revision: string }, required: ["kind", "id", "revision"], additionalProperties: false };
const LENSES = loadLenses().lenses.map(lens => lens.id);

/** Work that the agent hands over, in the application: each task runs beside this session, on the models it holds. */
export default function delegation(pi) {
  let service;
  let runtime;
  let blocked = 0;
  const reset = () => { runtime?.stopAll(); service = undefined; runtime = undefined; };
  const getService = ctx => {
    if (service) return service;
    const host = helperHost(pi.events);
    // Pi alone gives an extension no way to open a session with the models and keys it holds.
    if (!host) throw new Error("Handing work over needs the application; do the work in this session.");
    const mine = runtime = new HelperRuntime(host, modelCaller(ctx.modelRegistry), event => host.announce(event));
    host.onStop(() => mine.stopAll());
    return service = new DelegationService(mine, { get ceiling() { return routedCeiling() ?? thinkingCeiling(); } });
  };
  pi.on("session_start", reset);
  pi.on("session_shutdown", reset);
  // Only where the agent can hand work over: a session with another list of tools is no orchestrator.
  const orchestrates = () => typeof pi.getActiveTools !== "function" || pi.getActiveTools().includes("delegate");
  pi.on("before_agent_start", event => { if (orchestrates()) instruct(event, "work", `${ORCHESTRATOR_PROMPT}${CONVERSATION_PROMPT}`); });
  // Pi keeps what the provider has read while it is likely to be read again. A task at work makes it certain: its result
  // comes back to this conversation. It is kept only when that costs less than reading all of it anew.
  pi.on("cache_warming_decision", ({ warmCost, missCost }) => runtime?.busy && warmCost < missCost ? { action: "warm" } : undefined);
  const register = (name, description, properties, required, execute, kind) => pi.registerTool({
    name, label: name, description, executionMode: "sequential",
    parameters: { type: "object", properties, required, additionalProperties: false },
    async execute(_id, params, signal, _update, ctx) {
      signal?.throwIfAborted();
      try { return result(await execute(params, ctx)); }
      catch (error) {
        const reason = error instanceof Error ? error.message : "delegation failed";
        // Work that could not start is shown too, with why.
        const work = kind?.(params);
        const host = work && helperHost(pi.events);
        if (host) {
          const id = `blocked-${ctx.sessionManager.getSessionId()}-${++blocked}`;
          host.announce({ type: "subagent_start", id, work });
          host.announce({ type: "subagent_end", id, isError: true, reason });
        }
        return { ...result({ status: "blocked", reason }), isError: true };
      }
    },
  });
  register("delegate", "Delegate one bounded task to a posture with fresh context; return its validated report or a background run id.",
    { posture, brief: { ...string, maxLength: 16000 }, difficulty, background: { type: "boolean", description: "true: go on with other work and ask for the result with delegate_wait" }, personApprovedOverride: { type: "boolean", description: "Request a relaunch of an identical task; the person is asked to confirm it." } }, ["posture", "brief", "difficulty", "background"],
    async (p, ctx) => {
      const route = routeFor(p.posture, p.difficulty);
      return getService(ctx).delegate({ posture: p.posture, brief: p.brief, background: p.background, model: route?.models[0] ?? parentModel(ctx), thinking: childThinking(route?.thinking) ?? THINKING_OF[p.difficulty], personApprovedOverride: await personOverride(p.personApprovedOverride, ctx, KIND_OF[p.posture], p.brief), context: "fresh", cwd: ctx.cwd });
    }, p => KIND_OF[p.posture]);
  register("delegate_wait", "Wait for an owned child; return its validated report, pending question with request id, or pending state.",
    { runId: string }, ["runId"], (p, ctx) => getService(ctx).wait(p.runId));
  register("delegate_reply", "Answer an owned child's pending question by exact run id and request id; never grants record-changing authority.",
    { runId: string, requestId: string, message: { ...string, maxLength: 4000 } }, ["runId", "requestId", "message"],
    (p, ctx) => getService(ctx).reply(p.runId, p.requestId, p.message));
  register("review_panel", "Run 2–5 fresh blind reviews in parallel with the reviewers of Settings, save reports, then ask judge to map agreement and disagreement. No verdict.",
    { brief: { ...string, maxLength: 16000 }, subjects: { type: "array", items: subject, minItems: 1, maxItems: 40 }, lenses: { type: "array", items: { type: "string", enum: LENSES }, maxItems: LENSES.length, uniqueItems: true, description: "Review lenses; their questions go into every reviewer's brief" }, personApprovedOverride: { type: "boolean", description: "Request a repeat of this panel; the person is asked to confirm it." } }, ["brief", "subjects"],
    async (p, ctx) => {
      const reviewing = routeFor("reviewer");
      const judging = routeFor("judge");
      const agent = parentModel(ctx);
      const own = { models: panelModels(reviewing?.models ?? [], agent), thinking: childThinking(reviewing?.thinking), judgeModel: judging?.models[0] ?? agent, judgeThinking: childThinking(judging?.thinking) };
      return getService(ctx).panel({ brief: p.brief, subjects: p.subjects, lenses: p.lenses, ...own, personApprovedOverride: await personOverride(p.personApprovedOverride, ctx, KIND_OF.reviewer, p.brief), cwd: ctx.cwd });
    }, () => KIND_OF.reviewer);
  register("code_delegate", "Run gentle-pi as a separate timed pi process in a separate git code subject; return exit code, handoff path and changed paths.",
    { repo: string, researchDir: string, brief: { ...string, maxLength: 16000 }, timeoutMs: { type: "integer", minimum: 1, maximum: 600000 }, grounding: { type: "object", properties: { ledgerRoot: string, libraryRoot: string, notesDir: string, proposalsRoot: string }, additionalProperties: false, description: "Where the code process's read-only grounding tools read, relative to researchDir" } }, ["repo", "researchDir", "brief"],
    p => codeDelegate(p));
  register("ledger_record_checks", "Record a batch of revision-bound CheckRecords through the ledger transaction API after one person confirmation; refuses without UI.",
    { workspace: string, ledgerRoot: string, checks: { type: "array", items: { type: "object" }, minItems: 1, maxItems: 160 } }, ["workspace", "ledgerRoot", "checks"],
    (p, ctx) => recordChecks(p, { ui: { hasUI: ctx.hasUI, confirm: (title, message) => ctx.ui.confirm(title, message) }, session: ctx.sessionManager.getSessionId() }));
}
