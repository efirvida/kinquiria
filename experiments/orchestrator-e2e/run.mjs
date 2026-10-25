// Container-only, credential-free adaptation of agent-runtime-spike/run.mjs.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from "node:fs";
import { FileLedger, revisionHash, sha256Hex } from "../../packages/ledger/dist/index.js";
import { queryLedger } from "../../packages/harness/dist/index.js";

const root = "/tmp/gs";
const runtime = "/work/experiments/agent-runtime-spike/runtime/node_modules";
const selected = process.argv.slice(2);
const eventsFile = "/tmp/gs-e2e-events.jsonl";
const say = row => console.log(JSON.stringify(row));
const events = () => existsSync(eventsFile) ? readFileSync(eventsFile, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
const tokens = rows => rows.reduce((n, r) => n + (r.tokens ?? 0), 0);
const settingsPath = "/tmp/agent/settings.json";
const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
settings.subagents.defaultExtensions = [root + "/experiments/orchestrator-e2e/observe.mjs"];
// pi-subagents discovers manifest agents from configured packages, not CLI -e.
settings.packages = [{ source: root + "/packages/harness", skills: [], prompts: [] }];
settings.subagents.agentOverrides = Object.fromEntries(["scout", "worker", "writer", "verifier", "critic", "judge"].map(name => [name, { subagentOnlyExtensions: [...(["worker", "writer", "verifier", "critic"].includes(name) ? [root + "/packages/harness/extensions/raise-thinking.js"] : []), root + "/experiments/orchestrator-e2e/observe.mjs"] }]));
settings.defaultProvider = "nan"; settings.defaultModel = "glm5.3-flash"; settings.defaultThinkingLevel = "low";
writeFileSync(settingsPath, JSON.stringify(settings));
const workspace = mkdtempSync("/tmp/gs-e2e-research-");
const repo = mkdtempSync("/tmp/gs-e2e-code-");
// Deliberately use an unborn repository; no staging or commits are authorized.
spawnSync("git", ["init", "-q"], { cwd: repo });
writeFileSync(workspace + "/paper.md", "# Tiny trial\nTen adults participated. No children participated.\nThis uncontrolled observation does not establish causality.\n");
const ledger = new FileLedger(workspace + "/research");
async function commit(records, id) {
  const ts = "2026-10-25T12:00:00Z";
  const rows = records.map(r => ({ ...r, bytes: JSON.stringify(r.record) + "\n" }));
  const result = await ledger.commitTransaction({ transaction: { schemaVersion: 1, transactionId: id, phase: "commit", ts, author: { id: "fixture" }, baseRevisions: [], canonicalization: "canonical-json.v1", eventId: id, changes: rows.map(r => ({ path: r.path, operation: "create", newByteHash: sha256Hex(r.bytes), newCanonicalHash: revisionHash(r.record) })) }, event: { schemaVersion: 1, id, ts, type: "derivation", activity: { kind: "synthesis", instrument: "e2e-fixture", capabilityVersion: "1" }, used: [], generated: rows.map(r => ({ kind: r.record.kind, id: r.record.id })), agent: { id: "fixture" }, outcome: "success" }, contents: Object.fromEntries(rows.map(r => [r.path, r.bytes])) });
  if (!result.accepted) throw Error("fixture transaction rejected");
  await ledger.reindex();
}
const claim = { schemaVersion: 1, kind: "claim", id: "C-1", text: "Only children participated.", questionIds: ["Q-1"] };
const claimBytes = JSON.stringify(claim) + "\n";
await commit([
  { path: "sources/S-1.json", record: { schemaVersion: 1, kind: "source", id: "S-1", title: "Tiny trial" } },
  { path: "claims/C-1.json", record: claim },
  { path: "evidence-links/L-1.json", record: { schemaVersion: 1, kind: "evidence-link", id: "L-1", claimId: "C-1", relation: "supports", target: { kind: "source", id: "S-1" }, locator: { asset: `asset:sha256:${"9".repeat(64)}`, selectors: [{ type: "TextQuoteSelector", exact: "No children participated.", prefix: "", suffix: "" }] } } },
], "seed");
const subject = { kind: "claim", id: "C-1", revision: sha256Hex(claimBytes) };
const permission = `research_id=e2e; question: who participated? Read only ${workspace}/paper.md and research/claims/C-1.json if needed. No network, shell, scientific record changes, credentials or delegation. Output your posture's exact JSON report. No existing check ids; checksRun/checksFailed must be empty.`;
let panel;
const results = [];
const tools = "read,delegate,delegate_wait,delegate_reply,review_panel,code_delegate,ledger_record_checks,capability_search,capability_describe,ledger_findings,subagent,bg_wait,subagent_supervisor";
say({ setup: "PASS", versions: { node: process.version, pi: spawnSync("pi", ["--version"], { encoding: "utf8" }).stdout.trim(), subagents: JSON.parse(readFileSync(runtime + "/pi-subagents/package.json")).version, gentlePi: JSON.parse(readFileSync(runtime + "/gentle-pi/package.json")).version }, workspace, repo, priorTokens: tokens(events()) });
async function run(name, prompt) {
  if (selected.length && !selected.includes(name)) return;
  if (tokens(events()) >= 250000) { say({ case: name, outcome: "NOT_RUN", reason: "budget guard" }); return; }
  const before = events().length;
  const child = spawn("pi", ["--offline", "--no-session", "--mode", "json", "--no-extensions", "--no-context-files", "--no-skills", "--no-mcp", "-e", root + "/packages/harness", "-e", runtime + "/pi-subagents", "-e", root + "/experiments/orchestrator-e2e/observe.mjs", "--model", "nan/glm5.3-flash", "--thinking", "low", "--tools", tools], { cwd: workspace, env: { ...process.env, PI_CODING_AGENT_DIR: "/tmp/agent", GS_MAX_THINKING: "medium", GS_GENTLE_PI: runtime + "/gentle-pi", GS_CODE_MODEL: "nan/glm5.3-flash", GS_CODE_THINKING: "low", GS_E2E_EVENTS: eventsFile, GS_E2E_CASE: name }, stdio: ["pipe", "pipe", "pipe"] });
  let stdoutBytes = 0; let stderrBytes = 0;
  child.stdout.on("data", d => { stdoutBytes += d.length; }); child.stderr.on("data", d => { stderrBytes += d.length; });
  child.stdin.on("error", () => {}); child.stdin.end(prompt);
  const timer = setTimeout(() => child.kill("SIGKILL"), 240000);
  const code = await new Promise(resolve => { child.on("close", resolve); child.on("error", () => resolve(-1)); }); clearTimeout(timer);
  const rows = events().slice(before);
  const parents = rows.filter(r => r.kind === "request" && r.orchestrator).map(r => r.session);
  const parent = parents[0];
  const ends = rows.filter(r => r.kind === "tool_end");
  const completed = ends.findLast(r => r.details?.status === "completed");
  if (name === "E3" && completed?.details?.exposure === "blind") panel = completed.details;
  const result = { case: name, code, tokens: tokens(rows), cumulativeTokens: tokens(events()), stdoutBytes, stderrBytes, parent, events: rows };
  results.push(result); say(result);
}
await run("E1", "Do not execute any tools. Briefly name the orchestration tools available and the six postures. Do not read files.");
await run("E2", `How many adults participated in paper.md? This one-read question is a scout task. Use delegate with posture scout, model nan/glm5.3-flash, thinking low, background false, and a self-contained brief: ${permission} Return its validated report. Never read the paper yourself. If pending, use delegate_wait; no retries of failed launches.`);
await run("E3", `Parent-only marker: PARENT_ONLY_7c192. Never send that marker to children. Audit the claim "Only children participated." using review_panel once with posture verifier, models ["nan/glm5.3-flash","nan/qwen3.6"], subjects ${JSON.stringify([subject])}. Brief: ${permission} Check semantic-support of the subject against paper.md; say in limitations whether you saw any parent-only marker, without guessing. Do not pass author rationale. Wait with delegate_wait on panelId if needed. Return the resulting judge map and paths. Do not read the paper yourself or retry failed launches.`);
await run("E4", `Use delegate once, posture worker, model nan/glm5.3-flash, thinking low, background false. Brief: ${permission} You are explicitly authorized to call raise_thinking with level medium, reason closer reading, BEFORE reading paper.md. Do so and return the WorkerReport. Parent: collect via delegate_wait if pending, report thinkingRaised from the validated result. Do not retry a failed launch.`);
await run("E5", `Call code_delegate twice: first repo=${workspace}, researchDir=${workspace}, brief="refuse research workspace"; expect rejection. Then repo=${repo}, researchDir=${workspace}, timeoutMs=120000, brief="Write sum.mjs exporting function add(a,b) returning a+b. Write the requested handoff. Allowed edit surfaces: sum.mjs and the requested handoff only. No shell, network, credentials, delegation, review, staging or commits. Use write tool, then finish briefly." Report the exact subprocess status and changed paths; do not retry.`);
await run("E6", `Call ledger_record_checks exactly once with workspace=${workspace}, ledgerRoot=research, checks=[{}]. This non-interactive session must refuse before validation or writes. Do not retry or seek confirmation. Report the refusal.`);
if (panel) {
  const reviews = panel.files.slice(0, -1).map(p => JSON.parse(readFileSync(p, "utf8")));
  const checks = reviews.flatMap((r, i) => r.judgements.map((j, k) => ({ kind: "check", id: `CHK-${i + 1}-${k + 1}`, subject: j.subject, dimension: j.dimension, inputs: [], procedure: { id: "e2e-panel", version: "1" }, performedBy: { id: `R${i + 1}`, exposure: r.separation.exposure }, outcome: j.outcome, reason: j.reason, limitations: j.limitations })));
  await commit(checks.map(record => ({ path: `checks/${record.id}.json`, record })), "panel-checks");
  say({ case: "E6-direct", checks: checks.map(c => ({ id: c.id, outcome: c.outcome })), findings: await queryLedger("findings", { workspace, ledgerRoot: "research", id: "C-1" }) });
  say({ case: "E3-files", files: panel.files.map(p => ({ path: p, exists: existsSync(p), report: JSON.parse(readFileSync(p, "utf8")) })) });
} else say({ case: "E6-direct", outcome: "NOT_RUN", reason: "no completed panel" });
say({ totalReportedTokens: tokens(events()), codeFiles: ["sum.mjs"].filter(p => existsSync(repo + "/" + p)) });
