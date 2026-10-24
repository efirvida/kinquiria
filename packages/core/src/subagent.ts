/**
 * What a subagent hands back — ARCHITECTURE.md 9.4, 9.2 and ADR-0001.
 *
 * The parent never sees a subagent's full result, only a declaration of what happened and ids to
 * read from files and the ledger. A failure is a report with a reason, never an omission. A scout
 * points at `path:line`; a verifier judges per check dimension and revision, declares how it was
 * separated from the author, and has no field in which a global "verified" could be said. All
 * reports are bounded so they fit the parent's context budget.
 */

import { ALL_CHECK_DIMENSIONS, ALL_CHECK_OUTCOMES, REVIEW_EXPOSURE } from "./checks.js";
import type { ValidationProblem } from "./events.js";

export const SUBAGENT_REPORT_LIMITS = Object.freeze({
  /** About 2k tokens of JSON, the scout's budget in 9.6. */
  maxBytes: 8000,
  maxIds: 100,
  maxFindings: 40,
  maxJudgements: 40,
  maxNoteChars: 300,
  maxReasonChars: 500,
});

export interface SubagentReport {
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

export interface VerifierJudgement {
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
export interface VerifierReport extends SubagentReport {
  readonly judgements: readonly VerifierJudgement[];
  readonly separation: ReviewSeparation;
}

const BASE_KEYS = [
  "ok",
  "artifactIds",
  "claimIds",
  "derivationIds",
  "checksRun",
  "checksFailed",
  "blockedReason",
  "nextStep",
];
const REF = /^[^\s:]+:\d+(?:-\d+)?$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const text = (value: unknown) => typeof value === "string" && value.trim() !== "";

function ids(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!Array.isArray(value)) {
    problems.push({ path, message: "must be an array of ids" });
    return;
  }
  if (value.length > SUBAGENT_REPORT_LIMITS.maxIds) {
    problems.push({ path, message: `at most ${SUBAGENT_REPORT_LIMITS.maxIds} ids` });
  }
  value.forEach((item, index) => {
    if (!text(item) || /\s/.test(item as string)) {
      problems.push({ path: `${path}[${index}]`, message: "must be an id string, not content" });
    }
  });
}

function base(
  value: Record<string, unknown>,
  extraKeys: readonly string[],
  problems: ValidationProblem[],
): void {
  if (typeof value.ok !== "boolean")
    problems.push({ path: "$.ok", message: "is required and must be a boolean" });
  for (const key of ["artifactIds", "claimIds", "derivationIds", "checksRun", "checksFailed"]) {
    if (value[key] === undefined) problems.push({ path: `$.${key}`, message: "is required" });
    else ids(value[key], `$.${key}`, problems);
  }
  if (value.ok === false && !text(value.blockedReason)) {
    problems.push({
      path: "$.blockedReason",
      message: "is required when ok is false: a failure is recorded, not omitted",
    });
  }
  for (const key of ["blockedReason", "nextStep"]) {
    // A blank blockedReason on a failed run was already reported as missing.
    if (key === "blockedReason" && value.ok === false) continue;
    if (value[key] !== undefined && !text(value[key]))
      problems.push({ path: `$.${key}`, message: "must be a non-empty string" });
  }
  const allowed = new Set([...BASE_KEYS, ...extraKeys]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key))
      problems.push({ path: `$.${key}`, message: "is not part of the report" });
  }
  if (JSON.stringify(value).length > SUBAGENT_REPORT_LIMITS.maxBytes) {
    problems.push({
      path: "$",
      message: `report exceeds ${SUBAGENT_REPORT_LIMITS.maxBytes} bytes: hand over files and ids, not content`,
    });
  }
}

/** Validate the report every subagent returns. */
export function validateSubagentReport(value: unknown): readonly ValidationProblem[] {
  if (!isObject(value)) return [{ path: "$", message: "report must be an object" }];
  const problems: ValidationProblem[] = [];
  base(value, [], problems);
  return problems;
}

