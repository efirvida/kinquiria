import type { Posture, Thinking } from "./runtime.js";

/** The kinds of work of Settings (ADR-0078) that a delegated posture does. */
export const KIND_OF: Readonly<Record<Posture, string>> = {
  scout: "searching",
  reader: "reading",
  analyst: "analysis",
  writer: "writing",
  reviewer: "reviewing",
  judge: "judging",
};

/** What the person chose for one kind of work, as the host tells it. */
export interface WorkRoute {
  /** `provider/id` of the models that the person lets do this work and can be used now, in their order; empty: the agent's. */
  readonly models: readonly string[];
  /** Absent: the thinking that the difficulty of the task asks for. */
  readonly thinking?: string;
  /** No work thinks above it. */
  readonly ceiling: string;
  /** The chosen model cannot be used now, in words for the person. Another is never used in its place. */
  readonly blocked?: string;
}
type Port = (kind: string) => WorkRoute;

/** How hard the agent says that a task is, and how much its helper thinks (ADR-0100). */
export const DIFFICULTIES = ["light", "usual", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const THINKING_OF: Readonly<Record<Difficulty, Thinking>> = {
  light: "low",
  usual: "medium",
  hard: "high",
};

/** The host's settings; without them every task uses the model of the conversation. */
const port = (): Port | undefined =>
  (globalThis as Record<symbol, unknown>)[Symbol.for("kinquiria.delegated-work")] as
    | Port
    | undefined;

/** The route of a posture's work; throws, with the reason, when its model cannot be used. */
export function routeFor(posture: Posture): WorkRoute | undefined {
  const route = port()?.(KIND_OF[posture]);
  if (route?.blocked !== undefined) throw new Error(route.blocked);
  return route;
}

/** Dollars for a million tokens in and out, from the list of models; nothing when no price is known. */
export type PriceOf = (model: string) => number | undefined;

/**
 * The list price of a model. A subscription gives its models at zero, which says nothing of how able they are: the price is
 * then that of the same model where it is paid for.
 */
export function listPrice(
  models: readonly {
    readonly provider: string;
    readonly id: string;
    readonly cost?: { readonly input: number; readonly output: number } | undefined;
  }[],
  provider: string,
  id: string,
): number | undefined {
  const paid = models.flatMap((one) => {
    const price = one.id === id && one.cost ? one.cost.input + one.cost.output : 0;
    return price > 0 ? [{ provider: one.provider, price }] : [];
  });
  return (paid.find((one) => one.provider === provider) ?? paid[0])?.price;
}

/**
 * The model of a list for a task of this difficulty (ADR-0110). The price stands for how able a model is, as nothing else is
 * known of all of them; one with no price counts as the least able.
 */
export function byDifficulty<M>(
  models: readonly M[],
  difficulty: Difficulty,
  priceOf: (model: M) => number | undefined,
): M | undefined {
  const byPrice = [...models].sort((a, b) => (priceOf(a) ?? 0) - (priceOf(b) ?? 0));
  const at = { light: 0, usual: Math.floor(byPrice.length / 2), hard: byPrice.length - 1 };
  return byPrice[at[difficulty]];
}

/**
 * Which of the allowed models does a task (ADR-0110): the one the agent named, or else the one that its
 * difficulty asks for.
 */
export function modelFor(
  allowed: readonly string[],
  difficulty: Difficulty,
  named: string | undefined,
  priceOf: PriceOf,
): string | undefined {
  if (named !== undefined) {
    if (allowed.includes(named)) return named;
    throw new Error(
      allowed.length === 0
        ? "The person chose no models for this work: leave out the model."
        : `The person does not let ${named} do this work. Allowed: ${allowed.join(", ")}.`,
    );
  }
  return byDifficulty(allowed, difficulty, priceOf);
}

/** What the agent is told of the models it can choose among: only the work that has more than one. */
export function allowedModels(priceOf: PriceOf): string {
  const of = port();
  if (of === undefined) return "";
  const lines = (["scout", "reader", "analyst", "writer"] as const).flatMap((posture) => {
    const { models } = of(KIND_OF[posture]);
    if (models.length < 2) return [];
    const said = models.map((model) => {
      const price = priceOf(model);
      return price ? `${model} ($${price} a million tokens in and out)` : model;
    });
    return [`- ${posture}: ${said.join("; ")}`];
  });
  return lines.length === 0
    ? ""
    : `Models that the person lets you choose among. Name one in \`model\` when you know that it suits the task better; otherwise leave it out, and the difficulty takes one of them by its price:\n${lines.join("\n")}\n`;
}

/** The thinking ceiling of Settings, also when the model of some work is out of reach. */
export const routedCeiling = (): Thinking | undefined =>
  childThinking(port()?.(KIND_OF.scout).ceiling);

/** A level of Settings as a delegated task takes it: it knows only low, medium and high. */
export function childThinking(level: string | undefined): Thinking | undefined {
  if (level === undefined) return undefined;
  if (level === "off" || level === "minimal" || level === "low") return "low";
  return level === "medium" ? "medium" : "high";
}

export const PANEL_MAX = 5;

/** The reviewers of a panel: two at least, so one model reviews twice when it is the only one. */
export function panelModels(chosen: readonly string[], agent: string | undefined): string[] {
  const models =
    chosen.length > 0 ? chosen.slice(0, PANEL_MAX) : agent === undefined ? [] : [agent];
  return models.length === 1 ? [models[0] as string, models[0] as string] : models;
}
