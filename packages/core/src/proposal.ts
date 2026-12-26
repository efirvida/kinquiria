/**
 * Agent writes are proposals — ADR-0013 decision 4, ADR-0014 decision 5.
 *
 * The agent never changes a file a person owns (a note, a manuscript, a map). It records a
 * proposal: the target, the change, and the revision of every item it read, the target
 * included. A person accepts or rejects it. Accepting applies the change only while every
 * recorded revision still matches; otherwise the proposal is stale and says what changed, and
 * it is never applied to content the agent did not see. Proposals and decisions are separate,
 * append-only records: a decision never edits its proposal.
 *
 * A change of words with an `anchor` (the manuscripts, ADR-0034 amendment of 2026-12-24) is bound to those words in their
 * place and not to the whole file. A person's own suggestion is a draft while it waits: it may be written again or taken back.
 */

import type { ValidationProblem } from "./events.js";
import { isPlainObject as isObject } from "./guards.js";

/** `sha256:<64 hex>` of a file's bytes, or `absent` when the agent saw that it did not exist. */
export type ProposalRevision = string;

export interface ProposalRead {
  readonly path: string;
  readonly revision: ProposalRevision;
}

export type ProposalChange =
  | {
      readonly type: "replace";
      /** Exact text to replace; with `prefix` and `suffix` it must occur exactly once. */
      readonly quote: string;
      readonly prefix: string;
      readonly suffix: string;
      readonly replacement: string;
    }
  | { readonly type: "create"; readonly content: string };

/** Where the words of a change are: the quote and the position selectors of ADR-0006, on the text it was made on. */
export interface ProposalAnchor {
  readonly exact: string;
  readonly prefix: string;
  readonly suffix: string;
  readonly start: number;
}

/** The card a suggested note becomes: on which map, joined to which card, and what it rests on (ADR-0033). */
export interface ProposalCard {
  /** Project path of the map. */
  readonly map: string;
  /** The id of the card it is joined to, and the words on the line. */
  readonly to?: string;
  readonly label?: string;
  /** The reference it is based on, `<library>:<source>`, and the page. */
  readonly reference?: string;
  readonly page?: number;
}

/** Words that a change has in a row, outside a quotation, as a source of the project's libraries has them (ADR-0080 decision 6). */
export interface ProposalRepeat {
  /** The words, as the change has them. */
  readonly words: string;
  readonly count: number;
  readonly source: { readonly id: string; readonly title: string; readonly library: string };
}

/**
 * An answer to reviewers beside what they wrote (ADR-0023, amendment of 2026-12-26): how many points they made, and those that
 * the text does not quote whole.
 */
export interface ProposalQuotes {
  readonly points: number;
  /** `by`: the reviewer as the comments name them, when they do; `point`: its number among theirs. */
  readonly missing: readonly { readonly by?: string; readonly point: number }[];
}

export interface ProposalRecord {
  readonly schemaVersion: 1;
  readonly kind: "proposal";
  readonly id: string;
  readonly ts: string;
  readonly author: { readonly id: string; readonly kind: "agent" | "person" };
  /** Workspace-relative path of the file to change. */
  readonly target: { readonly path: string };
  readonly change: ProposalChange;
  /** Every item read, with its revision; must include the target. */
  readonly reads: readonly ProposalRead[];
  readonly rationale?: string;
  /** With it a `replace` is bound to its words, not to the revision of the target. */
  readonly anchor?: ProposalAnchor;
  /** The person's own words that asked for a change a rewording may not make (a number, a citation). */
  readonly asked?: string;
  /** The note goes on a map too. */
  readonly card?: ProposalCard;
  /** The language the words were put into, as a code (`en`): the change says the same as its quote (ADR-0022 decision 1). */
  readonly language?: string;
  /** The language the words were in, as it was read from them; absent when it could not be told. */
  readonly sourceLanguage?: string;
  /** The model that wrote it, `provider/id`. */
  readonly model?: string;
  /** The version of the instructions the model was given (ADR-0022 decision 7). */
  readonly promptVersion?: string;
  /** What it repeats of a source: such a change is kept to be seen, and it cannot be accepted. */
  readonly repeats?: readonly ProposalRepeat[];
  readonly quotes?: ProposalQuotes;
}

export interface ProposalDecisionRecord {
  readonly schemaVersion: 1;
  readonly kind: "proposal-decision";
  readonly id: string;
  readonly proposalId: string;
  readonly ts: string;
  /** `person` for accept and reject; `system` only records that a proposal went stale. */
  readonly decidedBy: "person" | "system";
  readonly decision: "accepted" | "rejected" | "stale";
  readonly reason?: string;
  /** For `stale`: each read whose revision no longer matches. */
  readonly changed?: readonly {
    readonly path: string;
    readonly recorded: ProposalRevision;
    readonly current: ProposalRevision;
  }[];
  /** For `accepted`: the target's revision after the change was written. */
  readonly resultRevision?: ProposalRevision;
  /** For `accepted`: true when the proposal's author was an agent. */
  readonly agentWritten?: boolean;
}

