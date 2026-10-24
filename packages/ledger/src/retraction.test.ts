import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { EntityRef } from "@gentle-science/core";
import { FileLedger, sha256Hex } from "./engine.js";
import { type FileChange, revisionHash } from "./transactions.js";

interface Fixture {
  path: string;
  bytes: string;
  ref: EntityRef;
}

function contentOf(kind: string, id: string, extra: Record<string, unknown>): string {
  const content: Record<string, unknown> = { schemaVersion: 1, kind, id, ...extra };
  content.canonicalHash = revisionHash(content);
  return `${JSON.stringify(content, null, 2)}\n`;
}

function fixture(kind: string, dir: string, id: string, extra: Record<string, unknown>): Fixture {
  return {
    path: `${dir}/${id}.json`,
    bytes: contentOf(kind, id, extra),
    ref: { kind, id } as EntityRef,
  };
}

const source = (id: string) => fixture("source", "sources", id, { title: id });
const artifact = (id: string) => fixture("artifact", "artifacts", id, { name: id });
const claim = (id: string, questionIds: string[]) =>
  fixture("claim", "claims", id, { text: id, questionIds });
const link = (id: string, claimId: string, target: EntityRef) =>
  fixture("evidence-link", "evidence-links", id, {
    claimId,
    relation: "supports",
    target,
    locator: {
      asset: `asset:sha256:${"9".repeat(64)}`,
      selectors: [{ type: "TextQuoteSelector", exact: "quoted", prefix: "", suffix: "" }],
    },
  });

function derivation(id: string, used: EntityRef[], generated: EntityRef[]) {
  return {
    schemaVersion: 1,
    id,
    ts: "2026-10-17T12:00:01Z",
    type: "derivation",
    activity: { kind: "synthesis", instrument: "test@0.1.0", capabilityVersion: "0.1.0" },
    used,
    generated,
    agent: { id: "agent-1" },
    outcome: "success",
  };
}

let root: string;
let ledger: FileLedger;

