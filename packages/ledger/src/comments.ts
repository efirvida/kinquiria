/**
 * What people say about a claim (ADR-0056, amendment 2026-12-24). A comment is no entity of the ledger and no check: it
 * is a conversation, so it lives beside the record, one append-only file per claim under `comments/`, and nothing in the
 * ledger rests on it. Where a comment stands is the last step somebody took on it.
 */
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ClaimRefusal } from "./refusal.js";

export type CommentStatus = "open" | "answered" | "closed";
export interface ClaimComment {
  readonly id: string;
  readonly by: string;
  readonly at: string;
  readonly text: string;
  readonly status: CommentStatus;
}
type Entry =
  | { readonly id: string; readonly by: string; readonly at: string; readonly text: string }
  | {
      readonly comment: string;
      readonly by: string;
      readonly at: string;
      readonly status: CommentStatus;
    };

/** The steps a comment takes: it is answered and then closed, and either can be opened again. */
const NEXT: Readonly<Record<CommentStatus, readonly CommentStatus[]>> = {
  open: ["answered"],
  answered: ["closed", "open"],
  closed: ["open"],
};
export const MAX_COMMENT = 2000;

const fileOf = (root: string, claimId: string): string => {
  if (!/^[A-Za-z0-9_-]+$/.test(claimId)) throw new ClaimRefusal(`no claim ${claimId}`);
  return join(root, "comments", `${claimId}.jsonl`);
};
const append = (root: string, claimId: string, entry: Entry): void => {
  const file = fileOf(root, claimId);
  mkdirSync(join(root, "comments"), { recursive: true });
  // A line cut short by a crash ends here and is not read, instead of taking the next one with it.
  const torn = existsSync(file) && !/(^|\n)$/.test(readFileSync(file, "utf8"));
  appendFileSync(file, `${torn ? "\n" : ""}${JSON.stringify(entry)}\n`);
};

/** The comments on a claim, oldest first. A line that cannot be read says nothing. */
export function commentsOf(root: string, claimId: string): readonly ClaimComment[] {
  const file = fileOf(root, claimId);
  if (!existsSync(file)) return [];
  const comments = new Map<string, ClaimComment>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    let entry: Partial<Record<string, unknown>> | null;
    try {
      entry = JSON.parse(line) as typeof entry;
    } catch {
      continue;
    }
    const { id, comment, by, at, text, status } = entry ?? {};
    if (typeof by !== "string" || typeof at !== "string") continue;
    if (typeof id === "string" && typeof text === "string")
      comments.set(id, { id, by, at, text, status: "open" });
    const on = typeof comment === "string" ? comments.get(comment) : undefined;
    if (on !== undefined && (status === "open" || status === "answered" || status === "closed"))
      comments.set(on.id, { ...on, status });
  }
  return [...comments.values()];
}

export function addComment(
  root: string,
  claimId: string,
  text: string,
  { actor, now }: { readonly actor: string; readonly now: Date },
): void {
  const words = text.trim();
  if (words === "") throw new ClaimRefusal("a comment needs some words");
  if (words.length > MAX_COMMENT)
    throw new ClaimRefusal(`a comment has at most ${MAX_COMMENT} characters`);
  append(root, claimId, { id: `M-${randomUUID()}`, by: actor, at: now.toISOString(), text: words });
}

export function markComment(
  root: string,
  claimId: string,
  id: string,
  status: CommentStatus,
  { actor, now }: { readonly actor: string; readonly now: Date },
): void {
  const comment = commentsOf(root, claimId).find((one) => one.id === id);
  if (comment === undefined) throw new ClaimRefusal(`${claimId} has no comment ${id}`);
  if (comment.status === status) return;
  if (!NEXT[comment.status].includes(status))
    throw new ClaimRefusal(`a comment that is ${comment.status} cannot be ${status}`);
  append(root, claimId, { comment: id, by: actor, at: now.toISOString(), status });
}

export function removeComments(root: string, claimId: string): void {
  rmSync(fileOf(root, claimId), { force: true });
}
