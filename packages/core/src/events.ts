/**
 * The append-only event envelope — ARCHITECTURE.md §11.4.
 *
 * This is the contract every capability emits and the ledger validates. It is
 * the only way knowledge enters the system: a capability never writes to the
 * ledger directly, it emits a derivation and the ledger decides.
 *
 * Evolution rule (§23.4): the schema may only grow by adding OPTIONAL fields.
 * A change that alters or removes a field is a major change and requires an
 * explicit migration, because every capability that emits events depends on it.
 */

import {
  ACTIVITY_KIND,
  type ActivityKind,
  ALL_ENTITY_KINDS,
  ENTITY_KIND,
  type EntityKind,
  type EntityRef,
  OUTCOME,
  type Outcome,
} from "./entities.js";

/** The schema version this module validates against. */
export const EVENT_SCHEMA_VERSION = 1;

/**
 * The event types the ledger understands.
 *
 * `derivation` and `verification` are the load-bearing ones. `correction` and
 * `retraction` exist because the log is append-only: a mistake is superseded by
 * a new event, never edited away (§11.3).
 */
export const EVENT_TYPE = {
  derivation: "derivation",
  verification: "verification",
  correction: "correction",
  retraction: "retraction",
  promotion: "promotion",
  conflict: "conflict",
} as const;

export type EventType = (typeof EVENT_TYPE)[keyof typeof EVENT_TYPE];

/** The activity that a derivation records. */
export interface ActivityDescriptor {
  readonly kind: ActivityKind;
  /** The capability that ran, with its version: `evidence.extract_claims@1.2.0`. */
  readonly instrument: string;
  /** Version of the capability, kept separate so it can be compared without parsing. */
  readonly capabilityVersion: string;
}

/** Who or what performed the activity. */
export interface AgentDescriptor {
  readonly id: string;
  /** Runtime-recorded model identifier, absent for mechanical (no-LLM) activities. */
  readonly model?: string;
  /** The Pi session that produced this, for audit. Sessions are ephemeral; this is the citation. */
  readonly session?: string;
}

/**
 * The execution environment, for computational activities (§15.3). A digest
 * identifies a captured environment; it neither proves the capture complete nor
 * that a reproduction was attempted. Without a recorded comparison, execution
 * reproduction stays `not_run` (ADR-0001).
 */
export interface EnvDescriptor {
  /** Digest of the environment: container image digest plus lockfile digest. */
  readonly digest: string;
}

/** The envelope. One JSON object per line in `ledger/events.jsonl`. */
export interface LedgerEvent {
  readonly schemaVersion: number;
  readonly id: string;
  /** ISO 8601 timestamp. */
  readonly ts: string;
  readonly type: EventType;
  readonly activity: ActivityDescriptor;
  /** Entity references this activity consumed. */
  readonly used: readonly EntityRef[];
  /** Entity references this activity produced. */
  readonly generated: readonly EntityRef[];
  readonly agent: AgentDescriptor;
  readonly env?: EnvDescriptor;
  readonly outcome: Outcome;
  /** Free text. Not machine-parsed; record locators and reasoning here. */
  readonly note?: string;
}

/** A single validation problem. Validation collects rather than throws, so callers can report all of them. */
export interface ValidationProblem {
  readonly path: string;
  readonly message: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function checkEntityRefs(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!Array.isArray(value)) {
    problems.push({ path, message: "must be an array of entity references" });
    return;
  }
  value.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(entry)) {
      problems.push({ path: at, message: "must be an object" });
      return;
    }
    if (!ALL_ENTITY_KINDS.includes(entry.kind as EntityKind)) {
      problems.push({
        path: `${at}.kind`,
        message: `unknown entity kind: ${String(entry.kind)}`,
      });
    }
    if (!isNonEmptyString(entry.id)) {
      problems.push({ path: `${at}.id`, message: "must be a non-empty string" });
    }
  });
}

