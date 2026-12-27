/**
 * What a subagent hands back — ADR-0001.
 *
 * The parent never sees a subagent's full result, only a declaration of what happened and ids to
 * read from files and the ledger. A failure is a report with a reason, never an omission. A scout
 * points at `path:line`; a reviewer judges per check dimension and revision, declares how it was
 * separated from the author, and has no field in which a global "verified" could be said. All
 * reports are bounded so they fit the parent's context budget.
 */

import { ALL_CHECK_DIMENSIONS, ALL_CHECK_OUTCOMES, REVIEW_EXPOSURE } from "./checks.js";
import type { ValidationProblem } from "./events.js";
import { isPlainObject as isObject } from "./guards.js";
import {
  choice,
  type Format,
  fields,
  list,
  type MessageSchema,
  messageProblems,
  recordId,
  words,
  yesNo,
} from "./message-format.js";

export const SUBAGENT_REPORT_LIMITS = Object.freeze({
  /** About 2k tokens of JSON, the scout's budget in 9.6. */
  maxBytes: 8000,
  maxIds: 100,
  maxFindings: 40,
  maxJudgements: 40,
  maxNoteChars: 300,
  maxReasonChars: 500,
});

export type ReportThinking = "low" | "medium" | "high";
export interface ThinkingRaised {
  readonly from: ReportThinking;
  readonly to: ReportThinking;
  readonly reason: string;
}

export interface SubagentReport {
  readonly thinkingRaised?: readonly ThinkingRaised[];
  readonly ok: boolean;
  readonly artifactIds: readonly string[];
  readonly claimIds: readonly string[];
  readonly derivationIds: readonly string[];
  readonly checksRun: readonly string[];
  readonly checksFailed: readonly string[];
  /** Required when `ok` is false. */
  readonly blockedReason?: string;
  readonly nextStep?: string;
}

export interface ScoutFinding {
  /** `path:line` or `path:start-end`. */
  readonly ref: string;
  readonly note: string;
  /** An exact identifier or string that appears on the cited line(s); lets the reference be checked mechanically. */
  readonly symbol?: string;
}
export interface ScoutReport extends SubagentReport {
  readonly findings: readonly ScoutFinding[];
}

export interface ReviewerJudgement {
  readonly subject: { readonly kind: string; readonly id: string; readonly revision: string };
  readonly dimension: (typeof ALL_CHECK_DIMENSIONS)[number];
  readonly outcome: (typeof ALL_CHECK_OUTCOMES)[number];
  readonly reason: string;
  readonly limitations: readonly string[];
}
export interface ReviewSeparation {
  readonly exposure: (typeof REVIEW_EXPOSURE)[keyof typeof REVIEW_EXPOSURE];
  readonly contextSeparated: boolean;
  /** `"unknown"` is an honest answer; leaving it out is not. */
  readonly sameModelFamily: boolean | "unknown";
}
export interface ReviewerReport extends SubagentReport {
  readonly judgements: readonly ReviewerJudgement[];
  readonly separation: ReviewSeparation;
}

export type WorkerReport = SubagentReport;
export interface WriterReport extends SubagentReport {
  readonly usedClaimIds: readonly string[];
  readonly introducedNoNewClaims: true;
  readonly ungrounded: readonly string[];
}
export interface JudgeItem {
  readonly subject: ReviewerJudgement["subject"];
  readonly dimension: ReviewerJudgement["dimension"];
  readonly agreements: readonly string[];
  readonly disagreements: readonly { readonly reviewer: string; readonly position: string }[];
  readonly possibleCorrelatedError: readonly string[];
  readonly limitations: readonly string[];
}
export interface JudgeReport extends SubagentReport {
  readonly items: readonly JudgeItem[];
}

const BASE_KEYS = [
  "thinkingRaised",
  "ok",
  "artifactIds",
  "claimIds",
  "derivationIds",
  "checksRun",
  "checksFailed",
  "blockedReason",
  "nextStep",
];
const REF = "^[^\\s:]+:\\d+(?:-\\d+)?$";

const { maxIds, maxFindings, maxJudgements, maxNoteChars, maxReasonChars, maxBytes } =
  SUBAGENT_REPORT_LIMITS;
/** Words with no limit of their own: the report has one. */
const free = (description?: string) => words(maxBytes, description);
const ids = list(recordId(), { max: maxIds });
const notes = list(words(maxReasonChars), { max: maxJudgements });
const subject = fields({ kind: free(), id: free(), revision: free() });
const LEVELS = ["low", "medium", "high"] as const;

