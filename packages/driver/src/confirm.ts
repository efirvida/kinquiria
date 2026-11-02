/**
 * The two ends of a confirmation that offers "Don't ask again" (ADR-0052), kept apart from Pi so they can be
 * tested alone. Pi's own `ui.confirm(title, message, options)` answers a boolean, but it hands our `options` to
 * the UI context the driver supplies and returns whatever that context returns; so a tool that wants the
 * person's remember choice passes `remember` in the options and reads the richer answer back.
 */
import type { ConfirmDecision, DialogAnswer, RememberOffer, RememberScope } from "./types.js";

const SCOPES: readonly string[] = ["notebook", "project", "everywhere"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The offer a tool put in the confirm options, or `undefined` when there is none or it is malformed. */
export function rememberOffer(options: unknown): RememberOffer | undefined {
  const offer = isRecord(options) ? options.remember : undefined;
  if (!isRecord(offer)) return undefined;
  const { kind, notebook, cell, before, after } = offer;
  if (kind !== "run" && kind !== "edit") return undefined;
  if (typeof notebook !== "string" || typeof cell !== "string" || typeof after !== "string")
    return undefined;
  if (before !== undefined && typeof before !== "string") return undefined;
  return { kind, notebook, cell, ...(before === undefined ? {} : { before }), after };
}

/** What the person decided. Anything but an explicit approval is a refusal; an unknown scope is dropped. */
export function confirmDecision(answer: DialogAnswer): ConfirmDecision {
  if (answer === true) return { approved: true };
  if (!isRecord(answer) || answer.approved !== true) return { approved: false };
  const scope = isRecord(answer.remember) ? answer.remember.scope : undefined;
  return typeof scope === "string" && SCOPES.includes(scope)
    ? { approved: true, remember: { scope: scope as RememberScope } }
    : { approved: true };
}

/** Whether two answers are the same, a decision being compared by what it says and not by identity. */
export function sameAnswer(a: DialogAnswer, b: DialogAnswer): boolean {
  if (isRecord(a) && isRecord(b))
    return JSON.stringify(confirmDecision(a)) === JSON.stringify(confirmDecision(b));
  return a === b;
}
