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

export type WorkerReport = SubagentReport;
export interface WriterReport extends SubagentReport {
  readonly usedClaimIds: readonly string[];
  readonly introducedNoNewClaims: true;
  readonly ungrounded: readonly string[];
}
export interface CriticReport extends SubagentReport {
  readonly judgements: readonly (VerifierJudgement & {
    readonly dimension: "methodological-assessment";
  })[];
  readonly separation: ReviewSeparation;
}
export interface JudgeItem {
  readonly subject: VerifierJudgement["subject"];
  readonly dimension: VerifierJudgement["dimension"];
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
const REF = /^[^\s:]+:\d+(?:-\d+)?$/;

// JSON Schema covers structure; validators also enforce serialized byte budget and
// cross-field semantics (claim inclusion and monotonic thinking escalation).
export interface ReportJsonSchema {
  type?: string;
  properties?: Record<string, ReportJsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: ReportJsonSchema;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  enum?: readonly unknown[];
  const?: unknown;
  if?: ReportJsonSchema;
  then?: ReportJsonSchema;
}
const nonempty = { type: "string", minLength: 1, pattern: "\\S" };
const bounded = (maxLength: number) => ({ ...nonempty, maxLength });
const array = (items: ReportJsonSchema, maxItems?: number) => ({
  type: "array",
  items,
  ...(maxItems === undefined ? {} : { maxItems }),
});
const shape = (
  properties: Record<string, ReportJsonSchema>,
  required = Object.keys(properties),
) => ({ type: "object", properties, required, additionalProperties: false });
const idList = array({ ...nonempty, pattern: "^\\S+$" }, SUBAGENT_REPORT_LIMITS.maxIds);
const noteList = array(
  bounded(SUBAGENT_REPORT_LIMITS.maxReasonChars),
  SUBAGENT_REPORT_LIMITS.maxJudgements,
);
const subjectSchema = shape({ kind: nonempty, id: nonempty, revision: nonempty });
const separationSchema = shape({
  exposure: { enum: Object.values(REVIEW_EXPOSURE) },
  contextSeparated: { type: "boolean" },
  sameModelFamily: { enum: [true, false, "unknown"] },
});
const judgementSchema = (dimensions: readonly string[]) =>
  shape({
    subject: subjectSchema,
    dimension: { enum: dimensions },
    outcome: { enum: ALL_CHECK_OUTCOMES },
    reason: bounded(SUBAGENT_REPORT_LIMITS.maxReasonChars),
    limitations: array(nonempty),
  });
const baseProperties = {
  ok: { type: "boolean" },
  artifactIds: idList,
  claimIds: idList,
  derivationIds: idList,
  checksRun: idList,
  checksFailed: idList,
  blockedReason: nonempty,
  nextStep: nonempty,
  thinkingRaised: array(
    shape({
      from: { enum: ["low", "medium", "high"] },
      to: { enum: ["low", "medium", "high"] },
      reason: bounded(500),
    }),
    10,
  ),
};
const reportSchema = (extra: Record<string, ReportJsonSchema>) => ({
  ...shape({ ...baseProperties, ...extra }, [
    "ok",
    "artifactIds",
    "claimIds",
    "derivationIds",
    "checksRun",
    "checksFailed",
    ...Object.keys(extra),
  ]),
  if: { properties: { ok: { const: false } }, required: ["ok"] },
  // biome-ignore lint/suspicious/noThenProperty: JSON Schema conditional keyword, not a thenable.
  then: { required: ["blockedReason"] },
});
export const WORKER_REPORT_SCHEMA = reportSchema({});
export const SCOUT_REPORT_SCHEMA = reportSchema({
  findings: array(
    shape(
      {
        ref: { type: "string", pattern: REF.source },
        note: bounded(SUBAGENT_REPORT_LIMITS.maxNoteChars),
        symbol: bounded(120),
      },
      ["ref", "note"],
    ),
    SUBAGENT_REPORT_LIMITS.maxFindings,
  ),
});
export const WRITER_REPORT_SCHEMA = reportSchema({
  usedClaimIds: idList,
  introducedNoNewClaims: { const: true },
  ungrounded: noteList,
});
export const VERIFIER_REPORT_SCHEMA = reportSchema({
  judgements: array(judgementSchema(ALL_CHECK_DIMENSIONS), SUBAGENT_REPORT_LIMITS.maxJudgements),
  separation: separationSchema,
});
export const CRITIC_REPORT_SCHEMA = reportSchema({
  judgements: array(
    judgementSchema(["methodological-assessment"]),
    SUBAGENT_REPORT_LIMITS.maxJudgements,
  ),
  separation: separationSchema,
});
export const JUDGE_REPORT_SCHEMA = reportSchema({
  items: array(
    shape({
      subject: subjectSchema,
      dimension: { enum: ALL_CHECK_DIMENSIONS },
      agreements: noteList,
      disagreements: array(shape({ reviewer: nonempty, position: bounded(500) }), 40),
      possibleCorrelatedError: noteList,
      limitations: noteList,
    }),
    SUBAGENT_REPORT_LIMITS.maxJudgements,
  ),
});
export const SUBAGENT_REPORT_SCHEMAS = {
  scout: SCOUT_REPORT_SCHEMA,
  reader: WORKER_REPORT_SCHEMA,
  analyst: WORKER_REPORT_SCHEMA,
  writer: WRITER_REPORT_SCHEMA,
  verifier: VERIFIER_REPORT_SCHEMA,
  critic: CRITIC_REPORT_SCHEMA,
  judge: JUDGE_REPORT_SCHEMA,
};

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

function unknownFields(
  value: unknown,
  schema: ReportJsonSchema,
  path: string,
  problems: ValidationProblem[],
): void {
  if (Array.isArray(value) && schema.items)
    value.forEach((item, i) => {
      unknownFields(item, schema.items as ReportJsonSchema, `${path}[${i}]`, problems);
    });
  if (!isObject(value) || !schema.properties) return;
  for (const key of Object.keys(value)) {
    const child = schema.properties[key];
    if (!child && schema.additionalProperties === false)
      problems.push({ path: `${path}.${key}`, message: "is not part of the report" });
    else if (child) unknownFields(value[key], child, `${path}.${key}`, problems);
  }
}

function base(
  value: Record<string, unknown>,
  extraKeys: readonly string[],
  problems: ValidationProblem[],
): void {
  const schema = extraKeys.includes("findings")
    ? SCOUT_REPORT_SCHEMA
    : extraKeys.includes("judgements")
      ? VERIFIER_REPORT_SCHEMA
      : extraKeys.includes("items")
        ? JUDGE_REPORT_SCHEMA
        : WRITER_REPORT_SCHEMA;
  for (const key of extraKeys) {
    const child = schema.properties[key];
    if (child) unknownFields(value[key], child, `$.${key}`, problems);
  }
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
  if (value.thinkingRaised !== undefined) {
    const levels = ["low", "medium", "high"];
    if (!Array.isArray(value.thinkingRaised) || value.thinkingRaised.length > 10) {
      problems.push({ path: "$.thinkingRaised", message: "must be an array of at most 10 raises" });
    } else {
      value.thinkingRaised.forEach((raise, i) => {
        if (
          !isObject(raise) ||
          !levels.includes(raise.from as string) ||
          !levels.includes(raise.to as string) ||
          levels.indexOf(raise.to as string) <= levels.indexOf(raise.from as string) ||
          !text(raise.reason) ||
          (raise.reason as string).length > 500 ||
          Object.keys(raise).some((k) => !["from", "to", "reason"].includes(k))
        ) {
          problems.push({
            path: `$.thinkingRaised[${i}]`,
            message: "must raise low/medium/high with a bounded reason",
          });
        }
      });
    }
  }
  const allowed = new Set([...BASE_KEYS, ...extraKeys]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key))
      problems.push({ path: `$.${key}`, message: "is not part of the report" });
  }
  if (new TextEncoder().encode(JSON.stringify(value)).length > SUBAGENT_REPORT_LIMITS.maxBytes) {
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

export const validateWorkerReport = validateSubagentReport;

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

function notes(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!Array.isArray(value) || value.length > 40 || !value.every((n) => text(n) && n.length <= 500))
    problems.push({
      path,
      message: "must be at most 40 non-empty notes of at most 500 characters",
    });
}