const report = <E extends Readonly<Record<string, Format<unknown>>>>(extra: E) =>
  fields(
    {
      ok: yesNo(),
      artifactIds: ids,
      claimIds: ids,
      derivationIds: ids,
      checksRun: ids,
      checksFailed: ids,
      ...extra,
    },
    {
      blockedReason: free("Required when ok is false"),
      nextStep: free(),
      thinkingRaised: list(
        fields({ from: choice(LEVELS), to: choice(LEVELS), reason: words(maxReasonChars) }),
        { max: 10 },
      ),
    },
  ).schema;

export const WORKER_REPORT_SCHEMA = report({});
export const SCOUT_REPORT_SCHEMA = report({
  findings: list(
    fields(
      {
        ref: { schema: { type: "string", pattern: REF, description: "path:line or path:from-to" } },
        note: words(maxNoteChars),
      },
      { symbol: words(120, "A literal that the cited lines contain") },
    ),
    { max: maxFindings },
  ),
});
export const WRITER_REPORT_SCHEMA = report({
  usedClaimIds: ids,
  introducedNoNewClaims: { schema: { enum: [true] } },
  ungrounded: notes,
});
export const REVIEWER_REPORT_SCHEMA = report({
  judgements: list(
    fields({
      subject,
      dimension: choice(ALL_CHECK_DIMENSIONS),
      outcome: choice(ALL_CHECK_OUTCOMES),
      reason: words(maxReasonChars),
      limitations: list(free(), { max: maxJudgements }),
    }),
    { max: maxJudgements },
  ),
  separation: fields({
    exposure: choice(Object.values(REVIEW_EXPOSURE)),
    contextSeparated: yesNo(),
    sameModelFamily: { schema: { enum: [true, false, "unknown"] } },
  }),
});
export const JUDGE_REPORT_SCHEMA = report({
  items: list(
    fields({
      subject,
      dimension: choice(ALL_CHECK_DIMENSIONS),
      agreements: notes,
      disagreements: list(fields({ reviewer: free(), position: words(maxReasonChars) }), {
        max: maxJudgements,
      }),
      possibleCorrelatedError: notes,
      limitations: notes,
    }),
    { max: maxJudgements },
  ),
});
export const SUBAGENT_REPORT_SCHEMAS = {
  scout: SCOUT_REPORT_SCHEMA,
  reader: WORKER_REPORT_SCHEMA,
  analyst: WORKER_REPORT_SCHEMA,
  writer: WRITER_REPORT_SCHEMA,
  reviewer: REVIEWER_REPORT_SCHEMA,
  judge: JUDGE_REPORT_SCHEMA,
};

/** The shape of a report, and what a schema cannot say of one. */
function reportProblems(schema: MessageSchema, value: unknown): ValidationProblem[] {
  const problems = messageProblems(schema, value);
  if (!isObject(value)) return problems;
  if (value.ok === false && value.blockedReason === undefined)
    problems.push({
      path: "$.blockedReason",
      message: "is required when ok is false: a failure is recorded, not omitted",
    });
  const level = (one: unknown) => (LEVELS as readonly unknown[]).indexOf(one);
  for (const [i, raise] of (Array.isArray(value.thinkingRaised)
    ? value.thinkingRaised
    : []
  ).entries())
    if (isObject(raise) && level(raise.to) <= level(raise.from))
      problems.push({ path: `$.thinkingRaised[${i}].to`, message: "must be above from" });
  if (new TextEncoder().encode(JSON.stringify(value)).length > maxBytes)
    problems.push({
      path: "$",
      message: `report exceeds ${maxBytes} bytes: hand over files and ids, not content`,
    });
  return problems;
}

type Validate = (value: unknown) => readonly ValidationProblem[];
/** The report every subagent returns. */
export const validateSubagentReport: Validate = (value) =>
  reportProblems(WORKER_REPORT_SCHEMA, value);
export const validateWorkerReport = validateSubagentReport;
export const validateScoutReport: Validate = (value) => reportProblems(SCOUT_REPORT_SCHEMA, value);
export const validateReviewerReport: Validate = (value) =>
  reportProblems(REVIEWER_REPORT_SCHEMA, value);
export const validateJudgeReport: Validate = (value) => reportProblems(JUDGE_REPORT_SCHEMA, value);
export const validateWriterReport: Validate = (value) => {
  const problems = reportProblems(WRITER_REPORT_SCHEMA, value);
  if (!isObject(value)) return problems;
  const { usedClaimIds, claimIds } = value;
  if (
    Array.isArray(usedClaimIds) &&
    Array.isArray(claimIds) &&
    claimIds.some((id) => !usedClaimIds.includes(id))
  )
    problems.push({ path: "$.usedClaimIds", message: "must include every reported claim id" });
  return problems;
};
