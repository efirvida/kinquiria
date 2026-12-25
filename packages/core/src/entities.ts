/**
 * Entity kinds of the research ledger — ARCHITECTURE.md §8.1.
 *
 * Everything a research can durably know about is one of these. The set is
 * deliberately small: concepts that were proposed and rejected during design
 * (Paper, Hypothesis, Observation, Conclusion, Dataset, Analysis, Experiment)
 * are folded into these as `kind` discriminators or as relation types, because
 * giving each its own lifecycle buys nothing and costs a hierarchy to maintain.
 */

/** The entity kinds. See §8.1 for why each earns its place, and §8.2 for rejections. */
export const ENTITY_KIND = {
  /** The durable root. Identity, scope, policies, budget. */
  research: "research",
  /** A research question. Refinable, sub-divisible, abandonable. */
  question: "question",
  /** A bibliographic record with a stable external identifier. */
  source: "source",
  /** A concrete retrievable resource, content-addressed. */
  asset: "asset",
  /** An atomic falsifiable assertion. */
  claim: "claim",
  /** A claim-to-evidence relation. Requires a locator (ADR-0006). */
  evidenceLink: "evidence-link",
  /** What a source says is not known, under a declared scope (ADR-0017). It has no stored status. */
  problem: "problem",
  /** What one source says about a problem: that it is open, that it works on it, solves it or disputes a solution. */
  problemLink: "problem-link",
  /** A scoped, version-bound check on one dimension of one subject revision (ADR-0001). */
  check: "check",
  /** An executed derivation: extraction, analysis, simulation, measurement. */
  run: "run",
  /** A produced deliverable. Distinguished from an asset by having an inbound derivation. */
  artifact: "artifact",
  /** A recorded decision with its rationale, including rejected paths. */
  decision: "decision",
  /** A unit of process state, not of knowledge. */
  task: "task",
  /** Lightweight knowledge that does not reach the bar of a claim. */
  memoryEntry: "memory-entry",
} as const;

export type EntityKind = (typeof ENTITY_KIND)[keyof typeof ENTITY_KIND];

/** Every entity kind, for exhaustive iteration and validation. */
export const ALL_ENTITY_KINDS: readonly EntityKind[] = Object.freeze(Object.values(ENTITY_KIND));

/**
 * How an evidence link relates a claim to its evidence. Support and refutation
 * live on the link, not on the claim: one claim can hold both at once.
 */
export const EVIDENCE_RELATION = {
  supports: "supports",
  refutes: "refutes",
  mentions: "mentions",
} as const;

export type EvidenceRelation = (typeof EVIDENCE_RELATION)[keyof typeof EVIDENCE_RELATION];

/**
 * The kinds of derivation an activity can represent — §11.4.
 */
export const ACTIVITY_KIND = {
  search: "search",
  fetch: "fetch",
  parse: "parse",
  extraction: "extraction",
  computation: "computation",
  experiment: "experiment",
  measurement: "measurement",
  simulation: "simulation",
  synthesis: "synthesis",
  verification: "verification",
  replication: "replication",
} as const;

export type ActivityKind = (typeof ACTIVITY_KIND)[keyof typeof ACTIVITY_KIND];

/**
 * The outcome of an activity. `blocked` is a first-class outcome, not an error:
 * the system records that something could not be done rather than stopping.
 */
export const OUTCOME = {
  success: "success",
  failed: "failed",
  blocked: "blocked",
  partial: "partial",
} as const;

export type Outcome = (typeof OUTCOME)[keyof typeof OUTCOME];

/** A typed reference to a ledger entity. */
export interface EntityRef {
  readonly kind: EntityKind;
  readonly id: string;
}
