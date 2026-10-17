/**
 * Identity, revision and transaction envelope contracts — the M1 substrate
 * for the recoverable persistence protocol (ARCHITECTURE.md §11.3, ADR-0002).
 *
 * These are the wire contracts the ledger engine (T2) must honor:
 *  - A revision is identified by a canonical content hash computed over the
 *    canonical form of the content EXCLUDING its own hash fields, plus a byte
 *    hash of the exact stored bytes. The canonicalization rule is versioned;
 *    a hash is meaningless without the rule that produced it.
 *  - A write is a transaction with a stable identity: the same
 *    `transactionId` retries the same operation, idempotently. Prepare is
 *    durable before any entity file is replaced; commit is durable before the
 *    change counts as admitted. The engine owns those durability rules; this
 *    module owns the envelope.
 *  - External identifiers (DOI, ORCID, arXiv, ...) are provenance-carrying
 *    assertions, never primary keys (§22.2.1). Identity is the internal ID.
 *
 * Validation collects every problem instead of throwing, matching
 * `validateEvent` in `@gentle-science/core`.
 */

import { createHash } from "node:crypto";
import { ALL_ENTITY_KINDS, type EntityKind, type EntityRef } from "@gentle-science/core";

/** The versioned canonicalization rule behind every hash this ledger produces. */
export const CANONICALIZATION_VERSION = "canonical-json.v1";

/** The transaction phases. A phase is a durable record, not an in-memory state. */
export const TRANSACTION_PHASE = {
  /** Intent recorded, staging and snapshots durable; no entity file replaced yet. */
  prepare: "prepare",
  /** Entity files replaced; the transaction is admitted once this is durable. */
  commit: "commit",
  /** Explicitly abandoned. Recovery may also derive an abort; never silence. */
  abort: "abort",
} as const;

export type TransactionPhase = (typeof TRANSACTION_PHASE)[keyof typeof TRANSACTION_PHASE];

/** How a transaction touches one entity file. */
export const FILE_OPERATION = {
  create: "create",
  replace: "replace",
  delete: "delete",
} as const;

export type FileOperation = (typeof FILE_OPERATION)[keyof typeof FILE_OPERATION];

/** One entity-file change inside a transaction. Paths are ledger-relative. */
export interface FileChange {
  /** Ledger-relative path, e.g. `claims/C-0001.json`. Never absolute, never escaping. */
  readonly path: string;
  readonly operation: FileOperation;
  /**
   * Expected sha256 of the current stored bytes; the transaction is rejected at
   * prepare validation when the live bytes do not match. Absent for `create`.
   */
  readonly baseByteHash?: string;
  /** sha256 of the staged new bytes. Required for `create` and `replace`. */
  readonly newByteHash?: string;
  /** Revision (canonical) hash of the new content. Required for `create` and `replace`. */
  readonly newCanonicalHash?: string;
  /** Where the prior bytes were retained, so recovery can restore or compare. */
  readonly snapshotRef?: string;
}

/**
 * A revision of one entity: which bytes, under which canonicalization rule.
 * This is what snapshots retain and what checks bind to (ADR-0001).
 */
export interface RevisionRecord {
  readonly entity: EntityRef;
  /** Stable revision id, e.g. `C-0001@2`. Distinct content means a distinct revision. */
  readonly revision: string;
  /** sha256 over canonical content excluding the record's own hash fields. */
  readonly canonicalHash: string;
  /** sha256 of the exact stored bytes, to detect format changes. */
  readonly byteHash: string;
  /** The canonicalization rule that produced `canonicalHash`. */
  readonly canonicalization: string;
}

/**
 * The transaction envelope. One record per phase in the journal; the same
 * `transactionId` ties prepare, commit/abort and retries together.
 */
export interface TransactionRecord {
  readonly schemaVersion: number;
  /** Stable identity of the operation. Retries reuse it; conflicts detected under it. */
  readonly transactionId: string;
  readonly phase: TransactionPhase;
  /** ISO 8601 timestamp of this phase record. */
  readonly ts: string;
  readonly author: { readonly id: string; readonly session?: string };
  /** Expected current revisions the operation was validated against. */
  readonly baseRevisions: readonly RevisionRecord[];
  readonly changes: readonly FileChange[];
  readonly canonicalization: string;
  /** The ledger event id tied to this operation, recorded at commit. */
  readonly eventId?: string;
  readonly note?: string;
}

