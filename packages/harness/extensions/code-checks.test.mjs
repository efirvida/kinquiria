import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FileLedger, CANONICALIZATION_VERSION, revisionHash, sha256Hex } from "@kinquiria/ledger";
import { codeDelegate } from "../dist/delegation/code.js";
import { recordChecks } from "../dist/write-tools.js";

test("code delegation rejects the research repo and ancestors before spawn; uses separate pi, timeout and handoff", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-code-test-")));
  try {
    const research = join(root, "research"); const repo = join(root, "code"); mkdirSync(research); mkdirSync(repo);
    let spawned = 0; const calls = [];
    const deps = {
      git: async (cwd, args) => args.includes("--show-toplevel") ? cwd : args.includes("--is-inside-work-tree") ? "true" : "file.ts\n",
      run: async (command, args, options) => { spawned++; calls.push({ command, args, options }); return { exitCode: 0, timedOut: false }; },
    };
    for (const path of [research, root]) await assert.rejects(codeDelegate({ researchDir: research, repo: path, brief: "bounded change", gentlePi: "/installed/gentle-pi", timeoutMs: 100 }, deps), /research/);
    assert.equal(spawned, 0);
    const result = await codeDelegate({ researchDir: research, repo, brief: "bounded change", gentlePi: "/installed/gentle-pi", timeoutMs: 100 }, deps);
    assert.equal(result.exitCode, 0); assert.deepEqual(result.changedPaths, ["file.ts"]);
    assert.equal(calls[0].command, "pi"); assert.ok(calls[0].args.includes("--no-extensions"));
    assert.ok(calls[0].args.includes("/installed/gentle-pi")); assert.equal(calls[0].options.timeoutMs, 100);
    assert.ok(result.handoffPath.startsWith(repo));
    await assert.rejects(codeDelegate({ researchDir: research, repo, brief: "x", gentlePi: "" }, deps), /KINQUIRIA_GENTLE_PI/);
    await assert.rejects(codeDelegate({ researchDir: research, repo, brief: "x", gentlePi: "/p", timeoutMs: 0 }, deps), /timeout/);
    deps.git = async () => "false";
    await assert.rejects(codeDelegate({ researchDir: research, repo, brief: "x", gentlePi: "/p" }, deps), /git work tree/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("code subprocess explicitly selects configurable model and capped thinking", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-code-model-test-")));
  const saved = Object.fromEntries(["KINQUIRIA_CODE_MODEL", "KINQUIRIA_CODE_THINKING", "KINQUIRIA_MAX_THINKING"].map(k => [k, process.env[k]]));
  try {
    const research = join(root, "research"); const repo = join(root, "code"); mkdirSync(research); mkdirSync(repo);
    const calls = [];
    const deps = { git: async (cwd, args) => args.includes("--show-toplevel") ? cwd : args.includes("--is-inside-work-tree") ? "true" : "", run: async (_command, args) => { calls.push(args); return { exitCode: 0, timedOut: false }; } };
    const request = { researchDir: research, repo, brief: "bounded", gentlePi: "/installed/gentle-pi" };
    delete process.env.KINQUIRIA_CODE_MODEL; delete process.env.KINQUIRIA_CODE_THINKING; delete process.env.KINQUIRIA_MAX_THINKING;
    await codeDelegate(request, deps);
    assert.equal(calls[0][calls[0].indexOf("--model") + 1], "nan/glm5.3-flash");
    assert.equal(calls[0][calls[0].indexOf("--thinking") + 1], "low");
    process.env.KINQUIRIA_CODE_MODEL = "nan/qwen3.6"; process.env.KINQUIRIA_CODE_THINKING = "high"; process.env.KINQUIRIA_MAX_THINKING = "medium";
    await codeDelegate(request, deps);
    assert.equal(calls[1][calls[1].indexOf("--model") + 1], "nan/qwen3.6");
    assert.equal(calls[1][calls[1].indexOf("--thinking") + 1], "medium");
    process.env.KINQUIRIA_CODE_THINKING = "max";
    await assert.rejects(codeDelegate(request, deps), /thinking/);
    assert.equal(calls.length, 2);
  } finally {
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    rmSync(root, { recursive: true, force: true });
  }
});

test("code delegation reports changed paths in a new repository without HEAD", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-code-unborn-test-")));
  try {
    const research = join(root, "research"); const repo = join(root, "code"); mkdirSync(research); mkdirSync(repo);
    const deps = {
      git: async (cwd, args) => {
        if (args.includes("--show-toplevel")) return cwd;
        if (args.includes("--is-inside-work-tree")) return "true";
        if (args.includes("HEAD")) throw Error("unborn HEAD");
        if (args.includes("--others")) return "sum.mjs\0handoff.md\0";
        return "";
      },
      run: async () => ({ exitCode: 0, timedOut: false }),
    };
    const result = await codeDelegate({ researchDir: research, repo, brief: "bounded", gentlePi: "/installed/gentle-pi" }, deps);
    assert.equal(result.exitCode, 0);
    assert.deepEqual(result.changedPaths, ["handoff.md", "sum.mjs"]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("batch checks require one person confirmation, reject invalid batches without writes, retain separate checks", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-checks-test-")));
  try {
    const ledger = new FileLedger(join(root, "research"));
    const bytes = JSON.stringify({ kind: "claim", id: "C-1", text: "bounded", questionIds: [] });
    await ledger.commitTransaction({ transaction: { schemaVersion: 1, transactionId: "seed", phase: "commit", ts: "2026-10-25T12:00:00Z", author: { id: "fixture" }, canonicalization: CANONICALIZATION_VERSION, baseRevisions: [], eventId: "seed", changes: [{ path: "claims/C-1.json", operation: "create", newByteHash: sha256Hex(bytes), newCanonicalHash: revisionHash(JSON.parse(bytes)) }] }, event: { schemaVersion: 1, id: "seed", ts: "2026-10-25T12:00:00Z", type: "derivation", activity: { kind: "synthesis", instrument: "fixture", capabilityVersion: "1" }, used: [], generated: [{ kind: "claim", id: "C-1" }], agent: { id: "fixture" }, outcome: "success" }, contents: { "claims/C-1.json": bytes } });
    const check = id => ({ id, subject: { kind: "claim", id: "C-1", revision: sha256Hex(bytes) }, dimension: "semantic-support", inputs: [], procedure: { id: "panel", version: "1" }, performedBy: { id: "R1", exposure: "blind" }, outcome: "inconclusive", reason: "limited", limitations: [] });
    const request = { workspace: root, ledgerRoot: "research", checks: [check("CHK-1"), check("CHK-2")] };
    const journal = join(root, "research/ledger/journal");
    let confirms = 0; const ui = { hasUI: true, confirm: async () => { confirms++; return false; } };
    await assert.rejects(recordChecks(request, { ui: { ...ui, hasUI: false } }), /needs a person/);
    assert.equal((await recordChecks(request, { ui })).status, "declined"); assert.equal(confirms, 1);
    assert.equal(existsSync(join(root, "research/checks/CHK-1.json")), false);
    const before = await ledger.check();
    ui.confirm = async () => { confirms++; return true; };
    await assert.rejects(recordChecks({ ...request, checks: [check("../bad")] }, { ui }), /id/);
    assert.equal(confirms, 1); assert.deepEqual(await ledger.check(), before);
    const accepted = await recordChecks(request, { ui });
    assert.equal(accepted.status, "recorded"); assert.equal(confirms, 2);
    assert.equal((await ledger.checks({ kind: "claim", id: "C-1" }, sha256Hex(bytes))).length, 2);
    assert.ok(readFileSync(join(root, "research/checks/CHK-1.json"), "utf8").includes('"blind"'));
    assert.ok(existsSync(journal));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
