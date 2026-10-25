import { raiseThinking } from "../dist/delegation/thinking.js";

/** Loaded explicitly only by mutation/method/evidence postures, never by the parent. */
export default function thinking(pi) {
  let config;
  pi.on("before_agent_start", event => {
    if (config) return;
    const first = event.prompt?.split("\n", 1)[0];
    if (!first?.startsWith("GS_CHILD_CONFIG ")) throw new Error("missing child thinking audit configuration");
    const parsed = JSON.parse(first.slice("GS_CHILD_CONFIG ".length));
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
