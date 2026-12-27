import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ComputeService, describeEnvironment, RunStore, SimulatedBackend } from "./dist/index.js";
import { LocalBackend, localSpec, RuntimeSandbox } from "./dist/local.js";

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "compute-local-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "in.csv"), "1,2\n");
  return root;
}
function setup(t, overrides = {}) {
  const root = fixture(t);
  const calls = [];
  const sandbox = { available: async () => true, execute: async (request) => { calls.push(request); return { exitCode: 0, stdout: "ok\n", stderr: "", isolation: { layers: ["bwrap"], status: "enforced" } }; }, ...overrides };
  const backend = new LocalBackend(sandbox);
  const store = new RunStore(join(root, "runs"));
  const grant = { id: "G", backend: "local", operations: ["submit", "collect", "cancel"], maxCost: 0, maxWallSeconds: 10, readPaths: [join(root, "in.csv")], writePaths: [join(root, "out.csv")], network: false, networkHosts: [], secrets: [], expiresAt: 1000 };
  const service = new ComputeService({ store, backend, grants: [grant], clock: () => 0 });
  const spec = localSpec({ command: "echo ok", cwd: root, reads: grant.readPaths, writes: [], networkHosts: [], wallSeconds: 2 });
  return { root, calls, sandbox, service, store, spec, grant };
}
test("local execution records exact command hash, input hashes, environment and logs, not a reproduction check", async t => {
  const { service, spec, calls, root } = setup(t);
  const queued = await service.submit(spec);
  const [run] = await service.refresh();
  assert.equal(queued.state, "queued");
  assert.equal(run.state, "done");
  assert.equal(run.codeHash, `sha256:${createHash("sha256").update("echo ok").digest("hex")}`);
  assert.match(run.envDigest, /^sha256:[a-f0-9]{64}$/);
  assert.match(run.inputs[join(root, "in.csv")], /^sha256:/);
  assert.deepEqual(run.outputs, { stdout: "ok\n", stderr: "", exitCode: "0" });
  assert.equal(run.reproduction, undefined);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].reads, spec.reads);
  assert.deepEqual(calls[0].networkHosts, []);
  assert.equal(calls[0].wallSeconds, 2);
});
test("unavailable sandbox fails closed with a durable failed Run and no execution", async t => {
  const { service, spec, calls } = setup(t, { available: async () => false });
  await service.submit(spec);
  const [run] = await service.refresh();
  assert.equal(run.state, "failed");
  assert.equal(run.failure, "sandbox unavailable");
  assert.equal(calls.length, 0);
});
test("a Run whose sandbox reports unavailable isolation fails and records the posture", async t => {
  const isolation = { layers: ["bwrap"], status: "unavailable" };
  const { service, spec } = setup(t, { execute: async () => ({ exitCode: 0, stdout: "ok\n", stderr: "", isolation }) });
  await service.submit(spec);
  const [run] = await service.refresh();
  assert.equal(run.state, "failed");
  assert.match(run.failure, /isolation/);
  assert.deepEqual(run.isolation, isolation);
  assert.equal(run.outputs, undefined);
});
test("a conda environment descriptor is recorded as a verified snapshot on the Run", async t => {
  const environment = { kind: "conda", name: "analysis", lock: "@EXPLICIT\nhttps://conda.example/pkg-a.tar.bz2\n" };
  const { service, root, grant } = setup(t);
  const spec = localSpec({ command: "echo ok", cwd: root, reads: grant.readPaths, writes: [], networkHosts: [], wallSeconds: 2, environment });
  const expected = describeEnvironment(environment);
  await service.submit(spec);
  const [run] = await service.refresh();
  assert.equal(run.state, "done");
  assert.equal(run.environment.kind, "conda");
  assert.equal(run.environmentSnapshot.digest, expected.digest);
  assert.equal(run.environmentSnapshot.lockDigest, expected.lockDigest);
});
test("localSpec refuses a conda descriptor without a lock", t => {
  const root = fixture(t);
  assert.throws(() => localSpec({ command: "true", cwd: root, reads: [], writes: [], networkHosts: [], wallSeconds: 1, environment: { kind: "conda", name: "analysis" } }));
});
test("write and network host grants are checked before contacting the sandbox", async t => {
  const { service, spec, calls } = setup(t);
  for (const patch of [{ writes: ["/not-granted"] }, { network: true, networkHosts: ["example.com"] }]) {
    const run = await service.submit({ ...spec, ...patch });
    assert.equal(run.state, "blocked");
    assert.equal(run.reserved, 0);
    assert.equal(run.handle, undefined);
  }
  assert.equal(calls.length, 0);
});
test("an explicit network grant allows only its listed hosts; legacy boolean grants still work", async t => {
  const { grant, store, spec } = setup(t);
  const backend = new SimulatedBackend({ id: "local", clock: () => 0 });
  const allowed = new ComputeService({ store, backend, grants: [{ ...grant, network: true, networkHosts: ["example.com:443"] }], clock: () => 0 });
  assert.equal((await allowed.submit({ ...spec, network: true, networkHosts: ["example.com:443"] })).state, "queued");
  const denied = await allowed.submit({ ...spec, network: true, networkHosts: ["other.example:443"] });
  assert.equal(denied.state, "blocked");
  assert.equal(denied.blockedReason, "network host not granted: other.example:443");
  assert.equal(denied.reserved, 0);
  assert.equal(denied.handle, undefined);
  assert.equal(backend.submitted, 1);
  const legacy = new ComputeService({ store, backend, grants: [{ ...grant, network: true }], clock: () => 0 });
  const { networkHosts: _hosts, writes: _writes, ...oldSpec } = spec;
  assert.equal((await legacy.submit({ ...oldSpec, network: true })).state, "queued");
  assert.equal(backend.submitted, 2);
});

