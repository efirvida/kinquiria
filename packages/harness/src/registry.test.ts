import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CapabilityManifest } from "@gentle-science/core";
import { CapabilityRegistry, EVIDENCE_CAPABILITIES } from "./index.js";

function manifest(
  capability: string,
  overrides: Partial<CapabilityManifest> = {},
): CapabilityManifest {
  return {
    capability,
    namespace: capability.split(".")[0] as string,
    version: "1.0.0",
    description: `does ${capability}`,
    kind: "primitive",
    produces: ["claim"],
    consumes: ["source"],
    emitsDerivation: "optional",
    determinism: "deterministic",
    network: "none",
    ...overrides,
  };
}

describe("CapabilityRegistry", () => {
  it("lists only namespaces that have a capability, sorted", () => {
    const registry = new CapabilityRegistry();
    registry.register(manifest("math.sympy"));
    registry.register(manifest("lit.search"));
    registry.register(manifest("lit.resolve"));
    assert.deepEqual(registry.namespaces(), ["lit", "math"]);
  });

  it("rejects an invalid manifest with every problem, and a duplicate id", () => {
    const registry = new CapabilityRegistry();
    assert.throws(
      () => registry.register({ capability: "lit.search" } as unknown as CapabilityManifest),
      /namespace: is required/,
    );
    registry.register(manifest("lit.search"));
    assert.throws(
      () => registry.register(manifest("lit.search")),
      /already registered: lit\.search/,
    );
  });

  it("searches by namespace and by text over id and description, returning summaries only", () => {
    const registry = new CapabilityRegistry();
    registry.register(manifest("lit.search", { description: "Multi-source bibliographic search" }));
    registry.register(manifest("lit.resolve", { description: "Resolve a DOI to a source" }));
    registry.register(manifest("math.sympy", { description: "Symbolic algebra" }));
    assert.deepEqual(
      registry.search({ namespace: "lit" }).map((s) => s.capability),
      ["lit.resolve", "lit.search"],
    );
    assert.deepEqual(
      registry.search({ query: "DOI" }).map((s) => s.capability),
      ["lit.resolve"],
    );
    assert.deepEqual(
      registry.search({ query: "sympy" }).map((s) => s.capability),
      ["math.sympy"],
    );
    assert.deepEqual(registry.search({ query: "lit", namespace: "math" }), []);
    const [summary] = registry.search({ query: "sympy" });
    assert.deepEqual(Object.keys(summary as object).sort(), [
      "capability",
      "description",
      "kind",
      "namespace",
    ]);
  });

  it("describes a capability with its full manifest, including limitations; unknown id is undefined", () => {
    const registry = new CapabilityRegistry();
    registry.register(manifest("lit.search", { limitations: "STEM only" }));
    assert.equal(registry.describe("lit.search")?.limitations, "STEM only");
    assert.equal(registry.describe("lit.nope"), undefined);
  });

  it("ships valid manifests for the evidence tools, mapped to their Pi tool names", () => {
    const registry = new CapabilityRegistry();
    for (const entry of EVIDENCE_CAPABILITIES) registry.register(entry.manifest);
    assert.deepEqual(registry.namespaces(), ["evidence"]);
    assert.deepEqual(
      EVIDENCE_CAPABILITIES.map((entry) => [entry.manifest.capability, entry.tool]),
      [
        ["evidence.extract_claims", "evidence_extract_claims"],
        ["evidence.verify_locator", "evidence_verify_locator"],
      ],
    );
  });

  it("finds by several words, in any order, ranked by how many match, and ignores filler", () => {
    const registry = new CapabilityRegistry();
    registry.register(
      manifest("prov.drift", {
        namespace: "prov",
        description: "Report drift between ledger files and the recorded state",
      }),
    );
    registry.register(
      manifest("prov.staleness", {
        namespace: "prov",
        description: "List dependents of a retracted source",
      }),
    );
    registry.register(
      manifest("evidence.lineage", {
        namespace: "evidence",
        description: "Walk from a claim to its ledger evidence",
      }),
    );
    assert.deepEqual(
      registry.search({ query: "ledger drift" }).map((c) => c.capability),
      ["prov.drift", "evidence.lineage"],
    );
    assert.deepEqual(
      registry.search({ query: "drift ledger" }).map((c) => c.capability),
      ["prov.drift", "evidence.lineage"],
    );
    assert.deepEqual(
      registry.search({ query: "report the drift of the ledger" }).map((c) => c.capability),
      ["prov.drift", "evidence.lineage"],
    );
    assert.deepEqual(
      registry.search({ query: "retracted source", namespace: "prov" }).map((c) => c.capability),
      ["prov.staleness"],
    );
  });

  it("treats a query with nothing but filler as no query, and finds nothing for words that match nothing", () => {
    const registry = new CapabilityRegistry();
    registry.register(manifest("lit.search", { description: "Search literature" }));
    assert.equal(registry.search({ query: "the of and" }).length, 1);
    assert.deepEqual(registry.search({ query: "quantum chromodynamics" }), []);
  });
});
