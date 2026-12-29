/**
 * One question to the person's model outside any conversation: it reads what it is given, and nothing else (ADR-0079). It answers
 * with data in the format it is asked for (ADR-0091), and what does not follow it is refused whole.
 */
import { askForData, type DataQuestion, NotInFormat } from "@kinquiria/core";
import { type AskModel, childThinking, type TaskUsage } from "@kinquiria/harness";
import { type AgentOptions, chosenOf, routeOf } from "./agent-setup.js";
import { modelNotChosen, refusal } from "./errors.js";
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

export async function askOnce<T>(
  options: AskOnceOptions,
  work: WorkKind,
  question: DataQuestion<T>,
  given: Pick<Parameters<AskModel>[0], "user" | "picture"> & { readonly timeoutMs: number },
): Promise<{ readonly said: T; readonly by: string }> {
  const { openModels } = options.agent;
  if (openModels === undefined || options.agent.available?.() === false)
    throw refusal("agent_unavailable", "No agent is connected.");
  const { route, model } = modelFor(options, work);
  if (model === undefined) throw modelNotChosen();
  options.agent.guardPrompt?.(given.user);
  const models = await openModels();
  try {
    if (!models.reaches(model.provider))
      throw refusal(
        "agent_unavailable",
        "The chosen model is not available from its provider right now. Pick another in Settings, or check the provider.",
      );
    const { timeoutMs, picture } = given;
    const said = await askForData(question, given.user, async (system, user) => {
      const { text, ...usage } = await models.ask({
        model: `${model.provider}/${model.id}`,
        thinking: childThinking(route?.thinking.value ?? undefined) ?? "medium",
        system,
        user,
        ...(picture === undefined ? {} : { picture }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      options.spent?.(work, usage);
      return text ?? "";
    });
    return { said, by: model.id };
  } catch (error) {
    throw error instanceof NotInFormat
      ? refusal("rejected", "The model did not answer in a way that could be read.")
      : error;
  } finally {
    await models.close();
  }
}
