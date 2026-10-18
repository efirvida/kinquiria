import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { CheckDimension, CheckRecord, EntityRef, RevisionRef } from "@gentle-science/core";
import { FileLedger, sha256Hex } from "./engine.js";
import { type FileChange, revisionHash } from "./transactions.js";

function sha256(bytes: string): string {
  return `sha256:${createHash("sha256").update(bytes, "utf8").digest("hex")}`;
}

function contentOf(kind: string, id: string, extra: Record<string, unknown>): string {
  const content: Record<string, unknown> = { schemaVersion: 1, kind, id, ...extra };
  content.canonicalHash = revisionHash(content);
  return `${JSON.stringify(content, null, 2)}\n`;
}

interface FixtureEntity {
  path: string;
  bytes: string;
  ref: EntityRef;
}

function claimEntity(text: string, id = "C-0001", questionIds = ["Q-0001"]): FixtureEntity {
  return {
    path: `claims/${id}.json`,
    bytes: contentOf("claim", id, { text, questionIds }),
    ref: { kind: "claim", id },
  };
}

function sourceEntity(id = "S-0001", title = "A real paper"): FixtureEntity {
  return {
    path: `sources/${id}.json`,
    bytes: contentOf("source", id, { title }),
    ref: { kind: "source", id },
  };
}

function linkEntity(
  id: string,
  claimId: string,
  targetKind: string,
  targetId: string,
): FixtureEntity {
  return {
    path: `evidence-links/${id}.json`,
    bytes: contentOf("evidence-link", id, {
      claimId,
      relation: "supports",
      target: { kind: targetKind, id: targetId },
      locator: {
        asset: `asset:sha256:${"9".repeat(64)}`,
        selectors: [{ type: "TextQuoteSelector", exact: "quoted passage", prefix: "", suffix: "" }],
      },
    }),
    ref: { kind: "evidence-link", id },
  };
}

function checkEntity(
  id: string,
  subject: RevisionRef,
  outcome: CheckRecord["outcome"],
  inputs: readonly RevisionRef[] = [],
  dimension: CheckDimension = "semantic-support",
): FixtureEntity {
  const record: CheckRecord & { kind: string } = {
    kind: "check",
    id,
    dimension,
    subject,
    inputs: [...inputs],
    procedure: { id: "proc.test", version: "1.0.0" },
    performedBy: { id: "reviewer-1", exposure: "blind" },
    outcome,
    reason: "fixture judgment",
    limitations: ["fixture"],
  };
  return {
    path: `checks/${id}.json`,
    bytes: `${JSON.stringify(record, null, 2)}\n`,
    ref: { kind: "check", id },
  };
}

function event(
  id: string,
  input: { used: EntityRef[]; generated: EntityRef[]; instrument?: string },
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    ts: "2026-10-17T12:00:01Z",
    type: "derivation",
    activity: {
      kind: "synthesis",
      instrument: input.instrument ?? "test.harness@0.1.0",
      capabilityVersion: "0.1.0",
    },
    used: input.used,
    generated: input.generated,
    agent: { id: "agent-1" },
    outcome: "success",
  };
}

let root: string;
let ledger: FileLedger;