/** Validate a scout's report: the base report plus findings that point at `path:line`. */
export function validateScoutReport(value: unknown): readonly ValidationProblem[] {
  if (!isObject(value)) return [{ path: "$", message: "report must be an object" }];
  const problems: ValidationProblem[] = [];
  base(value, ["findings"], problems);
  if (!Array.isArray(value.findings)) {
    problems.push({ path: "$.findings", message: "is required and must be an array" });
    return problems;
  }
  if (value.findings.length > SUBAGENT_REPORT_LIMITS.maxFindings) {
    problems.push({
      path: "$.findings",
      message: `at most ${SUBAGENT_REPORT_LIMITS.maxFindings} findings`,
    });
  }
  value.findings.forEach((finding, index) => {
    const at = `$.findings[${index}]`;
    if (!isObject(finding)) {
      problems.push({ path: at, message: "must be an object" });
      return;
    }
    if (typeof finding.ref !== "string" || !REF.test(finding.ref)) {
      problems.push({ path: `${at}.ref`, message: "must be path:line or path:start-end" });
    }
    if (
      finding.symbol !== undefined &&
      (!text(finding.symbol) || (finding.symbol as string).length > 120)
    ) {
      problems.push({
        path: `${at}.symbol`,
        message: "must be a non-empty literal of at most 120 characters",
      });
    }
    if (
      !text(finding.note) ||
      (finding.note as string).length > SUBAGENT_REPORT_LIMITS.maxNoteChars
    ) {
      problems.push({
        path: `${at}.note`,
        message: `must be a note of at most ${SUBAGENT_REPORT_LIMITS.maxNoteChars} characters`,
      });
    }
  });
  return problems;
}

/** Validate a verifier's report: judgements per dimension and revision, and the separation in place. */
export function validateVerifierReport(value: unknown): readonly ValidationProblem[] {
  if (!isObject(value)) return [{ path: "$", message: "report must be an object" }];
  const problems: ValidationProblem[] = [];
  base(value, ["judgements", "separation"], problems);

  if (!Array.isArray(value.judgements)) {
    problems.push({ path: "$.judgements", message: "is required and must be an array" });
  } else {
    if (value.judgements.length > SUBAGENT_REPORT_LIMITS.maxJudgements) {
      problems.push({
        path: "$.judgements",
        message: `at most ${SUBAGENT_REPORT_LIMITS.maxJudgements} judgements`,
      });
    }
    value.judgements.forEach((judgement, index) => {
      const at = `$.judgements[${index}]`;
      if (!isObject(judgement)) {
        problems.push({ path: at, message: "must be an object" });
        return;
      }
      const subject = judgement.subject;
      if (!isObject(subject) || !text(subject.kind) || !text(subject.id)) {
        problems.push({ path: `${at}.subject`, message: "must name kind and id" });
      } else if (!text(subject.revision)) {
        problems.push({
          path: `${at}.subject.revision`,
          message: "is required: a judgement is bound to one revision",
        });
      }
      if (!(ALL_CHECK_DIMENSIONS as readonly unknown[]).includes(judgement.dimension)) {
        problems.push({
          path: `${at}.dimension`,
          message: `must be one of ${ALL_CHECK_DIMENSIONS.join(", ")}`,
        });
      }
      if (!(ALL_CHECK_OUTCOMES as readonly unknown[]).includes(judgement.outcome)) {
        problems.push({
          path: `${at}.outcome`,
          message: `must be one of ${ALL_CHECK_OUTCOMES.join(", ")}`,
        });
      }
      if (
        !text(judgement.reason) ||
        (judgement.reason as string).length > SUBAGENT_REPORT_LIMITS.maxReasonChars
      ) {
        problems.push({
          path: `${at}.reason`,
          message: `must be a reason of at most ${SUBAGENT_REPORT_LIMITS.maxReasonChars} characters`,
        });
      }
      if (!Array.isArray(judgement.limitations) || !judgement.limitations.every(text)) {
        problems.push({
          path: `${at}.limitations`,
          message: "must be an array of non-empty strings (it may be empty)",
        });
      }
    });
  }

  const separation = value.separation;
  if (!isObject(separation)) {
    problems.push({
      path: "$.separation",
      message: "is required: declare how the review was separated from the author",
    });
  } else {
    if (!(Object.values(REVIEW_EXPOSURE) as unknown[]).includes(separation.exposure)) {
      problems.push({
        path: "$.separation.exposure",
        message: `must be one of ${Object.values(REVIEW_EXPOSURE).join(", ")}`,
      });
    }
    if (typeof separation.contextSeparated !== "boolean") {
      problems.push({ path: "$.separation.contextSeparated", message: "must be a boolean" });
    }
    if (
      typeof separation.sameModelFamily !== "boolean" &&
      separation.sameModelFamily !== "unknown"
    ) {
      problems.push({
        path: "$.separation.sameModelFamily",
        message: 'must be true, false or "unknown"',
      });
    }
  }
  return problems;
}
