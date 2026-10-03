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
  /** A claim-to-evidence relation. Requires a locator. */
  evidenceLink: "evidence-link",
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
 * A claim's stance. Not to be confused with verification status — stance is what
 * the claim asserts about the world, status is how well the ledger can support it.
 */
export const CLAIM_STANCE = {
  supports: "supports",
  refutes: "refutes",
  inconclusive: "inconclusive",
} as const;

export type ClaimStance = (typeof CLAIM_STANCE)[keyof typeof CLAIM_STANCE];

/**
 * How an evidence link relates a claim to its evidence.
 */
export const EVIDENCE_RELATION = {
  supports: "supports",
  refutes: "refutes",
  mentions: "mentions",
} as const;

export type EvidenceRelation = (typeof EVIDENCE_RELATION)[keyof typeof EVIDENCE_RELATION];

/**
 * Where in an asset the evidence actually is — §12.2.
 *
 * A locator is mandatory on every evidence link. This is what separates
 * "cited" from "verifiable", and it is the field that the mechanical gate
 * (`evidence.verify_locator`) checks.
 */
export interface Locator {
  /** The asset being pointed into. */
  readonly assetId: string;
  readonly page?: number;
  readonly section?: string;
  readonly figure?: string;
  readonly table?: string;
  /** Character span within an extracted text asset. */
  readonly span?: readonly [number, number];
}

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
