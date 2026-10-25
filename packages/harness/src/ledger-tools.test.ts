import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FileLedger, revisionHash, sha256Hex } from "@gentle-science/ledger";
import { queryLedger } from "./index.js";

function entity(kind: string, id: string, extra: Record<string, unknown>) {
  const content: Record<string, unknown> = { schemaVersion: 1, kind, id, ...extra };
  content.canonicalHash = revisionHash(content);
  return { kind, id, bytes: `${JSON.stringify(content, null, 2)}\n` };
}

let workspace: string;
let ledger: FileLedger;

/** One source, one claim and one evidence link that points at the source. */
async function seed(): Promise<void> {
  const entities = [
    { path: "sources/S-1.json", ...entity("source", "S-1", { title: "A paper" }) },
    {
      path: "claims/C-1.json",
      ...entity("claim", "C-1", { text: "It works.", questionIds: ["Q-1"] }),
    },
    {
      path: "evidence-links/L-1.json",
      ...entity("evidence-link", "L-1", {
        claimId: "C-1",
        relation: "supports",
        target: { kind: "source", id: "S-1" },
        locator: {
          asset: `asset:sha256:${"9".repeat(64)}`,
          selectors: [{ type: "TextQuoteSelector", exact: "it works", prefix: "", suffix: "" }],
        },
      }),
    },
  ];
  const changes = entities.map((e) => ({
    path: e.path,
    operation: "create" as const,
    newByteHash: sha256Hex(e.bytes),
    newCanonicalHash: revisionHash(JSON.parse(e.bytes) as Record<string, unknown>),
  }));
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: "tx-seed",
      phase: "commit",
      ts: "2026-10-24T12:00:00Z",
      author: { id: "fixture" },
      baseRevisions: [],
      changes,
      canonicalization: "canonical-json.v1",
      eventId: "ev-seed",
    },
    event: {
      schemaVersion: 1,
      id: "ev-seed",
      ts: "2026-10-24T12:00:00Z",
      type: "derivation",
      activity: { kind: "synthesis", instrument: "fixture@0", capabilityVersion: "0" },
      used: [],
      generated: entities.map((e) => ({ kind: e.kind, id: e.id })),
      agent: { id: "fixture" },
      outcome: "success",
    },
    contents: Object.fromEntries(entities.map((e) => [e.path, e.bytes])),
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
  await ledger.reindex();
}

/** Every file under the workspace with its hash, so "read-only" is a comparison and not a promise. */
function snapshot(dir = workspace, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = `${prefix}${entry.name}`;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return [`${rel}/`, ...snapshot(full, `${rel}/`)];
    return [`${rel} ${createHash("sha256").update(readFileSync(full)).digest("hex")}`];
  });
}

beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "ledger-tools-"));
  ledger = new FileLedger(join(workspace, "research"));
  await seed();
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

const query = (op: Parameters<typeof queryLedger>[0], extra: Record<string, unknown> = {}) =>
  queryLedger(op, { workspace, ledgerRoot: "research", ...extra } as never);

describe("queryLedger", () => {
  it("lineage walks from a claim to its evidence link and locator", async () => {
    const result = (await query("lineage", { id: "C-1" })) as {
      nodes: { entity: { kind: string; id: string } }[];
    };
    assert.ok(result.nodes.some((n) => n.entity.kind === "evidence-link" && n.entity.id === "L-1"));
  });

  it("findings needs a subject id and lists none for a claim nobody has reviewed", async () => {
    await assert.rejects(query("findings"), /id is required/);
    assert.deepEqual(await query("findings", { id: "C-1" }), { findings: [], omitted: 0 });
  });

  it("impact lists what depends on a source", async () => {
    const result = (await query("impact", { id: "S-1" })) as { affectedClaims: string[] };
    assert.deepEqual(result.affectedClaims, ["C-1"]);
  });

  it("stale is empty until a source is retracted, then names the claim and the source", async () => {
    const before = (await query("stale")) as { claims: unknown[] };
    assert.deepEqual(before.claims, []);
    await ledger.retractSource("S-1", { reason: "withdrawn", agent: "fixture" });
    const after = (await query("stale")) as { claims: { id: string; because: string[] }[] };
    assert.deepEqual(
      after.claims.map((c) => [c.id, c.because]),
      [["C-1", ["S-1"]]],
    );
  });

  it("drift reports an edited entity file and is clean otherwise", async () => {
    assert.deepEqual(((await query("drift")) as { drift: unknown[] }).drift, []);
    writeFileSync(join(workspace, "research/claims/C-1.json"), "{}\n");
    const drift = (await query("drift")) as { drift: { kind: string }[] };
    assert.ok(drift.drift.some((d) => d.kind === "content-hash-mismatch"));
  });

  it("changes nothing on disk, for any operation", async () => {
    const before = snapshot();
    await query("lineage", { id: "C-1" });
    await query("impact", { id: "S-1" });
    await query("stale");
    await query("drift");
    assert.deepEqual(snapshot(), before);
  });

  it("requires an id for lineage and impact", async () => {
    await assert.rejects(query("lineage"), /id is required/);
    await assert.rejects(query("impact"), /id is required/);
  });

  it("refuses a directory that is not a ledger without creating one", async () => {
    mkdirSync(join(workspace, "empty"));
    await assert.rejects(
      queryLedger("drift", { workspace, ledgerRoot: "empty" }),
      /existing ledger is required/,
    );
    assert.equal(existsSync(join(workspace, "empty/ledger")), false);
  });

  it("refuses a ledger root outside the workspace or behind a symlink", async () => {
    await assert.rejects(
      queryLedger("drift", { workspace, ledgerRoot: ".." }),
      /inside caller workspace/,
    );
    symlinkSync(join(workspace, "research"), join(workspace, "link"));
    await assert.rejects(queryLedger("drift", { workspace, ledgerRoot: "link" }), /symlink/);
    assert.ok(statSync(join(workspace, "research")).isDirectory());
  });
});