/**
 * Validate an event envelope.
 *
 * Returns every problem found rather than throwing, because a caller receiving a
 * rejected event needs to know all of what was wrong, not the first thing.
 * An empty array means the event is well-formed.
 *
 * This validates STRUCTURE. It deliberately does not validate meaning — whether
 * an env digest is required, whether a locator resolves, what a check concluded.
 * Those are check records (ADR-0001) and locator decisions (ADR-0006), not the
 * wire contract.
 */
export function validateEvent(value: unknown): readonly ValidationProblem[] {
  const problems: ValidationProblem[] = [];

  if (!isPlainObject(value)) {
    return [{ path: "$", message: "event must be an object" }];
  }

  if (value.schemaVersion !== EVENT_SCHEMA_VERSION) {
    problems.push({
      path: "$.schemaVersion",
      message: `unsupported schema version: expected ${String(EVENT_SCHEMA_VERSION)}, got ${String(value.schemaVersion)}`,
    });
  }

  if (!isNonEmptyString(value.id))
    problems.push({ path: "$.id", message: "must be a non-empty string" });

  if (!isNonEmptyString(value.ts) || Number.isNaN(Date.parse(value.ts as string))) {
    problems.push({ path: "$.ts", message: "must be a parseable ISO 8601 timestamp" });
  }

  if (!Object.values(EVENT_TYPE).includes(value.type as never)) {
    problems.push({ path: "$.type", message: `unknown event type: ${String(value.type)}` });
  }

  if (!isPlainObject(value.activity)) {
    problems.push({ path: "$.activity", message: "must be an object" });
  } else {
    if (!Object.values(ACTIVITY_KIND).includes(value.activity.kind as never)) {
      problems.push({
        path: "$.activity.kind",
        message: `unknown activity kind: ${String(value.activity.kind)}`,
      });
    }
    if (!isNonEmptyString(value.activity.instrument)) {
      problems.push({
        path: "$.activity.instrument",
        message: "must identify the capability, for example evidence.extract_claims@1.2.0",
      });
    }
    if (!isNonEmptyString(value.activity.capabilityVersion)) {
      problems.push({ path: "$.activity.capabilityVersion", message: "must be a version string" });
    }
  }

  checkEntityRefs(value.used, "$.used", problems);
  checkEntityRefs(value.generated, "$.generated", problems);

  // A derivation that produced nothing and consumed nothing is not a derivation.
  const usedCount = Array.isArray(value.used) ? value.used.length : 0;
  const generatedCount = Array.isArray(value.generated) ? value.generated.length : 0;
  if (usedCount === 0 && generatedCount === 0) {
    problems.push({
      path: "$.used",
      message: "a derivation must consume or produce at least one entity",
    });
  }

  if (!isPlainObject(value.agent)) {
    problems.push({ path: "$.agent", message: "must be an object" });
  } else if (!isNonEmptyString(value.agent.id)) {
    problems.push({ path: "$.agent.id", message: "must be a non-empty string" });
  }

  if (value.env !== undefined) {
    if (!isPlainObject(value.env)) {
      problems.push({ path: "$.env", message: "must be an object when present" });
    } else if (!isNonEmptyString(value.env.digest)) {
      problems.push({ path: "$.env.digest", message: "must be a non-empty digest string" });
    }
  }

  if (!Object.values(OUTCOME).includes(value.outcome as never)) {
    problems.push({ path: "$.outcome", message: `unknown outcome: ${String(value.outcome)}` });
  }

  if (value.note !== undefined && typeof value.note !== "string") {
    problems.push({ path: "$.note", message: "must be a string when present" });
  }

  return problems;
}

/** Convenience predicate for callers that only need a boolean. */
export function isValidEvent(value: unknown): value is LedgerEvent {
  return validateEvent(value).length === 0;
}

/** Re-exported so consumers of this module do not need to reach into `entities.js`. */
export { ENTITY_KIND, OUTCOME };