export function validateWriterReport(value: unknown): readonly ValidationProblem[] {
  if (!isObject(value)) return [{ path: "$", message: "report must be an object" }];
  const problems: ValidationProblem[] = [];
  base(value, ["usedClaimIds", "introducedNoNewClaims", "ungrounded"], problems);
  ids(value.usedClaimIds, "$.usedClaimIds", problems);
  const usedClaimIds = value.usedClaimIds;
  if (
    Array.isArray(usedClaimIds) &&
    Array.isArray(value.claimIds) &&
    value.claimIds.some((id) => !usedClaimIds.includes(id))
  )
    problems.push({ path: "$.usedClaimIds", message: "must include every reported claim id" });
  if (value.introducedNoNewClaims !== true)
    problems.push({ path: "$.introducedNoNewClaims", message: "must declare true" });
  notes(value.ungrounded, "$.ungrounded", problems);
  return problems;
}

export function validateCriticReport(value: unknown): readonly ValidationProblem[] {
  const problems = [...validateVerifierReport(value)];
  if (isObject(value) && Array.isArray(value.judgements))
    value.judgements.forEach((j, i) => {
      if (isObject(j) && j.dimension !== "methodological-assessment")
        problems.push({
          path: `$.judgements[${i}].dimension`,
          message: "critic judges methodological-assessment",
        });
    });
  return problems;
}

