/**
 * What people say about a claim (ADR-0056, amendment 2026-12-24). A comment is no entity of the ledger and no check: it
 * is a conversation, so it lives beside the record, one append-only file per claim under `comments/`, and nothing in the
 * ledger rests on it. Where a comment stands is the last step somebody took on it. The same file keeps where people looked
 * for what is against the claim: without it, "nothing against" says the same whether somebody looked or not.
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
/** Somebody looked for what is against the claim, and where, in their words. */
export interface ClaimSearch {
  readonly id: string;
  readonly by: string;
  readonly at: string;
  readonly where: string;
}
type Entry =
  | { readonly looked: string; readonly by: string; readonly at: string; readonly where: string }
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
  if (!/^[A-Za-z0-9_-]+$/.test(claimId))
    throw new ClaimRefusal("No claim {claim}.", { claim: claimId });
  return join(root, "comments", `${claimId}.jsonl`);
};
const append = (root: string, claimId: string, entry: Entry): void => {
  const file = fileOf(root, claimId);
  mkdirSync(join(root, "comments"), { recursive: true });
  // A line cut short by a crash ends here and is not read, instead of taking the next one with it.
  const torn = existsSync(file) && !/(^|\n)$/.test(readFileSync(file, "utf8"));
  appendFileSync(file, `${torn ? "\n" : ""}${JSON.stringify(entry)}\n`);
};

/** The lines of the file. One that cannot be read, or that nobody signed, says nothing. */
function* entriesOf(
  root: string,
  claimId: string,
): Generator<Record<string, unknown> & { readonly by: string; readonly at: string }> {
  const file = fileOf(root, claimId);
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    let entry: Partial<Record<string, unknown>> | null;
    try {
      entry = JSON.parse(line) as typeof entry;
    } catch {
      continue;
    }
    const { by, at, ...rest } = entry ?? {};
    if (typeof by === "string" && typeof at === "string") yield { ...rest, by, at };
  }
}

/** The comments on a claim, oldest first. */
export function commentsOf(root: string, claimId: string): readonly ClaimComment[] {
  const comments = new Map<string, ClaimComment>();
  for (const { id, comment, by, at, text, status } of entriesOf(root, claimId)) {
    if (typeof id === "string" && typeof text === "string")
      comments.set(id, { id, by, at, text, status: "open" });
    const on = typeof comment === "string" ? comments.get(comment) : undefined;
    if (on !== undefined && (status === "open" || status === "answered" || status === "closed"))
      comments.set(on.id, { ...on, status });
  }
  return [...comments.values()];
}

/** Where people looked for what is against a claim, oldest first. */
export function searchesOf(root: string, claimId: string): readonly ClaimSearch[] {
  const searches: ClaimSearch[] = [];
  for (const { looked, by, at, where } of entriesOf(root, claimId))
    if (typeof looked === "string" && typeof where === "string")
      searches.push({ id: looked, by, at, where });
  return searches;
}

export function addSearch(
  root: string,
  claimId: string,
  where: string,
  { actor, now }: { readonly actor: string; readonly now: Date },
): void {
  const words = where.trim();
  if (words === "") throw new ClaimRefusal("Say where you looked.");
  if (words.length > MAX_COMMENT)
    throw new ClaimRefusal("Where you looked has at most {most} characters.", {
      most: MAX_COMMENT,
    });
  append(root, claimId, {
    looked: `L-${randomUUID()}`,
    by: actor,
    at: now.toISOString(),
    where: words,
  });
}

export function addComment(
  root: string,
  claimId: string,
  text: string,
  { actor, now }: { readonly actor: string; readonly now: Date },
): void {
  const words = text.trim();
  if (words === "") throw new ClaimRefusal("A comment needs some words.");
  if (words.length > MAX_COMMENT)
    throw new ClaimRefusal("A comment has at most {most} characters.", { most: MAX_COMMENT });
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
  if (comment === undefined)
    throw new ClaimRefusal("{claim} has no comment {id}.", { claim: claimId, id });
  if (comment.status === status) return;
  if (!NEXT[comment.status].includes(status))
    throw new ClaimRefusal("That cannot be done with this comment now.");
  append(root, claimId, { comment: id, by: actor, at: now.toISOString(), status });
}

export function removeComments(root: string, claimId: string): void {
  rmSync(fileOf(root, claimId), { force: true });
}
