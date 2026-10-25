import { appendFileSync } from "node:fs";
import type { Thinking } from "./runtime.js";
import { THINKING_LEVELS } from "./service.js";

export function raiseThinking(
  pi: { getThinkingLevel(): string; setThinkingLevel(level: Thinking): void },
  request: { level: Thinking; reason: string },
  config: { ceiling: Thinking; auditPath: string },
) {
  const from = pi.getThinkingLevel();
  if (!request.reason.trim() || request.reason.length > 500)
    throw new Error("a raise needs a reason of 1–500 characters");
  const rank = (l: string) => ["off", "minimal", ...THINKING_LEVELS, "xhigh", "max"].indexOf(l);
  if (
    !THINKING_LEVELS.includes(request.level) ||
    rank(from) < 0 ||
    rank(request.level) <= rank(from)
  )
    throw new Error("thinking only raises");
  if (rank(request.level) > rank(config.ceiling))
    throw new Error("thinking exceeds configured ceiling");
  // Audit before mutation: an unavailable audit cannot produce an unrecorded raise.
  const change = { from, to: request.level, reason: request.reason.trim() };
  appendFileSync(config.auditPath, `${JSON.stringify(change)}\n`, { mode: 0o600 });
  pi.setThinkingLevel(request.level);
  return change;
}
