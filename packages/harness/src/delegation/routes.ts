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
  /** `provider/id`, in the person's order; empty when the work uses the agent's model. */
  readonly models: readonly string[];
  /** Absent: the thinking that the difficulty of the task asks for. */
  readonly thinking?: string;
  /** No work thinks above it. */
  readonly ceiling: string;
  /** The chosen model cannot be used now, in words for the person. Another is never used in its place. */
  readonly blocked?: string;
}
type Port = (kind: string, difficulty?: string) => WorkRoute;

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
export function routeFor(posture: Posture, difficulty?: Difficulty): WorkRoute | undefined {
  const route = port()?.(KIND_OF[posture], difficulty);
  if (route?.blocked !== undefined) throw new Error(route.blocked);
  return route;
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
