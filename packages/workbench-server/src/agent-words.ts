/** What the person reads of the work of the agent: plain words, with no name of what is inside. */
import { isPlainObject } from "@kinquiria/core/guards";
import type { DialogRequest } from "@kinquiria/driver";
import type { AgentItem, WorkKind } from "./methods.js";
import { WORK_LABELS } from "./routing.js";

/** What work handed over is called when its kind is not told. */
export const FALLBACK_LABEL = "Background work";
export const labelFor = (work: string | undefined): string =>
  work !== undefined && Object.hasOwn(WORK_LABELS, work)
    ? (WORK_LABELS[work as WorkKind] as string)
    : FALLBACK_LABEL;
/** The tools that hand work over: the trace draws the work, not them. */
export const HANDS_OVER: ReadonlySet<string> = new Set([
  "delegate",
  "delegate_wait",
  "delegate_reply",
  "review_panel",
]);

/** The tools that offer something to accept: the card they leave in the conversation is their trace. */
export const OFFERS: ReadonlySet<string> = new Set([
  "file_suggest",
  "note_suggest",
  "map_suggest",
  "manuscript_suggest",
]);

// Only where they name who does the work: "judge the methods", "body posture" and "the writer" are words of the person's subject.
const ROLES = "scout|reader|analyst|worker|verifier|critic|reviewer|judge|writer|planner";
const FORBIDDEN = new RegExp(
  `\\bgentle-pi(?: (?:${ROLES}))?\\b|\\b(?:${ROLES})(?= (?:posture|agent|subagent|helper|assistant)s?\\b) \\w+`,
  "gi",
);
export const clean = (text: string): string => text.replace(FORBIDDEN, "assistant");
export const shorten = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** Tools that only reach other tools: a grounded session draws what they do, not them. */
export const PLUMBING_TOOLS: ReadonlySet<string> = new Set([
  "capability_search",
  "capability_call",
]);

/** What a call is about, in the words the person would know it by; an identifier or a folder of the program is not one. */
const ASKED = [
  "query",
  "question",
  "command",
  "path",
  "file",
  "pattern",
  "title",
  "name",
  "statement",
  "text",
  "tool",
];
export function describeInput(input: unknown): string {
  if (!isPlainObject(input)) return "";
  const text = ASKED.map((key) => input[key]).find(
    (value) => typeof value === "string" && value.trim() !== "",
  );
  return typeof text === "string" ? clean(shorten(text.trim().replace(/\s+/g, " "), 120)) : "";
}

/** Why a call failed, when its answer says it in words: what is written for the agent to read is not shown. */
export function describeFailure(result: unknown): string {
  const text = describeResult(result).trim();
  return /^[{[]/.test(text) ? "" : text;
}

export function describeResult(result: unknown): string {
  if (typeof result === "string") return clean(shorten(result, 200));
  const content = isPlainObject(result) && Array.isArray(result.content) ? result.content : [];
  const text = content
    .map((part) => (isPlainObject(part) && typeof part.text === "string" ? part.text : ""))
    .filter((part) => part !== "")
    .join(" ");
  return clean(shorten(text, 200));
}

/** The suggestion a tool recorded; one that cannot be accepted is not offered. */
export function proposalIn(result: unknown): string | undefined {
  const details = isPlainObject(result) ? result.details : undefined;
  if (!isPlainObject(details) || details.status === "blocked") return undefined;
  const id = isPlainObject(details.proposal) ? details.proposal.id : details.proposalId;
  return typeof id === "string" && /^[PW]-[\w-]+$/.test(id) ? id : undefined;
}

export function cleanRequest(request: DialogRequest): DialogRequest {
  switch (request.kind) {
    case "confirm":
      return {
        ...request,
        title: clean(request.title),
        message: clean(request.message),
        ...(request.remember === undefined
          ? {}
          : {
              remember: {
                ...request.remember,
                notebook: clean(request.remember.notebook),
                cell: clean(request.remember.cell),
                // Code is shown as written, line breaks and all: only the secrets `clean` hides are touched.
                after: request.remember.after,
                ...(request.remember.before === undefined
                  ? {}
                  : { before: request.remember.before }),
              },
            }),
        ...(request.permission?.kind === "command"
          ? { permission: { ...request.permission, command: clean(request.permission.command) } }
          : {}),
      };
    case "select":
      return { ...request, title: clean(request.title) };
    case "input":
      return {
        kind: "input",
        title: clean(request.title),
        ...(request.placeholder === undefined ? {} : { placeholder: clean(request.placeholder) }),
      };
    case "editor":
      return {
        kind: "editor",
        title: clean(request.title),
        ...(request.prefill === undefined ? {} : { prefill: clean(request.prefill) }),
      };
  }
}

/** The most the agent is re-told of a restored conversation. */
const RESTORED_CONTEXT_CHARS = 6000;

/** The visible conversation, newest last, cut to the most recent part that fits. */
export function conversationSoFar(items: readonly AgentItem[]): string {
  const lines: string[] = [];
  for (const item of items) {
    if (item.kind === "user_text") lines.push(`Person: ${item.text}`);
    else if (item.kind === "agent_text") lines.push(`Agent: ${item.text}`);
  }
  if (lines.length === 0) return "";
  let kept = "";
  for (let i = lines.length - 1; i >= 0; i--) {
    const next = `${lines[i]}\n${kept}`;
    if (next.length > RESTORED_CONTEXT_CHARS) break;
    kept = next;
  }
  return `This conversation was closed and reopened; you have no other memory of it. What was said so far (most recent part):\n${kept.trimEnd()}`;
}