export function validateJudgeReport(value: unknown): readonly ValidationProblem[] {
  if (!isObject(value)) return [{ path: "$", message: "report must be an object" }];
  const problems: ValidationProblem[] = [];
  base(value, ["items"], problems);
  if (!Array.isArray(value.items) || value.items.length > 40) {
    problems.push({ path: "$.items", message: "must be an array of at most 40 items" });
    return problems;
  }
  value.items.forEach((item, i) => {
    const at = `$.items[${i}]`;
    if (!isObject(item)) {
      problems.push({ path: at, message: "must be an object" });
      return;
    }
    const subject = item.subject;
    if (!isObject(subject) || !text(subject.kind) || !text(subject.id) || !text(subject.revision))
      problems.push({ path: `${at}.subject`, message: "must name kind, id and revision" });
    if (!(ALL_CHECK_DIMENSIONS as readonly unknown[]).includes(item.dimension))
      problems.push({ path: `${at}.dimension`, message: "unknown check dimension" });
    for (const key of ["agreements", "possibleCorrelatedError", "limitations"])
      notes(item[key], `${at}.${key}`, problems);
    if (
      !Array.isArray(item.disagreements) ||
      item.disagreements.length > 40 ||
      !item.disagreements.every(
        (d) =>
          isObject(d) &&
          text(d.reviewer) &&
          text(d.position) &&
          (d.position as string).length <= 500 &&
          Object.keys(d).every((k) => ["reviewer", "position"].includes(k)),
      )
    )
      problems.push({
        path: `${at}.disagreements`,
        message: "must attribute bounded positions to reviewers",
      });
    for (const key of Object.keys(item))
      if (
        ![
          "subject",
          "dimension",
          "agreements",
          "disagreements",
          "possibleCorrelatedError",
          "limitations",
        ].includes(key)
      )
        problems.push({ path: `${at}.${key}`, message: "is not part of the map; no verdict" });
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
