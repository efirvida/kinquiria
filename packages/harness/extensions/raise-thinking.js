import { raiseThinking } from "../dist/delegation/thinking.js";

/** Loaded explicitly only by mutation/method/evidence postures, never by the parent. */
export default function thinking(pi) {
  let config;
  pi.on("before_agent_start", event => {
    if (config) return;
    // pi-subagents wraps the task: the configuration may start its own line or follow a
    // label on it (0.82.1 sent `Task: GS_CHILD_CONFIG {...}`). It must appear exactly once.
    const found = (event.prompt ?? "").split("\n").map(line => /^(?:[A-Za-z ]{1,40}:\s*)?GS_CHILD_CONFIG (\{.*\})\s*$/.exec(line)?.[1]).filter(Boolean);
    if (found.length !== 1) throw new Error("missing or ambiguous child thinking audit configuration");
    const parsed = JSON.parse(found[0]);
    if (!["low", "medium", "high"].includes(parsed.ceiling) || typeof parsed.auditPath !== "string" || !parsed.auditPath.startsWith("/")) throw new Error("invalid child thinking configuration");
    config = parsed;
  });
  pi.registerTool({
    name: "raise_thinking", label: "Raise thinking",
    description: "Raise thinking within the configured ceiling; give a reason. Never lowers; records an audit.",
    executionMode: "sequential",
    parameters: { type: "object", properties: { level: { type: "string", enum: ["low", "medium", "high"] }, reason: { type: "string", minLength: 1, maxLength: 500 } }, required: ["level", "reason"], additionalProperties: false },
    async execute(_id, params) {
      if (!config) throw new Error("child thinking audit is not configured");
      const details = raiseThinking(pi, params, config);
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  });
}
