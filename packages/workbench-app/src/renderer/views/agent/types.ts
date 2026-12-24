import type { Events, Methods } from "@kinquiria/workbench-server/protocol";

export type Session = Methods["agent.sessions"]["result"]["sessions"][number];
export type Kind = Session["kind"];
export type SessionStateName = Session["state"];
export type Item = Events["agent.item"]["item"];
export type OpenDialog = Methods["agent.transcript"]["result"]["dialogs"][number];
export type Answer = Methods["agent.dialog.answer"]["params"]["answer"];
export type RunState = Extract<Item, { kind: "tool" }>["state"];

export const KIND_WORDS: Record<Kind, { group: string; one: string }> = {
  research: { group: "Research", one: "Research session" },
  literature: { group: "Literature searches", one: "Literature search" },
  code: { group: "Code", one: "Code session" },
};

/** The icon of a kind: a group and an icon, never a colour. */
export const kindIcon = (kind: Kind) =>
  kind === "research" ? "flask" : kind === "literature" ? "compass" : "code";

/** What a person can start from the New session menu; literature searches start from Discover. */
export type StartableKind = Exclude<Kind, "literature" | "code">;

export const isBusy = (state: SessionStateName): boolean =>
  state === "working" || state === "needs_you";

/** An item with the same id replaces the earlier one in place; a new id goes at the end. */
export function upsert(items: readonly Item[], item: Item): Item[] {
  const at = items.findIndex((existing) => existing.id === item.id);
  if (at < 0) return [...items, item];
  const next = [...items];
  next[at] = item;
  return next;
}

/** What the header of a grounded session shows (ADR-0029): its scope, counts and the sources cited so far. */
export type GroundedSummary = NonNullable<Session["grounded"]>;
/** A citation of a grounded answer, numbered as the `[n]` in the text. */
export type Citation = Extract<Item, { kind: "grounded_turn" }>["citations"][number];
export type GroundedTurnItem = Extract<Item, { kind: "grounded_turn" }>;
export type AnswerText = Extract<Item, { kind: "agent_text" }>;