beforeEach(() => {
  root = join(tmpdir(), `ledger-retraction-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "ledger"), { recursive: true });
  ledger = new FileLedger(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function commit(txId: string, entities: readonly Fixture[]): Promise<void> {
  const changes: FileChange[] = entities.map((entity) => ({
    path: entity.path,
    operation: "create",
    newByteHash: sha256Hex(entity.bytes),
    newCanonicalHash: revisionHash(JSON.parse(entity.bytes) as Record<string, unknown>),
  }));
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: txId,
      phase: "commit",
      ts: "2026-10-17T12:00:00Z",
      author: { id: "agent-1" },
      baseRevisions: [],
      changes,
      canonicalization: "canonical-json.v1",
      eventId: `ev-${txId}`,
    },
    event: derivation(
      `ev-${txId}`,
      [],
      entities.map((entity) => entity.ref),
    ),
    contents: Object.fromEntries(entities.map((entity) => [entity.path, entity.bytes])),
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
}

const ref = (kind: string, id: string) => ({ kind, id }) as EntityRef;
const ids = (items: readonly { id: string }[]) => items.map((item) => item.id);

/** S → C1 → A1 → A2 → C2 → Q, plus an unrelated claim C9 on source S9. */
async function seedChain(): Promise<void> {
  await commit("tx-seed", [
    source("S1"),
    source("S9"),
    artifact("A1"),
    artifact("A2"),
    claim("C1", ["Q1"]),
    claim("C2", ["Q2"]),
    claim("C9", ["Q9"]),
    link("E1", "C1", ref("source", "S1")),
    link("E2", "C2", ref("artifact", "A2")),
    link("E9", "C9", ref("source", "S9")),
  ]);
  await ledger.append(derivation("ev-a1", [ref("source", "S1")], [ref("artifact", "A1")]));
  await ledger.append(derivation("ev-a2", [ref("artifact", "A1")], [ref("artifact", "A2")]));
}

function snapshotFiles(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(root, dir)).sort()) {
    out[`${dir}/${name}`] = readFileSync(join(root, dir, name), "utf8");
  }
  return out;
}

describe("retractSource and stale()", () => {
  it("reports nothing before any retraction", async () => {
    await seedChain();
    await ledger.reindex();
    const stale = await ledger.stale();
    assert.deepEqual(stale, { retractedSources: [], claims: [], artifacts: [], questions: [] });
  });

  it("marks every dependent stale, transitively, with the retracted source as the reason", async () => {
    await seedChain();
    const result = await ledger.retractSource("S1", { reason: "paper withdrawn", agent: "me" });
    assert.deepEqual(result, { accepted: true, problems: [] });
    const stale = await ledger.stale();
    assert.deepEqual(stale.retractedSources, ["S1"]);
    assert.deepEqual(ids(stale.claims), ["C1", "C2"]);
    assert.deepEqual(ids(stale.artifacts), ["A1", "A2"]);
    assert.deepEqual(ids(stale.questions), ["Q1", "Q2"]);
    for (const item of [...stale.claims, ...stale.artifacts, ...stale.questions]) {
      assert.deepEqual(item.because, ["S1"], `${item.id} traces to S1`);
    }
  });

  it("records one retraction event, and none again for the same source", async () => {
    await seedChain();
    await ledger.retractSource("S1", { reason: "withdrawn", agent: "me" });
    const again = await ledger.retractSource("S1", { reason: "other words", agent: "you" });
    assert.equal(again.accepted, true);
    const lines = readFileSync(join(root, "ledger", "events.jsonl"), "utf8")
      .split("\n")
      .filter((line) => line.includes('"type":"retraction"'));
    assert.equal(lines.length, 1);
    const event = JSON.parse(lines[0] as string);
    assert.equal(event.id, "retraction:source:S1");
    assert.deepEqual(event.used, [{ kind: "source", id: "S1" }]);
    assert.deepEqual(event.generated, []);
    assert.equal(event.note, "withdrawn");
  });

  it("refuses an empty reason and writes nothing", async () => {
    await seedChain();
    const before = readFileSync(join(root, "ledger", "events.jsonl"), "utf8");
    const result = await ledger.retractSource("S1", { reason: "  ", agent: "me" });
    assert.equal(result.accepted, false);
    assert.equal(result.problems.length, 1);
    assert.equal(readFileSync(join(root, "ledger", "events.jsonl"), "utf8"), before);
    assert.deepEqual((await ledger.stale()).retractedSources, []);
  });

  it("leaves unrelated claims out and every entity file untouched", async () => {
    await seedChain();
    const before = { ...snapshotFiles("claims"), ...snapshotFiles("evidence-links") };
    await ledger.retractSource("S1", { reason: "withdrawn", agent: "me" });
    const stale = await ledger.stale();
    assert.ok(!ids(stale.claims).includes("C9"));
    assert.ok(!ids(stale.questions).includes("Q9"));
    assert.deepEqual({ ...snapshotFiles("claims"), ...snapshotFiles("evidence-links") }, before);
  });

  it("keeps impact() direct-only", async () => {
    await seedChain();
    const impact = await ledger.impact("S1");
    assert.deepEqual(impact.affectedClaims, ["C1"]);
    assert.deepEqual(impact.affectedArtifacts, ["A1"]);
  });

  it("gives the same answer after a reindex from scratch", async () => {
    await seedChain();
    await ledger.retractSource("S1", { reason: "withdrawn", agent: "me" });
    const first = await ledger.stale();
    rmSync(join(root, "ledger", "index"), { recursive: true, force: true });
    const fresh = new FileLedger(root);
    await fresh.reindex();
    assert.deepEqual(await fresh.stale(), first);
  });

  it("collects every retracted source a dependent traces to", async () => {
    await seedChain();
    await ledger.append(derivation("ev-a2b", [ref("source", "S9")], [ref("artifact", "A2")]));
    await ledger.retractSource("S1", { reason: "r", agent: "me" });
    await ledger.retractSource("S9", { reason: "r", agent: "me" });
    const stale = await ledger.stale();
    assert.deepEqual(stale.artifacts.find((a) => a.id === "A2")?.because, ["S1", "S9"]);
    assert.deepEqual(stale.claims.find((c) => c.id === "C9")?.because, ["S9"]);
    assert.deepEqual(stale.claims.find((c) => c.id === "C2")?.because, ["S1", "S9"]);
  });
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("stale() against a reference closure", () => {
  for (let seed = 1; seed <= 12; seed++) {
    it(`matches a naive fixed point on a random graph, seed ${seed}`, async () => {
      const random = mulberry32(seed);
      const pick = (n: number) => 1 + Math.floor(random() * n);
      const sources = ["S1", "S2", "S3"];
      const artifacts = ["A1", "A2", "A3", "A4", "A5"];
      const claims = ["C1", "C2", "C3", "C4"];
      const edges: [string, string][] = []; // "kind:id" → "kind:id"
      const entities: Fixture[] = [
        ...sources.map(source),
        ...artifacts.map(artifact),
        ...claims.map((id, i) => claim(id, [`Q${(i % 3) + 1}`])),
      ];
      claims.forEach((id, i) => {
        edges.push([`claim:${id}`, `question:Q${(i % 3) + 1}`]);
        // links target a source or an artifact
        const target =
          random() < 0.5 ? ref("source", `S${pick(3)}`) : ref("artifact", `A${pick(5)}`);
        entities.push(link(`E${i + 1}`, id, target));
        edges.push([`${target.kind}:${target.id}`, `claim:${id}`]);
      });
      await commit("tx-seed", entities);
      for (let i = 0; i < 6; i++) {
        const used = random() < 0.4 ? ref("source", `S${pick(3)}`) : ref("artifact", `A${pick(5)}`);
        const made = `A${pick(5)}`;
        if (used.id === made) continue; // an artifact does not derive from itself
        await ledger.append(derivation(`ev-g${i}`, [used], [ref("artifact", made)]));
        edges.push([`${used.kind}:${used.id}`, `artifact:${made}`]);
      }
      const retracted = sources.filter(() => random() < 0.4);
      for (const id of retracted) await ledger.retractSource(id, { reason: "r", agent: "me" });

      const reasons = new Map<string, Set<string>>(
        retracted.map((s) => [`source:${s}`, new Set([s])]),
      );
      for (let changed = true; changed; ) {
        changed = false;
        for (const [from, to] of edges) {
          for (const why of reasons.get(from) ?? []) {
            const set = reasons.get(to) ?? new Set<string>();
            if (!set.has(why)) {
              set.add(why);
              reasons.set(to, set);
              changed = true;
            }
          }
        }
      }
      const expected = (kind: string) =>
        [...reasons.entries()]
          .filter(([key]) => key.startsWith(`${kind}:`))
          .map(([key, why]) => ({ id: key.slice(kind.length + 1), because: [...why].sort() }))
          .sort((a, b) => a.id.localeCompare(b.id));
      const stale = await ledger.stale();
      assert.deepEqual(stale.claims, expected("claim"));
      assert.deepEqual(stale.artifacts, expected("artifact"));
      assert.deepEqual(stale.questions, expected("question"));
    });
  }
});