export const PROPOSAL_LIMITS = Object.freeze({
  maxReads: 200,
  maxTextBytes: 256_000,
  maxIdChars: 128,
});

const REVISION = /^(sha256:[0-9a-f]{64}|absent)$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** A workspace-relative path with no `..`, no absolute root and no backslashes. */
export function isSafeRelativePath(path: unknown): path is string {
  if (typeof path !== "string" || path.length === 0 || path.length > 1024) return false;
  if (path.startsWith("/") || path.includes("\\") || /^[A-Za-z]:/.test(path)) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

function text(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
  allowEmpty = true,
): void {
  if (typeof value !== "string") problems.push({ path, message: "must be a string" });
  else if (!allowEmpty && value.length === 0) problems.push({ path, message: "must not be empty" });
  else if (Buffer.byteLength(value) > PROPOSAL_LIMITS.maxTextBytes)
    problems.push({ path, message: `must be at most ${PROPOSAL_LIMITS.maxTextBytes} bytes` });
}

function id(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (typeof value !== "string" || !ID.test(value) || value.length > PROPOSAL_LIMITS.maxIdChars)
    problems.push({ path, message: "must be a safe id" });
}

function timestamp(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
    problems.push({ path, message: "must be an ISO timestamp" });
}

function header(value: Record<string, unknown>, kind: string, problems: ValidationProblem[]): void {
  if (value.schemaVersion !== 1) problems.push({ path: "$.schemaVersion", message: "must be 1" });
  if (value.kind !== kind) problems.push({ path: "$.kind", message: `must be ${kind}` });
  id(value.id, "$.id", problems);
  timestamp(value.ts, "$.ts", problems);
}

/** `en`, `pt-BR`. */
export const isLanguageCode = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(value);

/** Collects every problem; never throws. */
export function validateProposal(value: unknown): readonly ValidationProblem[] {
  if (!isObject(value)) return [{ path: "$", message: "must be an object" }];
  const problems: ValidationProblem[] = [];
  header(value, "proposal", problems);

  const author = value.author;
  if (!isObject(author) || typeof author.id !== "string" || author.id === "")
    problems.push({ path: "$.author.id", message: "must be a non-empty string" });
  if (!isObject(author) || (author.kind !== "agent" && author.kind !== "person"))
    problems.push({ path: "$.author.kind", message: "must be agent or person" });

  const target = isObject(value.target) ? value.target.path : undefined;
  if (!isSafeRelativePath(target))
    problems.push({ path: "$.target.path", message: "must be a safe workspace-relative path" });

  const change = value.change;
  if (!isObject(change)) problems.push({ path: "$.change", message: "must be an object" });
  else if (change.type === "replace") {
    text(change.quote, "$.change.quote", problems, false);
    text(change.prefix, "$.change.prefix", problems);
    text(change.suffix, "$.change.suffix", problems);
    text(change.replacement, "$.change.replacement", problems);
  } else if (change.type === "create") text(change.content, "$.change.content", problems);
  else problems.push({ path: "$.change.type", message: "must be replace or create" });

  if (!Array.isArray(value.reads) || value.reads.length === 0)
    problems.push({ path: "$.reads", message: "must list every item read, the target included" });
  else if (value.reads.length > PROPOSAL_LIMITS.maxReads)
    problems.push({
      path: "$.reads",
      message: `must have at most ${PROPOSAL_LIMITS.maxReads} items`,
    });
  else {
    const seen = new Set<string>();
    value.reads.forEach((read: unknown, i: number) => {
      const r = isObject(read) ? read : {};
      if (!isSafeRelativePath(r.path))
        problems.push({
          path: `$.reads[${i}].path`,
          message: "must be a safe workspace-relative path",
        });
      else if (seen.has(r.path))
        problems.push({ path: `$.reads[${i}].path`, message: "is listed twice" });
      else seen.add(r.path);
      if (typeof r.revision !== "string" || !REVISION.test(r.revision))
        problems.push({
          path: `$.reads[${i}].revision`,
          message: "must be sha256:<64 hex> or absent",
        });
    });
    if (typeof target === "string" && !seen.has(target))
      problems.push({ path: "$.reads", message: "must include the target's revision" });
  }

  if (value.rationale !== undefined) text(value.rationale, "$.rationale", problems);
  if (value.asked !== undefined) text(value.asked, "$.asked", problems, false);
  if (value.language !== undefined && !isLanguageCode(value.language))
    problems.push({ path: "$.language", message: "must be a language code" });
  if (value.sourceLanguage !== undefined && !isLanguageCode(value.sourceLanguage))
    problems.push({ path: "$.sourceLanguage", message: "must be a language code" });
  if (value.model !== undefined) text(value.model, "$.model", problems, false);
  if (value.promptVersion !== undefined)
    text(value.promptVersion, "$.promptVersion", problems, false);
  if (value.repeats !== undefined) {
    const repeats = Array.isArray(value.repeats) ? value.repeats : [];
    if (repeats.length === 0)
      problems.push({ path: "$.repeats", message: "must list the words that are repeated" });
    repeats.forEach((repeat: unknown, i: number) => {
      const { words, count, source } = isObject(repeat) ? repeat : {};
      text(words, `$.repeats[${i}].words`, problems, false);
      if (!Number.isInteger(count) || (count as number) < 1)
        problems.push({ path: `$.repeats[${i}].count`, message: "must be a number of words" });
      const from = isObject(source) ? source : {};
      for (const key of ["id", "title", "library"] as const)
        text(from[key], `$.repeats[${i}].source.${key}`, problems, key === "title");
    });
  }
  if (value.quotes !== undefined) {
    const { points, missing } = isObject(value.quotes) ? value.quotes : {};
    if (!Number.isInteger(points) || (points as number) < 1)
      problems.push({ path: "$.quotes.points", message: "must be a number of points" });
    if (!Array.isArray(missing))
      problems.push({ path: "$.quotes.missing", message: "must list the points that are missing" });
    else
      missing.forEach((one: unknown, i: number) => {
        const { by, point } = isObject(one) ? one : {};
        if (by !== undefined) text(by, `$.quotes.missing[${i}].by`, problems, false);
        if (!Number.isInteger(point) || (point as number) < 1)
          problems.push({ path: `$.quotes.missing[${i}].point`, message: "must be a number" });
      });
  }
  if (value.card !== undefined) {
    const card = isObject(value.card) ? value.card : {};
    text(card.map, "$.card.map", problems);
    for (const key of ["to", "label", "reference"] as const)
      if (card[key] !== undefined) text(card[key], `$.card.${key}`, problems);
    if (card.page !== undefined && (!Number.isInteger(card.page) || (card.page as number) < 1))
      problems.push({ path: "$.card.page", message: "must be a page number" });
  }
  if (value.anchor !== undefined) {
    const anchor = isObject(value.anchor) ? value.anchor : {};
    text(anchor.exact, "$.anchor.exact", problems, false);
    text(anchor.prefix, "$.anchor.prefix", problems);
    text(anchor.suffix, "$.anchor.suffix", problems);
    if (!Number.isInteger(anchor.start) || (anchor.start as number) < 0)
      problems.push({ path: "$.anchor.start", message: "must be an offset" });
  }
  return problems;
}

/** Collects every problem; never throws. */
export function validateProposalDecision(value: unknown): readonly ValidationProblem[] {
  if (!isObject(value)) return [{ path: "$", message: "must be an object" }];
  const problems: ValidationProblem[] = [];
  header(value, "proposal-decision", problems);
  id(value.proposalId, "$.proposalId", problems);
  const decision = value.decision;
  if (decision !== "accepted" && decision !== "rejected" && decision !== "stale")
    problems.push({ path: "$.decision", message: "must be accepted, rejected or stale" });
  const expected = decision === "stale" ? "system" : "person";
  if (value.decidedBy !== expected)
    problems.push({
      path: "$.decidedBy",
      message: `must be ${expected} for a ${String(decision)} decision`,
    });
  if (value.reason !== undefined) text(value.reason, "$.reason", problems);
  if (decision === "accepted") {
    if (typeof value.resultRevision !== "string" || !REVISION.test(value.resultRevision))
      problems.push({ path: "$.resultRevision", message: "must record the revision written" });
    if (typeof value.agentWritten !== "boolean")
      problems.push({ path: "$.agentWritten", message: "must say whether an agent wrote it" });
  }
  if (decision === "stale") {
    if (!Array.isArray(value.changed) || value.changed.length === 0)
      problems.push({ path: "$.changed", message: "must list what changed" });
    else
      value.changed.forEach((entry: unknown, i: number) => {
        const c = isObject(entry) ? entry : {};
        if (!isSafeRelativePath(c.path))
          problems.push({ path: `$.changed[${i}].path`, message: "must be a safe path" });
        for (const key of ["recorded", "current"])
          if (typeof c[key] !== "string" || !REVISION.test(c[key] as string))
            problems.push({
              path: `$.changed[${i}].${key}`,
              message: "must be sha256:<64 hex> or absent",
            });
      });
  }
  return problems;
}
