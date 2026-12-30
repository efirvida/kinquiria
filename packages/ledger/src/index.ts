/**
 * `@kinquiria/ledger` — the epistemic substrate.
 *
 * M1 implements the file-backed runtime, recoverable transactions, drift and
 * recovery reporting, and lineage/impact/check queries. This module exports
 * that runtime alongside its public contracts and validators.
 *
 * Invariants the implementation must hold:
 *  - Readable files, append-only events and a derived, rebuildable index
 *    (ADR-0002). The index is never an authority.
 *  - There is no global scientific `verified`. Checks are first-class records,
 *    one per dimension and subject revision, with `pass`/`fail`/`inconclusive`/
 *    `not_run` (ADR-0001). Nothing combines them into a single status.
 *  - A locator is a structural address; the quote is asymmetric evidence, never
 *    an admission gate (ADR-0006).
 *  - A changed input makes dependent checks inapplicable to the new revision; it
 *    neither deletes the historical result nor makes the claim false.
 *  - Events are immutable: a correction is a new event, never an edit.
 *  - Last-writer-wins is forbidden. A conflict preserves both sides and surfaces
 *    exactly one human decision.
 */

import type {
  CheckDimension,
  CheckOutcome,
  CheckRecord,
  EntityKind,
  EntityRef,
  EvidenceRelation,
  Locator,
  Outcome,
} from "@kinquiria/core";

export type {
  CheckableLink,
  ClaimActor,
  ClaimWords,
  DamagedClaim,
  NewEvidence,
  OwnProof,
  OwnResult,
  OwnValue,
} from "./claim-writes.js";
export {
  acceptDraft,
  addEvidence,
  admitResult,
  admitValue,
  ClaimRefusal,
  compareEvidence,
  discardDraft,
  holdsArtifact,
  linksOf,
  nextClaimId,
  PROOF_ID,
  recordCheck,
  recordPassageCheck,
  removeEvidence,
  retractSource,
  reviseClaim,
  settleDamage,
  writeDraft,
} from "./claim-writes.js";
export type {
  CheckLine,
  ClaimBasis,
  ClaimCounts,
  ClaimDetail,
  ClaimRow,
  ClaimStatus,
  DimensionStates,
  EvidenceLine,
  FindingLine,
} from "./claims.js";
export { ClaimBook, countClaims, MAX_CLAIMS } from "./claims.js";
export type { ClaimComment, ClaimSearch, CommentStatus } from "./comments.js";
export { addComment, addSearch, markComment } from "./comments.js";
export type { ClaimDraft, DraftEvidence, PromotionContext } from "./drafts.js";
export { DraftClaims, draftEvidence } from "./drafts.js";
export type { DiffOptions } from "./drift-diff.js";
export { describeDrift, lineDiff } from "./drift-diff.js";
export type { AdmissionResult, AdmittedHistory, Watermark } from "./engine.js";
export { FileLedger, sha256Hex } from "./engine.js";
export type {
  BranchAttempt,
  Handoff,
  HandoffQuestion,
  PendingCheck,
  RunSummary,
} from "./handoff.js";
export { buildHandoff, HANDOFF_LIMITS, renderHandoffMarkdown } from "./handoff.js";
export type {
  IdentityEvent,
  IdentityMapping,
  JoinInForce,
  MergeSplitKind,
  PinnedRef,
  ReAdmissionReceipt,
} from "./identity.js";
export {
  IDENTITY_EVENT_VERSION,
  joinsInForce,
  MERGE_SPLIT_KIND,
  mergesInForce,
  orderedIdentityEvents,
  validateIdentityEvent,
  validateInternalId,
} from "./identity.js";
export type {
  LinkReading,
  LinkToRead,
  NewProblemLink,
  Problem,
  ProblemLink,
  ProblemRelation,
  ProblemWords,
} from "./problems.js";
export {
  addProblemLinks,
  discardProposal,
  discardSame,
  keepProposal,
  mergeProblems,
  nextProblemId,
  PROBLEM_RELATIONS,
  problemIds,
  proposeProblem,
  proposeSameProblem,
  readProblems,
  reviseProblem,
  splitProblem,
  withdrawProblem,
  writeProblem,
} from "./problems.js";
export { readRecord } from "./read-record.js";
export type { FindingStatus } from "./record-questions.js";
export type {
  ExternalIdAssertion,
  ExternalIdScheme,
  FileChange,
  FileOperation,
  RevisionRecord,
  TransactionPhase,
  TransactionRecord,
  ValidationProblem,
} from "./transactions.js";
export {
  CANONICALIZATION_VERSION,
  canonicalJson,
  EXTERNAL_ID_SCHEME,
  FILE_OPERATION,
  revisionHash,
  TRANSACTION_PHASE,
  validateExternalIdAssertion,
  validateRevisionRecord,
  validateTransactionRecord,
} from "./transactions.js";

/** A claim as the ledger stores it. Support and refutation live on its evidence links. */
export interface ClaimRecord {
  readonly id: string;
  readonly text: string;
  readonly questionIds: readonly string[];
  /** Present when the claim declares how it could be falsified. */
  readonly falsifiableBy?: readonly string[];
  /**
   * Declared reading of an ambiguous term in `text` (ADR-0001 amendment).
   * Every evidence relation on this claim is judged against this scope: a
   * `refutes` link must contradict the claim under this reading, and support
   * must support it under this reading. Absent scope means the plain text is
   * the only reading; reviewers must not supply one silently.
   */
  readonly scope?: string;
}