test("local validation rejects unsafe duration, wildcard paths and unbounded network", t => {
  const root = fixture(t);
  const base = { command: "true", cwd: root, reads: [], writes: [], networkHosts: [], wallSeconds: 1 };
  for (const patch of [{ wallSeconds: 0 }, { wallSeconds: NaN }, { wallSeconds: Infinity }, { reads: ["/tmp/*"] }, { networkHosts: ["*"] }]) {
    assert.throws(() => localSpec({ ...base, ...patch }));
  }
});
test("sandbox errors and nonzero exits are durable failures", async t => {
  for (const execute of [async () => { throw new Error("sandbox setup failed"); }, async () => ({ exitCode: 9, stdout: "partial", stderr: "bad" })]) {
    const { service, spec } = setup(t, { execute });
    await service.submit(spec);
    const [run] = await service.refresh();
    assert.equal(run.state, "failed");
    assert.ok(run.failure);
  }
});
test("local outputs include hashes of declared output files and preserve logs", async t => {
  const { service, spec, root, grant } = setup(t, { execute: async request => {
    writeFileSync(request.writes[0], "computed");
    return { exitCode: 0, stdout: "ok\n", stderr: "", isolation: { layers: ["bwrap"], status: "enforced" } };
  } });
  writeFileSync(join(root, "out.csv"), "");
  await service.submit({ ...spec, writes: grant.writePaths });
  const [run] = await service.refresh();
  assert.equal(run.state, "done");
  assert.equal(run.outputs[join(root, "out.csv")], `sha256:${createHash("sha256").update("computed").digest("hex")}`);
  assert.equal(run.outputs.stdout, "ok\n");
  assert.equal(run.outputs.stderr, "");
  assert.equal(run.outputs.exitCode, "0");
});

test("a sandbox whose programs are installed and cannot isolate is not available, and is tried again", async () => {
  const { spawnSync } = await import("node:child_process");
  const present = !spawnSync("bwrap", ["--version"]).error;
  let exitCode = 1, tried = 0;
  class Refused extends RuntimeSandbox {
    async execute() { tried++; return { exitCode, stdout: "", stderr: "Permission denied" }; }
  }
  const sandbox = new Refused();
  assert.equal(await sandbox.available(), false);
  exitCode = 0;
  assert.equal(await sandbox.available(), present);
  assert.equal(await sandbox.available(), present);
  assert.equal(tried, present ? 2 : 0, "once it works it is not tried again");
});

test("real Linux sandbox: echo, out-of-grant file and network off", async t => {
  const { spawnSync } = await import("node:child_process");
  if (spawnSync("bwrap", ["--version"]).error) return t.skip("bwrap missing: real sandbox test requires bubblewrap");
  const root = fixture(t);
  const sandbox = new RuntimeSandbox();
  assert.equal(await sandbox.available(), true, "sandbox dependencies must be available on this host");
  const request = { command: "echo sandboxed", cwd: root, reads: [], writes: [], networkHosts: [], wallSeconds: 5 };
  const echo = await sandbox.execute(request);
  assert.equal(echo.exitCode, 0, echo.stderr);
  assert.equal(echo.stdout, "sandboxed\n");
  const denied = await sandbox.execute({ ...request, command: `cat '${join(root, "in.csv")}'` });
  assert.notEqual(denied.exitCode, 0);
  assert.equal(denied.stdout, "");
  const granted = await sandbox.execute({ ...request, command: `cat '${join(root, "in.csv")}'`, reads: [join(root, "in.csv")] });
  assert.equal(granted.exitCode, 0, granted.stderr);
  assert.equal(granted.stdout, "1,2\n");
  const timed = await sandbox.execute({ ...request, command: "sleep 5", wallSeconds: 0.1 });
  assert.equal(timed.exitCode, 124);
  assert.equal(timed.stderr, "sandbox command timed out");
  const network = await sandbox.execute({ ...request, command: "curl --fail --max-time 2 https://example.com" });
  assert.notEqual(network.exitCode, 0);
  assert.equal(network.stdout, "");
  assert.match(network.stderr, /403|[Bb]locked|[Dd]enied|Proxy CONNECT aborted/);
});