/** External identifiers are assertions with provenance, never primary keys (§22.2.1). */
export interface ExternalIdAssertion {
  readonly scheme: ExternalIdScheme;
  readonly value: string;
  /** Where this assertion came from: an import, run, or human attribution. */
  readonly provenance: string;
  /** When the provider asserted this, ISO 8601, when known. */
  readonly retrievedAt?: string;
}

export const EXTERNAL_ID_SCHEME = {
  doi: "doi",
  orcid: "orcid",
  arxiv: "arxiv",
  openalex: "openalex",
  other: "other",
} as const;

export type ExternalIdScheme = (typeof EXTERNAL_ID_SCHEME)[keyof typeof EXTERNAL_ID_SCHEME];

/** A single validation problem: where and what. */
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

const SHA256_RE = /^sha256:[0-9a-f]{64}$/;

/**
 * Canonical JSON: object keys sorted lexicographically at every depth, no
 * insignificant whitespace, UTF-8. Arrays keep their order. `undefined`
 * properties are omitted. Key order and formatting never change the hash.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value).sort();
    const parts = keys
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Fields excluded from the revision hash: the hash cannot cover itself. */
const HASH_FIELDS = ["canonicalHash", "byteHash"] as const;

/**
 * The canonical revision hash of a content object: sha256 over the canonical
 * JSON of the content with its own hash fields removed (§11.3 protocol step 1).
 */
export function revisionHash(content: Record<string, unknown>): string {
  const stripped: Record<string, unknown> = {};
  for (const key of Object.keys(content)) {
    if (!(HASH_FIELDS as readonly string[]).includes(key)) {
      stripped[key] = content[key];
    }
  }
  const digest = createHash("sha256").update(canonicalJson(stripped)).digest("hex");
  return `sha256:${digest}`;
}

function validateEntityRef(value: unknown, path: string, problems: ValidationProblem[]): void {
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
}

/**
 * Ledger-relative, safe path: relative, no traversal, no backslashes.
 * This is a wire-contract check; the engine re-validates against the live tree.
 */
function isSafeLedgerPath(path: string): boolean {
  if (path.length === 0 || path.startsWith("/") || path.includes("\\")) return false;
  if (path.includes("..")) return false;
  if (/^[a-uw-z]:/i.test(path)) return false;
  return true;
}

/** Validate a revision record. Empty array means well-formed. */
export function validateRevisionRecord(value: unknown): readonly ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!isPlainObject(value)) {
    return [{ path: "$", message: "revision record must be an object" }];
  }
  validateEntityRef(value.entity, "$.entity", problems);
  if (!isNonEmptyString(value.revision)) {
    problems.push({ path: "$.revision", message: "must be a non-empty string" });
  }
  if (typeof value.canonicalHash !== "string" || !SHA256_RE.test(value.canonicalHash)) {
    problems.push({
      path: "$.canonicalHash",
      message: "must be a sha256 digest (sha256:<64 lowercase hex>)",
    });
  }
  if (typeof value.byteHash !== "string" || !SHA256_RE.test(value.byteHash)) {
    problems.push({
      path: "$.byteHash",
      message: "must be a sha256 digest (sha256:<64 lowercase hex>)",
    });
  }
  if (value.canonicalization !== CANONICALIZATION_VERSION) {
    problems.push({
      path: "$.canonicalization",
      message: `unknown canonicalization rule: expected ${CANONICALIZATION_VERSION}`,
    });
  }
  return problems;
}