/** An evidence link. `locator` is mandatory: this is the atom of traceability. */
export interface EvidenceLinkRecord {
  readonly id: string;
  readonly claimId: string;
  readonly relation: EvidenceRelation;
  readonly target: EntityRef;
  readonly locator: Locator;
  /** The note a person made this evidence from, by its reference id (ADR-0063): it cannot be deleted while it is used. */
  readonly note?: string;
}

/**
 * A drift between the files and the recorded state. Reported, never auto-resolved.
 *
 * There is no `event-without-entity` kind. A committed change whose entity file
 * is gone is reported as `missing-file`, at the entity's path. An event's
 * `used`/`generated` references alone are not drift: an event-only append, such
 * as a conflict record, legitimately names entities that are not files here.
 */
export interface DriftReport {
  readonly kind:
    | "content-hash-mismatch"
    | "entity-without-event"
    | "missing-file"
    | "truncated-journal-line"
    | "event-id-conflict"
    | "missing-event"
    | "unadmitted-staging";
  readonly path: string;
  readonly entityId?: string;
  readonly detail?: string;
  /** For `content-hash-mismatch`: `sha256:<hex>` of the last admitted bytes, kept under `ledger/revisions/`. */
  readonly admittedByteHash?: string;
}

/** Result of an explicit recovery attempt for one transaction. */
export interface RecoveryReport {
  readonly transactionId: string;
  readonly action:
    | "completed"
    | "already-committed"
    | "conflict-preserved"
    | "not-admitted"
    | "nothing-to-do";
  readonly problems: readonly string[];
}

/** Result of `research check`. A non-empty `drift` array is a finding, not an error. */
export interface CheckResult {
  readonly drift: readonly DriftReport[];
  readonly conflicts: readonly string[];
}

/**
 * What `lineage` returns: the derivation chain behind a claim, then one node
 * per evidence link. Evidence nodes (`entity.kind === "evidence-link"`) also
 * carry the link's `relation`, `target`, `locator` and `qualifier`, so the walk
 * ends at the page.
 */
export interface LineageNode {
  readonly entity: EntityRef;
  readonly producedBy?: string;
  readonly used: readonly EntityRef[];
  /** Evidence nodes only: how the link relates the claim to its target. */
  readonly relation?: string;
  /** Evidence nodes only: what the link points at. */
  readonly target?: EntityRef;
  /** Evidence nodes only: where in the asset; `page` is the FragmentSelector `page=N` value. */
  readonly locator?: {
    readonly assetId?: string;
    readonly selectors: readonly unknown[];
    readonly page?: string;
  };
  /** Evidence nodes only: the declared qualifier, when the link has one. */
  readonly qualifier?: { readonly value: string; readonly by: string };
}

/** What `impact` returns: everything whose checks need reassessment if a source changes or is withdrawn. Not a falsity verdict. */
export interface ImpactResult {
  readonly affectedClaims: readonly string[];
  readonly affectedArtifacts: readonly string[];
  readonly affectedQuestions: readonly string[];
}

/** One item `stale` reports: why it needs reassessment, as the retracted sources it traces to. */
export interface StaleItem {
  readonly id: string;
  readonly because: readonly string[];
}

/** What `stale` returns: transitive dependents of retracted sources. Needs reassessment, not false. */
export interface StaleResult {
  readonly retractedSources: readonly string[];
  readonly claims: readonly StaleItem[];
  readonly artifacts: readonly StaleItem[];
  readonly questions: readonly StaleItem[];
}

/**
 * Check coverage for a question on one dimension (§7.4): how many applicable
 * subjects have each outcome. A denominator, not a probability of truth.
 */
export interface CheckCoverage {
  readonly questionId: string;
  readonly dimension: CheckDimension;
  /** Subjects whose current revision has no applicable check count as `not_run`. */
  readonly counts: Readonly<Record<CheckOutcome, number>>;
}

export interface Ledger {
  /** Append an event. Validates the envelope first; rejects unknown major schema versions. */
  append(
    event: unknown,
  ): Promise<{ readonly accepted: boolean; readonly problems: readonly string[] }>;
  /**
   * Checks recorded on a subject. With `revision`, only those applicable to that
   * exact revision; without it, the full history, stale results included.
   */
  checks(subject: EntityRef, revision?: string): Promise<readonly CheckRecord[]>;
  /** Rebuild the index from files and the event log. Idempotent by contract. */
  reindex(): Promise<{ readonly entities: number; readonly events: number }>;
  /** Detect drift without resolving it. */
  check(): Promise<CheckResult>;
  /**
   * Walk from a claim to its evidence: derivation nodes first, then one node
   * per admitted evidence link (by link id) with its locator and page. Links
   * whose live file drifted from the admitted revision are not served.
   */
  lineage(claimId: string): Promise<readonly LineageNode[]>;
  /** What falls if this source is retracted. */
  impact(sourceId: string): Promise<ImpactResult>;
  /** Withdraw a source by recording a `retraction` event; changes no entity file. */
  retractSource(
    sourceId: string,
    input: { readonly reason: string; readonly agent: string },
  ): Promise<{ readonly accepted: boolean; readonly problems: readonly string[] }>;
  /** Transitive dependents of retracted sources; each says which source it traces to. */
  stale(): Promise<StaleResult>;
  /** Outcome counts for one dimension across a question's claims and links. */
  checkCoverage(questionId: string, dimension: CheckDimension): Promise<CheckCoverage>;
  /** Reusable entity kinds this ledger stores, for capability compatibility checks. */
  readonly entityKinds: readonly EntityKind[];
  /** Outcomes the ledger recognises, exposed so capability adapters can assert agreement. */
  readonly outcomes: readonly Outcome[];
}
