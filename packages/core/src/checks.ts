/**
 * Scoped, version-bound checks — ADR-0001, ARCHITECTURE.md §12.3.
 *
 * A check is a first-class record: one dimension, one subject revision, one
 * procedure, one outcome. There is no global scientific `verified`, and no
 * outcome is derived by combining dimensions.
 */

import { ALL_ENTITY_KINDS, type EntityKind } from "./entities.js";
import type { ValidationProblem } from "./events.js";

/** The four dimensions. A `pass` in one says nothing about the others. */
export const CHECK_DIMENSION = {
  /** The locator resolves and matches the exact asset revision (ADR-0006). */
  locatorValidity: "locator-validity",
  /** The evidence supports, refutes or merely mentions the claim, under its scope. */
  semanticSupport: "semantic-support",
  /** A recorded execution reproduces the result within declared tolerances. */
  executionReproduction: "execution-reproduction",
  /** Assumptions, design, uncertainty and inferential scope under a domain profile. */
  methodologicalAssessment: "methodological-assessment",
} as const;

export type CheckDimension = (typeof CHECK_DIMENSION)[keyof typeof CHECK_DIMENSION];

export const ALL_CHECK_DIMENSIONS: readonly CheckDimension[] = Object.freeze(
  Object.values(CHECK_DIMENSION),
);

/**
 * Whether the check's criterion was met, not whether the claim is true.
 * `not_run` = not attempted (including not applicable, with a reason);
 * `inconclusive` = attempted without a sufficient resolution.
 */
export const CHECK_OUTCOME = {
  pass: "pass",
  fail: "fail",
  inconclusive: "inconclusive",
  notRun: "not_run",
} as const;

export type CheckOutcome = (typeof CHECK_OUTCOME)[keyof typeof CHECK_OUTCOME];

export const ALL_CHECK_OUTCOMES: readonly CheckOutcome[] = Object.freeze(
  Object.values(CHECK_OUTCOME),
);

/**
 * What the reviewer had seen. Separation is recorded, never presumed to make
 * reviews independent.
 */
export const REVIEW_EXPOSURE = {
  /** Did not see the author's rationale or earlier judgments. */
  blind: "blind",
  /** Saw the author's rationale or earlier judgments. */
  exposed: "exposed",
  /** A deterministic tool; exposure does not apply. */
  mechanical: "mechanical",
} as const;

export type ReviewExposure = (typeof REVIEW_EXPOSURE)[keyof typeof REVIEW_EXPOSURE];

/** An entity pinned to the exact revision a check examined. */
export interface RevisionRef {
  readonly kind: EntityKind;
  readonly id: string;
  /** Content hash or revision id. A check never applies to "whatever is current". */
  readonly revision: string;
}

export interface CheckRecord {
  readonly id: string;
  readonly dimension: CheckDimension;
  readonly subject: RevisionRef;
  /** Inputs and dependencies at their exact revisions. A change makes the check inapplicable to the new revision. */
  readonly inputs: readonly RevisionRef[];
  /** The criterion and its version, fixed before the comparison. */
  readonly procedure: { readonly id: string; readonly version: string };
  readonly performedBy: {
    readonly id: string;
    readonly model?: string;
    readonly exposure: ReviewExposure;
  };
  readonly outcome: CheckOutcome;
  readonly reason: string;
  readonly limitations: readonly string[];
  /** Pointer to the retained evidence: a log, a region crop, a comparison report. */
  readonly evidence?: string;
  /** Which item of the evidence file this check corresponds to (e.g. a row or id inside a judge's responses file). */
  readonly evidenceItem?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function checkRevisionRef(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!isPlainObject(value)) {
    problems.push({ path, message: "must be an object" });
    return;
  }
  if (!ALL_ENTITY_KINDS.includes(value.kind as EntityKind)) {
    problems.push({ path: `${path}.kind`, message: `unknown entity kind: ${String(value.kind)}` });
  }
  if (!isNonEmptyString(value.id)) {
    problems.push({ path: `${path}.id`, message: "must be a non-empty string" });
  }
  if (!isNonEmptyString(value.revision)) {
    problems.push({ path: `${path}.revision`, message: "must pin the exact revision examined" });
  }
}

/** Validate a check record's structure, collecting every problem. */
export function validateCheck(value: unknown): readonly ValidationProblem[] {
  if (!isPlainObject(value)) {
    return [{ path: "$", message: "check must be an object" }];
  }
  const problems: ValidationProblem[] = [];

  if (!isNonEmptyString(value.id))
    problems.push({ path: "$.id", message: "must be a non-empty string" });

  if (!ALL_CHECK_DIMENSIONS.includes(value.dimension as CheckDimension)) {
    problems.push({
      path: "$.dimension",
      message: `unknown check dimension: ${String(value.dimension)}`,
    });
  }

  checkRevisionRef(value.subject, "$.subject", problems);

  if (!Array.isArray(value.inputs)) {
    problems.push({ path: "$.inputs", message: "must be an array of revision references" });
  } else {
    value.inputs.forEach((input, index) => {
      checkRevisionRef(input, `$.inputs[${index}]`, problems);
    });
  }

  if (!isPlainObject(value.procedure)) {
    problems.push({ path: "$.procedure", message: "must be an object" });
  } else {
    if (!isNonEmptyString(value.procedure.id)) {
      problems.push({ path: "$.procedure.id", message: "must identify the criterion" });
    }
    if (!isNonEmptyString(value.procedure.version)) {
      problems.push({ path: "$.procedure.version", message: "must version the criterion" });
    }
  }

  if (!isPlainObject(value.performedBy)) {
    problems.push({ path: "$.performedBy", message: "must be an object" });
  } else {
    if (!isNonEmptyString(value.performedBy.id)) {
      problems.push({ path: "$.performedBy.id", message: "must be a non-empty string" });
    }
    if (!Object.values(REVIEW_EXPOSURE).includes(value.performedBy.exposure as ReviewExposure)) {
      problems.push({
        path: "$.performedBy.exposure",
        message: `unknown exposure: ${String(value.performedBy.exposure)}`,
      });
    }
  }

  if (!ALL_CHECK_OUTCOMES.includes(value.outcome as CheckOutcome)) {
    problems.push({
      path: "$.outcome",
      message: `unknown outcome: ${String(value.outcome)}; there is no global verified`,
    });
  }

  if (!isNonEmptyString(value.reason)) {
    problems.push({
      path: "$.reason",
      message: "every outcome, including not_run, needs a reason",
    });
  }

  if (
    !Array.isArray(value.limitations) ||
    !value.limitations.every((item) => typeof item === "string")
  ) {
    problems.push({ path: "$.limitations", message: "must be an array of strings" });
  }

  if (value.evidence !== undefined && !isNonEmptyString(value.evidence)) {
    problems.push({ path: "$.evidence", message: "must be a non-empty string when present" });
  }

  if (value.evidenceItem !== undefined && !isNonEmptyString(value.evidenceItem)) {
    problems.push({ path: "$.evidenceItem", message: "must be a non-empty string when present" });
  }

  return problems;
}
