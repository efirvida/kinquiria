/** One question to the person's model outside any conversation: it reads what it is given, and nothing else (ADR-0079). */
import { type AskModel, childThinking, type TaskUsage } from "@kinquiria/harness";
import { type AgentOptions, chosenOf, routeOf } from "./agent.js";
import { MethodError, modelNotChosen } from "./errors.js";
import type { WorkKind } from "./methods.js";
import type { createRoutingService } from "./routing.js";

export interface AskOnceOptions {
  readonly agent: AgentOptions;
  readonly routing: Pick<ReturnType<typeof createRoutingService>, "get">;
  /** Told what the question used. */
  readonly spent?: ((work: WorkKind, usage: TaskUsage) => void) | undefined;
}

/** The model of a kind of work, or the agent's own when it has none. */
export function modelFor({ routing }: Pick<AskOnceOptions, "routing">, work: WorkKind) {
  const route = routeOf(routing.get({ scope: "project" }).rows, work);
  return { route, model: route === undefined ? undefined : chosenOf(route)[0] };
}

export async function askOnce(
  options: AskOnceOptions,
  work: WorkKind,
  question: Pick<Parameters<AskModel>[0], "system" | "user" | "picture"> & { timeoutMs: number },
): Promise<{ readonly text: string | undefined; readonly by: string }> {
  const { openModels } = options.agent;
  if (openModels === undefined || options.agent.available?.() === false)
    throw new MethodError("agent_unavailable", "No agent is connected.");
  const { route, model } = modelFor(options, work);
  if (model === undefined) throw modelNotChosen();
  options.agent.guardPrompt?.(question.user);
  const models = await openModels();
  try {
    if (!models.reaches(model.provider))
      throw new MethodError(
        "agent_unavailable",
        "The chosen model is not available from its provider right now. Pick another in Settings, or check the provider.",
      );
    const { timeoutMs, ...asked } = question;
    const { text, ...usage } = await models.ask({
      model: `${model.provider}/${model.id}`,
      thinking: childThinking(route?.thinking.value ?? undefined) ?? "medium",
      ...asked,
      signal: AbortSignal.timeout(timeoutMs),
    });
    options.spent?.(work, usage);
    return { text, by: model.id };
  } finally {
    await models.close();
  }
}
