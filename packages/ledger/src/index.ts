/**
 * `@gentle-science/ledger` — the epistemic substrate.
 *
 * STATUS: contracts only. Not implemented. Milestone **M1** delivers this, and
 * its exit criterion is binary: *you rebuild the index from files and detect a
 * deliberately corrupted file* (ARCHITECTURE.md §21).
 *
 * This module currently declares the public surface as types, so that M1 has a
 * contract to satisfy and so that the capability packages can be written against
 * a stable interface. It has no implementation on purpose: the API shape is a
 * design artifact, and shipping a plausible-looking stub would be worse than
 * shipping nothing.
 *
 * Invariants this implementation must hold (ARCHITECTURE.md):
 *  - The Markdown files are authoritative for entity CONTENT; the event log is
 *    authoritative for DERIVATIONS; the index is derived and rebuildable (§11.3).
 *  - Verification status is DERIVED from derivation activities, never asserted.
 *    `verified` requires a verification activity whose agent differs from the
 *    author, plus a mechanical oracle result (§12.3, P3).
 *  - The mechanical oracle gates; the model review only informs (§7.4).
 *  - Events are immutable: a correction is a new event, never an edit.
 *  - Last-writer-wins is forbidden. A conflict preserves both sides and surfaces
 *    exactly one human decision (§20.1, OQ1).
 */

import type { ClaimStance, EntityKind, EntityRef, Locator, Outcome } from "@gentle-science/core";

/**
 * Verification status, DERIVED.
 *
 * There is deliberately no setter for this. The only way a claim becomes
 * `verified` is by an activity that says so, and the derivation of that status
 * is a pure function of the event log (§24.4).
 */
export const DERIVED_STATUS = {
  /** Created, no evidence link yet. */
  proposed: "proposed",
  /** At least one supporting evidence link with a validated locator. */
  supported: "supported",
  /** An independent verification activity exists, with a mechanical oracle result. */
  verified: "verified",
  /** Verification and refutation both exist. Surfaced, never averaged away. */
  contested: "contested",
  /** An input changed, or a source was retracted. Requires re-checking. */
  stale: "stale",
  /** Explicitly withdrawn. Kept, never deleted. */
  retracted: "retracted",
  /** No verification activity: the honest default. */
  unverified: "unverified",
} as const;

export type DerivedStatus = (typeof DERIVED_STATUS)[keyof typeof DERIVED_STATUS];

/** A claim as the ledger stores it. Status is absent by construction: it is derived. */
export interface ClaimRecord {
  readonly id: string;
  readonly text: string;
  readonly stance: ClaimStance;
  readonly questionIds: readonly string[];
  /** Present when the claim declares how it could be falsified. */
  readonly falsifiableBy?: readonly string[];
}

/** An evidence link. `locator` is mandatory: this is the atom of traceability. */
export interface EvidenceLinkRecord {
  readonly id: string;
  readonly claimId: string;
  readonly relation: "supports" | "refutes" | "mentions";
  readonly target: EntityRef;
  readonly locator: Locator;
}

/** A drift between the files and the derived index. Reported, never auto-resolved. */
export interface DriftReport {
  readonly kind: "content-hash-mismatch" | "event-without-entity" | "entity-without-event";
  readonly path: string;
  readonly entityId?: string;
}

/** Result of `research check`. A non-empty `drift` array is a finding, not an error. */
export interface CheckResult {
  readonly drift: readonly DriftReport[];
  readonly conflicts: readonly string[];
}

/** What `lineage` returns: the full derivation chain behind a claim. */
export interface LineageNode {
  readonly entity: EntityRef;
  readonly producedBy?: string;
  readonly used: readonly EntityRef[];
}

/** What `impact` returns: everything that would need re-checking if a source were retracted. */
export interface ImpactResult {
  readonly affectedClaims: readonly string[];
  readonly affectedArtifacts: readonly string[];
  readonly affectedQuestions: readonly string[];
}

/** The share of a question's claims that rest on a mechanically-verifiable Run (§7.4). */
export interface OracleCoverage {
  readonly questionId: string;
  readonly withOracle: number;
  readonly withoutOracle: number;
}

export interface Ledger {
  /** Append an event. Validates the envelope first; rejects unknown major schema versions. */
  append(
    event: unknown,
  ): Promise<{ readonly accepted: boolean; readonly problems: readonly string[] }>;
  /** Derive the status of a claim from the event log. Pure: no side effects, no caching. */
  deriveStatus(claimId: string): Promise<DerivedStatus>;
  /** Rebuild the index from files and the event log. Idempotent by contract. */
  reindex(): Promise<{ readonly entities: number; readonly events: number }>;
  /** Detect drift without resolving it. */
  check(): Promise<CheckResult>;
  /** Walk the derivation chain behind a claim. */
  lineage(claimId: string): Promise<readonly LineageNode[]>;
  /** What falls if this source is retracted. */
  impact(sourceId: string): Promise<ImpactResult>;
  /** The integrity metric: how much of this question rests on mechanical verification. */
  oracleCoverage(questionId: string): Promise<OracleCoverage>;
  /** Reusable entity kinds this ledger stores, for capability compatibility checks. */
  readonly entityKinds: readonly EntityKind[];
  /** Outcomes the ledger recognises, exposed so capability adapters can assert agreement. */
  readonly outcomes: readonly Outcome[];
}
