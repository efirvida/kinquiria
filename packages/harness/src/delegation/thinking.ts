import type { ThinkingRaised } from "@kinquiria/core";
import type { Thinking } from "./runtime.js";
import { THINKING_LEVELS } from "./service.js";

export function raiseThinking(
  session: { thinking(): string; setThinking(level: Thinking): void },
  request: { level: Thinking; reason: string },
  config: { ceiling: Thinking; record(change: ThinkingRaised): void },
): ThinkingRaised {
  const from = session.thinking();
  if (!request.reason.trim() || request.reason.length > 500)
    throw new Error("a raise needs a reason of 1–500 characters");
  const rank = (level: string) => THINKING_LEVELS.indexOf(level as Thinking);
  if (rank(from) < 0) throw new Error("the thinking of this model cannot be raised");
  if (rank(request.level) <= rank(from)) throw new Error("thinking only raises");
  if (rank(request.level) > rank(config.ceiling))
    throw new Error("thinking exceeds configured ceiling");
  const change = { from, to: request.level, reason: request.reason.trim() } as ThinkingRaised;
  // Recorded first: there is no raise without its record.
  config.record(change);
  session.setThinking(request.level);
  return change;
}