beforeEach(() => {
  root = join(tmpdir(), `m1-ledger-queries-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "ledger"), { recursive: true });
  ledger = new FileLedger(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function commitEntities(
  txId: string,
  entities: readonly FixtureEntity[],
  base?: { path: string; bytes: string },
): Promise<void> {
  const changes: FileChange[] = entities.map((entity) => ({
    path: entity.path,
    operation: base?.path === entity.path ? "replace" : "create",
    newByteHash: sha256Hex(entity.bytes),
    newCanonicalHash: revisionHash(JSON.parse(entity.bytes) as Record<string, unknown>),
    ...(base?.path === entity.path ? { baseByteHash: sha256(base.bytes) } : {}),
  }));
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: txId,
      phase: "commit",
      ts: "2026-10-17T12:00:00Z",
      author: { id: "agent-1" },
      baseRevisions: changes.map((c) => ({
        entity: { kind: "claim", id: "C-0001" },
        revision: "r",
        canonicalHash: c.newCanonicalHash as string,
        byteHash: c.newByteHash as string,
        canonicalization: "canonical-json.v1",
      })),
      changes,
      canonicalization: "canonical-json.v1",
      eventId: `ev-${txId}`,
    },
    event: event(`ev-${txId}`, {
      used: [],
      generated: entities.map((entity) => entity.ref),
    }),
    contents: Object.fromEntries(entities.map((entity) => [entity.path, entity.bytes])),
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
}

describe("checks() with revision binding and staleness", () => {
  it("returns the full history without a revision, applicable only with one", async () => {
    const claim = claimEntity("v1");
    const source = sourceEntity();
    const sourceHash = sha256(source.bytes);
    await commitEntities("tx-seed", [claim, source]);
    const checkV1 = checkEntity(
      "CHK-1",
      { kind: "claim", id: "C-0001", revision: sourceHash },
      "pass",
      [{ kind: "source", id: "S-0001", revision: sourceHash }],
    );
    await commitEntities("tx-check", [checkV1]);
    await ledger.reindex();

    const history = await ledger.checks({ kind: "claim", id: "C-0001" });
    assert.equal(history.length, 1);

    const applicable = await ledger.checks({ kind: "claim", id: "C-0001" }, sourceHash);
    assert.equal(applicable.length, 1);
    assert.equal(applicable[0]?.outcome, "pass");
  });

  it("drops a stale check from the revision-scoped query but keeps it in history", async () => {
    const claim = claimEntity("v1");
    const sourceV1 = sourceEntity("S-0001", "original title");
    const sourceV1Hash = sha256(sourceV1.bytes);
    await commitEntities("tx-seed", [claim, sourceV1]);
    await commitEntities("tx-check", [
      checkEntity("CHK-1", { kind: "claim", id: "C-0001", revision: sourceV1Hash }, "pass", [
        { kind: "source", id: "S-0001", revision: sourceV1Hash },
      ]),
    ]);
    // The source changes; the claim's revision does not.
    const sourceV2 = sourceEntity("S-0001", "corrected title");
    await commitEntities("tx-source-v2", [sourceV2], {
      path: sourceV1.path,
      bytes: sourceV1.bytes,
    });
    await ledger.reindex();

    const history = await ledger.checks({ kind: "claim", id: "C-0001" });
    assert.equal(history.length, 1, "history keeps the stale result");
    const applicable = await ledger.checks({ kind: "claim", id: "C-0001" }, sourceV1Hash);
    assert.equal(applicable.length, 0, "the changed input makes the check inapplicable");
  });
});

describe("lineage(claim)", () => {
  it("walks the recorded derivation chain behind a claim", async () => {
    const source = sourceEntity();
    const claim = claimEntity("derived claim");
    const runArtifact = {
      path: "runs/R-0001.json",
      bytes: contentOf("run", "R-0001", { command: "python3 analyze.py" }),
      ref: { kind: "run", id: "R-0001" } as EntityRef,
    };
    await commitEntities("tx-seed", [source]);
    await commitEntities("tx-run", [runArtifact]);
    // A derivation: the run used the source and generated the claim.
    const derivation = event("ev-derive", {
      used: [source.ref, { kind: "run", id: "R-0001" }],
      generated: [claim.ref],
    });
    await ledger.append(derivation);
    await ledger.reindex();

    const chain = await ledger.lineage("C-0001");
    assert.equal(chain.length, 1);
    const node = chain[0];
    assert.ok(node);
    assert.equal(node.entity.id, "C-0001");
    assert.ok(node.producedBy?.includes("ev-derive"));
    assert.ok(node.used.some((ref) => ref.id === "S-0001"));
    assert.ok(node.used.some((ref) => ref.id === "R-0001"));
  });
});

function pagedLink(
  id: string,
  claimId: string,
  relation: string,
  extra: Record<string, unknown> = {},
  selectors: readonly unknown[] = [
    { type: "FragmentSelector", conformsTo: "http://tools.ietf.org/rfc/rfc3778", value: "page=1" },
    { type: "TextQuoteSelector", exact: "quoted passage", prefix: "", suffix: "" },
  ],
): FixtureEntity {
  return {
    path: `evidence-links/${id}.json`,
    bytes: contentOf("evidence-link", id, {
      claimId,
      relation,
      target: { kind: "source", id: "S-0001" },
      locator: { assetId: `sha256:${"9".repeat(64)}`, selectors },
      ...extra,
    }),
    ref: { kind: "evidence-link", id },
  };
}

describe("lineage(claim) follows evidence links to the locator", () => {
  it("returns derivation nodes first, then one evidence node per link in id order", async () => {
    const claim = claimEntity("traced claim");
    await commitEntities("tx-seed", [claim, sourceEntity()]);
    // Committed in reverse id order: the result must still be sorted by link id.
    await commitEntities("tx-links", [
      pagedLink("E-0002", "C-0001", "mentions", { qualifier: { value: "limits", by: "tester" } }, [
        {
          type: "FragmentSelector",
          conformsTo: "http://tools.ietf.org/rfc/rfc3778",
          value: "page=11",
        },
      ]),
      pagedLink("E-0001", "C-0001", "supports"),
    ]);
    await ledger.reindex();

    const chain = await ledger.lineage("C-0001");
    assert.deepEqual(
      chain.map((node) => [node.entity.kind, node.entity.id]),
      [
        ["claim", "C-0001"],
        ["evidence-link", "E-0001"],
        ["evidence-link", "E-0002"],
      ],
    );
    const [, supports, mentions] = chain;
    assert.equal(supports?.relation, "supports");
    assert.deepEqual(supports?.target, { kind: "source", id: "S-0001" });
    assert.equal(supports?.locator?.assetId, `sha256:${"9".repeat(64)}`);
    assert.equal(supports?.locator?.page, "1");
    assert.equal(supports?.locator?.selectors.length, 2);
    assert.equal(supports?.qualifier, undefined);
    assert.ok(supports?.producedBy?.includes("ev-tx-links"));
    assert.deepEqual(supports?.used, []);
    assert.equal(mentions?.relation, "mentions");
    assert.equal(mentions?.locator?.page, "11");
    assert.deepEqual(mentions?.qualifier, { value: "limits", by: "tester" });
  });

  it("returns only derivation nodes for a claim with no links", async () => {
    await commitEntities("tx-seed", [claimEntity("lonely claim")]);
    await ledger.reindex();
    const chain = await ledger.lineage("C-0001");
    assert.equal(chain.length, 1);
    assert.equal(chain[0]?.entity.kind, "claim");
    assert.equal(chain[0]?.relation, undefined);
  });

  it("does not include links that belong to another claim", async () => {
    await commitEntities("tx-seed", [claimEntity("mine"), claimEntity("other", "C-0002")]);
    await commitEntities("tx-links", [
      pagedLink("E-0001", "C-0001", "supports"),
      pagedLink("E-0002", "C-0002", "supports"),
    ]);
    await ledger.reindex();
    const ids = (await ledger.lineage("C-0001"))
      .filter((node) => node.entity.kind === "evidence-link")
      .map((node) => node.entity.id);
    assert.deepEqual(ids, ["E-0001"]);
  });

  it("does not serve a link whose live bytes drifted from the admitted revision", async () => {
    const link = pagedLink("E-0001", "C-0001", "supports");
    await commitEntities("tx-seed", [claimEntity("drifted"), link]);
    await ledger.reindex();
    writeFileSync(join(root, link.path), link.bytes.replace("page=1", "page=99"), "utf8");
    const chain = await ledger.lineage("C-0001");
    assert.deepEqual(
      chain.filter((node) => node.entity.kind === "evidence-link"),
      [],
    );
  });
});

describe("impact(source)", () => {
  it("lists claims, artifacts and questions that depend on a source", async () => {
    const source = sourceEntity();
    const claimA = claimEntity("claim A", "C-0001");
    const claimB = claimEntity("claim B", "C-0002", ["Q-0002"]);
    const linkA = linkEntity("E-0001", "C-0001", "source", "S-0001");
    const linkB = linkEntity("E-0002", "C-0002", "source", "S-0002"); // another source
    const artifact = {
      path: "artifacts/A-0001.json",
      bytes: contentOf("artifact", "A-0001", { name: "figure.png" }),
      ref: { kind: "artifact", id: "A-0001" } as EntityRef,
    };
    await commitEntities("tx-seed", [source, claimA, claimB, linkA, linkB, artifact]);
    // A derivation where a run used the source and generated the artifact.
    await ledger.append(
      event("ev-fig", {
        used: [source.ref, { kind: "run", id: "R-9" }],
        generated: [{ kind: "artifact", id: "A-0001" }],
      }),
    );
    await ledger.reindex();

    const impact = await ledger.impact("S-0001");
    assert.ok(impact.affectedClaims.includes("C-0001"));
    assert.ok(!impact.affectedClaims.includes("C-0002"), "claims on other sources are unaffected");
    assert.ok(impact.affectedArtifacts.includes("A-0001"));
    assert.ok(impact.affectedQuestions.includes("Q-0001"));
    assert.ok(!impact.affectedQuestions.includes("Q-0002"));
  });
});

describe("checkCoverage(question, dimension)", () => {
  it("counts outcomes per subject; unchecked subjects count as not_run", async () => {
    const claim = claimEntity("v1");
    const source = sourceEntity();
    const claimHash = sha256(claim.bytes);
    const link = linkEntity("E-0001", "C-0001", "source", "S-0001");
    await commitEntities("tx-seed", [claim, source, link]);
    await commitEntities("tx-checks", [
      checkEntity("CHK-1", { kind: "claim", id: "C-0001", revision: claimHash }, "pass"),
      checkEntity(
        "CHK-2",
        { kind: "evidence-link", id: "E-0001", revision: sha256(link.bytes) },
        "fail",
        [],
        "locator-validity",
      ),
    ]);
    await ledger.reindex();

    const coverage = await ledger.checkCoverage("Q-0001", "semantic-support");
    assert.equal(coverage.questionId, "Q-0001");
    assert.equal(coverage.dimension, "semantic-support");
    assert.equal(coverage.counts.pass, 1, "the checked claim counts as pass");
    assert.equal(coverage.counts.not_run, 1, "the unchecked evidence link counts as not_run");
    assert.equal(coverage.counts.fail, 0, "the locator-validity check is another dimension");

    const locatorCoverage = await ledger.checkCoverage("Q-0001", "locator-validity");
    assert.equal(locatorCoverage.counts.fail, 1);
    assert.equal(locatorCoverage.counts.not_run, 1);
  });

  it("is a denominator, not a verdict: zero subjects give zero counts", async () => {
    const coverage = await ledger.checkCoverage("Q-404", "semantic-support");
    assert.deepEqual(
      Object.values(coverage.counts).reduce((a, b) => a + b, 0),
      0,
    );
  });
});