function validateFileChange(change: unknown, at: string, problems: ValidationProblem[]): void {
  if (!isPlainObject(change)) {
    problems.push({ path: at, message: "must be an object" });
    return;
  }
  const op = change.operation;
  if (typeof op !== "string" || !Object.values(FILE_OPERATION).includes(op as never)) {
    problems.push({ path: `${at}.operation`, message: `unknown operation: ${String(op)}` });
  }
  if (!isNonEmptyString(change.path)) {
    problems.push({ path: `${at}.path`, message: "must be a non-empty ledger-relative path" });
  } else if (!isSafeLedgerPath(change.path)) {
    problems.push({
      path: `${at}.path`,
      message: "must be a ledger-relative path without traversal",
    });
  }
  if (op !== "delete") {
    if (typeof change.newByteHash !== "string" || !SHA256_RE.test(change.newByteHash)) {
      problems.push({
        path: `${at}.newByteHash`,
        message: "create and replace require the sha256 of the staged bytes",
      });
    }
    if (typeof change.newCanonicalHash !== "string" || !SHA256_RE.test(change.newCanonicalHash)) {
      problems.push({
        path: `${at}.newCanonicalHash`,
        message: "create and replace require the revision hash of the new content",
      });
    }
  }
  if (op === "create" && change.baseByteHash !== undefined) {
    problems.push({
      path: `${at}.baseByteHash`,
      message: "a create must not declare a base hash",
    });
  }
  if (op === "replace" && !isNonEmptyString(change.baseByteHash)) {
    problems.push({
      path: `${at}.baseByteHash`,
      message: "a replace must declare the expected hash of the current bytes",
    });
  }
  if (change.snapshotRef !== undefined && !isNonEmptyString(change.snapshotRef)) {
    problems.push({
      path: `${at}.snapshotRef`,
      message: "must be a non-empty string when present",
    });
  }
}

/** Validate a transaction envelope. Empty array means well-formed. */
export function validateTransactionRecord(value: unknown): readonly ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!isPlainObject(value)) {
    return [{ path: "$", message: "transaction record must be an object" }];
  }
  if (!isNonEmptyString(value.transactionId)) {
    problems.push({
      path: "$.transactionId",
      message: "must be a non-empty stable operation id",
    });
  }
  if (
    typeof value.phase !== "string" ||
    !Object.values(TRANSACTION_PHASE).includes(value.phase as never)
  ) {
    problems.push({ path: "$.phase", message: `unknown phase: ${String(value.phase)}` });
  }
  if (!isNonEmptyString(value.ts) || Number.isNaN(Date.parse(value.ts as string))) {
    problems.push({ path: "$.ts", message: "must be a parseable ISO 8601 timestamp" });
  }
  if (!isPlainObject(value.author) || !isNonEmptyString(value.author.id)) {
    problems.push({ path: "$.author", message: "must identify an author" });
  }
  if (!Array.isArray(value.baseRevisions)) {
    problems.push({ path: "$.baseRevisions", message: "must be an array of revision records" });
  } else {
    value.baseRevisions.forEach((entry, index) => {
      for (const problem of validateRevisionRecord(entry)) {
        problems.push({
          path: `$.baseRevisions[${index}]${problem.path.slice(1)}`,
          message: problem.message,
        });
      }
    });
  }
  if (!Array.isArray(value.changes) || value.changes.length === 0) {
    problems.push({ path: "$.changes", message: "a transaction must change at least one file" });
  } else {
    value.changes.forEach((entry, index) => {
      validateFileChange(entry, `$.changes[${index}]`, problems);
    });
  }
  if (value.canonicalization !== CANONICALIZATION_VERSION) {
    problems.push({
      path: "$.canonicalization",
      message: `unknown canonicalization rule: expected ${CANONICALIZATION_VERSION}`,
    });
  }
  if (value.eventId !== undefined && !isNonEmptyString(value.eventId)) {
    problems.push({ path: "$.eventId", message: "must be a non-empty string when present" });
  }
  return problems;
}

/** Validate an external identifier assertion. Empty array means well-formed. */
export function validateExternalIdAssertion(value: unknown): readonly ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!isPlainObject(value)) {
    return [{ path: "$", message: "external id assertion must be an object" }];
  }
  if (
    typeof value.scheme !== "string" ||
    !Object.values(EXTERNAL_ID_SCHEME).includes(value.scheme as never)
  ) {
    problems.push({ path: "$.scheme", message: `unknown scheme: ${String(value.scheme)}` });
  }
  if (!isNonEmptyString(value.value)) {
    problems.push({ path: "$.value", message: "must be a non-empty string" });
  } else if (value.scheme === "doi" && !/^10\.\d{4,9}\//.test(value.value)) {
    problems.push({ path: "$.value", message: "does not look like a DOI" });
  }
  if (!isNonEmptyString(value.provenance)) {
    problems.push({
      path: "$.provenance",
      message: "an external identifier is an assertion: it must record where it came from",
    });
  }
  if (value.retrievedAt !== undefined) {
    if (!isNonEmptyString(value.retrievedAt) || Number.isNaN(Date.parse(value.retrievedAt))) {
      problems.push({ path: "$.retrievedAt", message: "must be a parseable ISO 8601 timestamp" });
    }
  }
  return problems;
}
