/**
 * Options for a model call made from inside a running tool (a screening judge, a claim extraction).
 *
 * The tool runs inside the conversation's own turn. A provider that serves one request per
 * conversation (the Claude bridge) refuses a second request in that conversation until the tool
 * returns, so the nested call must be a conversation of its own: a fresh session id runs it apart,
 * and no cache retention marks it one-shot, so the provider forgets it once it answers.
 */
import { randomUUID } from "node:crypto";

export interface NestedCallOptions {
  readonly sessionId: string;
  readonly cacheRetention: "none";
}

export function nestedCallOptions(): NestedCallOptions {
  return { sessionId: `kinquiria-nested-${randomUUID()}`, cacheRetention: "none" };
}
