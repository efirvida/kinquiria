import type { CapabilityManifest } from "@gentle-science/core";

/** A capability and the Pi tool that implements it. */
export interface CapabilityEntry {
  readonly manifest: CapabilityManifest;
  readonly tool: string;
}

/** Manifests of the tools registered by `extensions/evidence.js`. */
export const EVIDENCE_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "evidence_extract_claims",
    manifest: {
      capability: "evidence.extract_claims",
      namespace: "evidence",
      version: "0.0.0",
      description:
        "Extract candidate claims from selected pages of a local PDF into drafts, with mechanical page and quote checks.",
      kind: "primitive",
      produces: ["claim"],
      consumes: ["source", "asset"],
      emitsDerivation: "none",
      determinism: "stochastic",
      network: "required",
      cost: { model: "balanced", wallSeconds: 25 },
      fallbackWhenUnavailable:
        "No configured Pi model: the call fails and nothing is saved. Do not substitute another provider.",
      limitations:
        "Drafts only: nothing is promoted and semantic support is not assessed. At most 10 pages, 20 candidates and 25 s per call; the PDF must be a local regular file inside the workspace.",
    },
  },
  {
    tool: "evidence_verify_locator",
    manifest: {
      capability: "evidence.verify_locator",
      namespace: "evidence",
      version: "0.0.0",
      description:
        "Mechanically check that a locator's quote exists on the stated PDF page of a local file.",
      kind: "primitive",
      produces: [],
      consumes: ["claim", "asset"],
      emitsDerivation: "none",
      determinism: "deterministic",
      network: "none",
      cost: { model: "none", wallSeconds: 5 },
      limitations:
        "Does not say whether the passage supports the claim. A quote found nowhere is inconclusive, not evidence of absence. The supplied source revision is context, not a certificate that it is current.",
    },
  },
];

const ledgerRead = {
  kind: "primitive",
  consumes: [],
  produces: [],
  emitsDerivation: "none",
  determinism: "deterministic",
  network: "none",
  cost: { model: "none", wallSeconds: 1 },
} as const;

/** Manifests of the read-only tools registered by `extensions/ledger.js`. */
export const LEDGER_CAPABILITIES: readonly CapabilityEntry[] = [
  {
    tool: "ledger_lineage",
    manifest: {
      ...ledgerRead,
      capability: "evidence.lineage",
      namespace: "evidence",
      version: "0.0.0",
      description:
        "From a claim id, walk to its derivations and evidence links with their locators and pages.",
      consumes: ["claim"],
      limitations:
        "Reads the ledger only. Links whose file drifted from the admitted revision are not served. At most 200 nodes are returned; the rest are counted.",
    },
  },
  {
    tool: "ledger_impact",
    manifest: {
      ...ledgerRead,
      capability: "evidence.impact",
      namespace: "evidence",
      version: "0.0.0",
      description:
        "From a source id, list the claims, artifacts and questions that need reassessment if it changes or is withdrawn.",
      consumes: ["source"],
      limitations: "Names what to reassess, not what is false. Reads the ledger only.",
    },
  },
  {
    tool: "ledger_stale",
    manifest: {
      ...ledgerRead,
      capability: "prov.staleness",
      namespace: "prov",
      version: "0.0.0",
      description:
        "List claims, artifacts and questions that transitively depend on a retracted source, each with the source it traces to.",
      limitations:
        "Needs reassessment, not false. Covers retraction events recorded in this ledger only.",
    },
  },
  {
    tool: "ledger_drift",
    manifest: {
      ...ledgerRead,
      capability: "prov.drift",
      namespace: "prov",
      version: "0.0.0",
      description:
        "Report drift between ledger files and the recorded state, and preserved conflicts. Resolves nothing.",
      limitations:
        "A finding, not an error. Does not repair; recovery is an explicit separate action.",
    },
  },
];
