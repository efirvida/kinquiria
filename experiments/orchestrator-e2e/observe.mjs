// Credential-free observer: persist selected evidence, never provider bodies or headers.
import { appendFileSync, readFileSync, existsSync } from "node:fs";
import { ORCHESTRATOR_PROMPT } from "../../packages/harness/dist/delegation/prompt.js";
// The prompt starts with a newline, so its first line is empty and would match any text.
export const ORCHESTRATOR_MARKER = ORCHESTRATOR_PROMPT.trim().split("\n")[0];

export default function observe(pi) {
  const file = process.env.GS_E2E_EVENTS;
  const launches = new Set();
  pi.on("tool_call", e => {
    if (!["delegate", "review_panel"].includes(e.toolName)) return;
    if (launches.has(e.toolName)) return { block: true, reason: "Experiment permits one launch per case, not retries", terminate: true };
    launches.add(e.toolName);
  });
  const stop = ctx => { ctx.abort(); ctx.shutdown(); throw Error("experiment policy/budget stop"); };
  const log = (ctx, row) => appendFileSync(file, `${JSON.stringify({ case: process.env.GS_E2E_CASE, session: ctx.sessionManager.getSessionId(), ...row })}\n`);
  pi.on("session_start", async (_e, ctx) => {
    const { discoverAgents } = await import("/work/experiments/agent-runtime-spike/runtime/node_modules/pi-subagents/src/agents/agents.js");
    const found = discoverAgents(ctx.cwd, "both", "nan", { globalNpmRoot: null });
    log(ctx, { kind: "agents", agents: found.agents.filter(a => a.packageSourceName === "@gentle-science/harness").map(a => ({ name: a.name, source: a.source, package: a.packageSourceName, path: a.filePath })) });
  });
  pi.events.on("subagents:rpc:v1:request", request => {
    // Retain lifecycle receipts, never task/prompt/provider content.
    appendFileSync(file, `${JSON.stringify({ case: process.env.GS_E2E_CASE, kind: "rpc_request", method: request.method, ...(request.params?.id ? { runId: request.params.id } : {}), ...(request.method === "spawn" ? { posture: request.params.agent, model: request.params.model, context: request.params.context, output: request.params.output } : {}) })}\n`);
    const off = pi.events.on(`subagents:rpc:v1:reply:${request.requestId}`, reply => {
      off?.();
      if (!reply.success) appendFileSync(file, `${JSON.stringify({ case: process.env.GS_E2E_CASE, kind: "rpc_failure", method: request.method, code: reply.error?.code, message: /provider|https?:|bearer|api.key/i.test(reply.error?.message ?? "") ? "suppressed" : reply.error?.message?.slice(0, 600) })}\n`);
    });
  });
  pi.on("context_with_system", (e, ctx) => {
    const text = JSON.stringify(e.messages);
    log(ctx, { kind: "system", orchestrator: text.includes(ORCHESTRATOR_MARKER), roles: e.messages.map(m => m.role), nativeInstructions: /Use (?:the )?(?:subagent|bg_wait)\b/.test(text) });
  });
  pi.on("before_provider_request", (event, ctx) => {
    const level = pi.getThinkingLevel();
    if (ctx.model?.provider !== "nan" || !["off", "minimal", "low", "medium"].includes(level)) stop(ctx);
    const rows = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
    if (existsSync("/tmp/WATCHDOG_TRIPPED") || rows.reduce((n, r) => n + (r.tokens ?? r.usage?.totalTokens ?? 0), 0) >= 115000) stop(ctx);
    const payload = event.payload;
    const text = JSON.stringify(payload);
    const tools = (payload?.tools ?? []).map(t => t.function?.name ?? t.name);
    const system = (payload?.messages ?? []).filter(m => m.role === "system").map(m => JSON.stringify(m.content)).join("\n");
    log(ctx, { kind: "request", model: ctx.model.id, thinking: level, tools, payloadKeys: Object.keys(payload ?? {}), orchestrator: text.includes(ORCHESTRATOR_MARKER), nativeInstructions: /Use (?:the )?(?:subagent|bg_wait)\b/.test(system), canary: text.includes("PARENT_ONLY_7c192"), agents: ["scout", "worker", "writer", "verifier", "critic", "judge"].filter(n => system.includes(n)), nativeDeclarations: tools.filter(n => ["subagent", "bg_wait", "subagent_supervisor"].includes(n)) });
  });
  pi.on("before_agent_start", (e, ctx) => log(ctx, { kind: "input", firstLineConfig: e.prompt?.startsWith("GS_CHILD_CONFIG ") ?? false, wrappedConfig: e.prompt?.includes("GS_CHILD_CONFIG ") ?? false }));
  pi.on("message_end", (e, ctx) => {
    if (e.message.role !== "assistant") return;
    const u = e.message.usage;
    // The parent-owned watchdog reads kind=assistant plus usage, not our tokens alias.
    const usage = Object.fromEntries(["input", "output", "cacheRead", "cacheWrite", "totalTokens"].filter(k => typeof u?.[k] === "number").map(k => [k, u[k]]));
    usage.totalTokens ??= (usage.input ?? 0) + (usage.output ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
    log(ctx, { kind: "assistant", usage, model: e.message.model, tokens: usage.totalTokens, stopReason: e.message.stopReason, providerError: !!e.message.errorMessage });
  });
  pi.on("tool_execution_start", (e, ctx) => log(ctx, { kind: "tool_start", tool: e.toolName, posture: e.args?.posture }));
  pi.on("tool_execution_end", (e, ctx) => {
    const d = e.result?.details;
    // Only our structured tool results, not arbitrary read/provider output.
    const owned = ["delegate", "delegate_wait", "review_panel", "code_delegate", "ledger_record_checks", "ledger_findings", "raise_thinking"].includes(e.toolName);
    log(ctx, { kind: "tool_end", tool: e.toolName, isError: e.isError, ...(owned ? { details: d } : {}) });
  });
}
