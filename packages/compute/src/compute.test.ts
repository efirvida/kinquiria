import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { revisionHash } from "@kinquiria/ledger";
import {
  ComputeService,
  describeEnvironment,
  type Grant,
  RunStore,
  SimulatedBackend,
  toRunEntity,
} from "./index.js";

let dir: string;
let now: number;
let backend: SimulatedBackend;
const clock = () => now;

const grant = (over: Partial<Grant> = {}): Grant => ({
  id: "G-1",
  backend: "sim",
  operations: ["submit", "cancel", "collect"],
  maxCost: 10,
  maxWallSeconds: 600,
  readPaths: ["data/in.csv"],
  network: false,
  secrets: [],
  expiresAt: 1000,
  ...over,
});
const spec = (over = {}) => ({
  command: "python3 fit.py",
  codeHash: "sha256:abc",
  reads: ["data/in.csv"],
  network: false,
  secrets: [] as string[],
  estimatedCost: 3,
  wallSeconds: 60,
  environment: { kind: "none" as const },
  environmentSnapshot: describeEnvironment({ kind: "none" }),
  ...over,
});
const service = (g: Grant = grant()) =>
  new ComputeService({ store: new RunStore(dir), backend, grants: [g], clock });

beforeEach(() => {
  dir = join(tmpdir(), `m5-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  now = 0;
  backend = new SimulatedBackend({ id: "sim", clock });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("submission within a grant", () => {
  it("returns a queued Run with an external handle without blocking", async () => {
    const run = await service().submit(spec());
    assert.equal(run.state, "queued");
    assert.ok(run.handle);
    assert.equal(run.grantId, "G-1");
    assert.equal(run.reserved, 3);
  });

  it("blocks, without contacting the backend, what the grant does not cover", async () => {
    const s = service();
    const cases: [string, object][] = [
      ["network", { network: true }],
      ["read-path", { reads: ["data/other.csv"] }],
      ["secret", { secrets: ["TOKEN"] }],
      ["wall-time", { wallSeconds: 601 }],
      ["cost", { estimatedCost: 11 }],
    ];
    for (const [reason, over] of cases) {
      const run = await s.submit(spec(over));
      assert.equal(run.state, "blocked", reason);
      assert.match(run.blockedReason ?? "", new RegExp(reason));
      assert.equal(run.handle, undefined);
    }
    assert.equal(backend.submitted, 0);
  });

  it("blocks, without contacting the backend, a Run whose environment snapshot does not match", async () => {
    const other = describeEnvironment({ kind: "conda", name: "analysis", lock: "@EXPLICIT\n" });
    const run = await service().submit(spec({ environmentSnapshot: other }));
    assert.equal(run.state, "blocked");
    assert.match(run.blockedReason ?? "", /environment/);
    assert.equal(run.handle, undefined);
    assert.equal(backend.submitted, 0);
  });

  it("blocks when the grant has expired or lacks the operation", async () => {
    now = 1000;
    assert.equal((await service().submit(spec())).state, "blocked");
    now = 0;
    const s = service(grant({ operations: ["cancel"] }));
    assert.equal((await s.submit(spec())).state, "blocked");
  });

  it("accounts reserved cost cumulatively across runs", async () => {
    const s = service();
    for (let i = 0; i < 3; i++) assert.equal((await s.submit(spec())).state, "queued");
    const fourth = await s.submit(spec());
    assert.equal(fourth.state, "blocked");
    assert.match(fourth.blockedReason ?? "", /cost/);
  });

  it("stores secret names only, never values", async () => {
    const g = grant({ secrets: ["TOKEN"] });
    const run = await service(g).submit(spec({ secrets: ["TOKEN"] }));
    const raw = readFileSync(join(dir, run.id, "run.json"), "utf8");
    assert.deepEqual(JSON.parse(raw).secrets, ["TOKEN"]);
  });
});

describe("recovery without the original session", () => {
  it("a new service over the same directory reconciles a finished remote job", async () => {
    const run = await service().submit(spec());
    backend.advance(run.handle as string, "done", {
      outputs: { "out.csv": "sha256:111" },
      cost: 2,
    });
    const fresh = service();
    const [r] = await fresh.refresh();
    assert.equal(r?.state, "done");
    assert.equal(r?.actualCost, 2);
    assert.deepEqual(r?.outputs, { "out.csv": "sha256:111" });
  });

  it("refresh copies the backend's isolation posture into the Run record", async () => {
    const s = service();
    const run = await s.submit(spec());
    const isolation = { layers: ["bwrap"] as const, status: "enforced" as const, assets: {} };
    backend.advance(run.handle as string, "running", { isolation });
    const [running] = await s.refresh();
    assert.deepEqual(running?.isolation, isolation);
    backend.advance(run.handle as string, "done", { outputs: {}, cost: 1, isolation });
    const [done] = await s.refresh();
    assert.equal(done?.state, "done");
    assert.deepEqual(done?.isolation, isolation);
  });

  it("refresh is idempotent and does not double-count cost", async () => {
    const s = service();
    const run = await s.submit(spec());
    backend.advance(run.handle as string, "done", { outputs: {}, cost: 2 });
    await s.refresh();
    const again = await s.refresh();
    assert.equal(again.find((r) => r.id === run.id)?.actualCost, 2);
    assert.equal(s.spent("G-1"), 2);
  });

  it("a handle the backend no longer knows becomes failed(handle_unknown), never done", async () => {
    const s = service();
    const run = await s.submit(spec());
    backend.forget(run.handle as string);
    const [r] = await s.refresh();
    assert.equal(r?.state, "failed");
    assert.equal(r?.failure, "handle_unknown");
  });

  it("a running job whose grant expires is cancelled remotely and marked expired", async () => {
    const s = service();
    const run = await s.submit(spec());
    backend.advance(run.handle as string, "running", {});
    now = 1000;
    const [r] = await s.refresh();
    assert.equal(r?.state, "cancelled");
    assert.equal(r?.failure, "grant_expired");
    assert.equal(backend.cancelled.includes(run.handle as string), true);
  });

  it("cancel releases unspent reservation and is idempotent", async () => {
    const s = service();
    const run = await s.submit(spec());
    assert.equal((await s.cancel(run.id)).state, "cancelled");
    assert.equal((await s.cancel(run.id)).state, "cancelled");
    assert.equal(backend.cancelled.filter((h) => h === run.handle).length, 1);
    assert.equal((await s.submit(spec({ estimatedCost: 10 }))).state, "queued");
  });

  it("a terminal state is never overwritten by a later backend report", async () => {
    const s = service();
    const run = await s.submit(spec());
    backend.advance(run.handle as string, "failed", { failure: "oom" });
    await s.refresh();
    backend.advance(run.handle as string, "done", { outputs: {}, cost: 1 });
    const [r] = await s.refresh();
    assert.equal(r?.state, "failed");
    assert.equal(r?.failure, "oom");
  });

  it("a Run persisted before the remote call returned is failed(submit_interrupted), flagged as possibly started", async () => {
    const crashing = new SimulatedBackend({ id: "sim", clock });
    crashing.submit = async () => {
      throw new Error("process died");
    };
    const s1 = new ComputeService({
      store: new RunStore(dir),
      backend: crashing,
      grants: [grant()],
      clock,
    });
    await assert.rejects(s1.submit(spec()));
    const [r] = await service().refresh();
    assert.equal(r?.state, "failed");
    assert.equal(r?.failure, "submit_interrupted");
    assert.equal(r?.reserved, 0);
  });
});

describe("ledger entity", () => {
  it("serialises a Run as a ledger run entity with a matching canonical hash and no secret values", async () => {
    const run = await service(grant({ secrets: ["TOKEN"] })).submit(spec({ secrets: ["TOKEN"] }));
    const e = toRunEntity(run);
    assert.equal(e.path, `runs/${run.id}.json`);
    assert.deepEqual(e.ref, { kind: "run", id: run.id });
    const content = JSON.parse(e.bytes) as Record<string, unknown>;
    assert.equal(content.kind, "run");
    assert.equal(content.state, "queued");
    assert.equal(content.handle, run.handle);
    assert.equal(content.canonicalHash, revisionHash(content));
    assert.deepEqual(content.secrets, ["TOKEN"]);
  });
});
