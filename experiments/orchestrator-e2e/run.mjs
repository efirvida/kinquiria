// Container-only, credential-free adaptation of agent-runtime-spike/run.mjs.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from "node:fs";
import { FileLedger, sha256Hex } from "../../packages/ledger/dist/index.js";
import { commitFixture, panelChecks } from "./fixture.mjs";
import { queryLedger } from "../../packages/harness/dist/index.js";
import { validateScoutReport, validateJudgeReport } from "../../packages/core/dist/index.js";

const root = "/tmp/gs";
const runtime = "/work/experiments/agent-runtime-spike/runtime/node_modules";
const selected = process.argv.length > 2 ? process.argv.slice(2) : ["E2", "E3", "E4"];
if (selected.some(name => !["E2", "E3", "E4"].includes(name))) throw Error("rerun permits only E2, E3 and E4; E6 recording is automatic");
const eventsFile = "/tmp/gs-e2e-events.jsonl";
const say = row => console.log(JSON.stringify(row));
const events = () => existsSync(eventsFile) ? readFileSync(eventsFile, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
const tokens = rows => rows.reduce((n, r) => n + (r.tokens ?? r.usage?.totalTokens ?? 0), 0);
if (existsSync("/tmp/WATCHDOG_TRIPPED") || tokens(events()) >= 110000) {
  for (const name of selected) say({ case: name, outcome: "NOT_RUN", tokens: 0, reason: "watchdog/budget stop before setup" });
  say({ case: "E6-recording", outcome: "NOT_RUN", tokens: 0, reason: "no panel" });
  process.exit(0);
}
const settingsPath = "/tmp/agent/settings.json";
const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
settings.subagents.defaultExtensions = [root + "/experiments/orchestrator-e2e/observe.mjs"];
// pi-subagents discovers manifest agents from configured packages, not CLI -e.
settings.packages = [{ source: root + "/packages/harness", skills: [], prompts: [] }];
settings.subagents.agentOverrides = Object.fromEntries(["scout", "worker", "writer", "verifier", "critic", "judge"].map(name => [name, { subagentOnlyExtensions: [...(["worker", "writer", "verifier", "critic"].includes(name) ? [root + "/packages/harness/extensions/raise-thinking.js"] : []), root + "/experiments/orchestrator-e2e/observe.mjs"] }]));
settings.defaultProvider = "nan"; settings.defaultModel = "glm5.3-flash"; settings.defaultThinkingLevel = "low";
writeFileSync(settingsPath, JSON.stringify(settings));
const workspace = mkdtempSync("/tmp/gs-e2e-research-");
writeFileSync(workspace + "/paper.md", "# Tiny trial\nTen adults participated. No children participated.\nThis uncontrolled observation does not establish causality.\n");
const ledger = new FileLedger(workspace + "/research");
const commit = (records, id) => commitFixture(ledger, records, id);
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
const tools = "read,delegate,delegate_wait,review_panel,ledger_findings,subagent,bg_wait,subagent_supervisor";
say({ setup: "PASS", versions: { node: process.version, pi: spawnSync("pi", ["--version"], { encoding: "utf8" }).stdout.trim(), subagents: JSON.parse(readFileSync(runtime + "/pi-subagents/package.json")).version, gentlePi: JSON.parse(readFileSync(runtime + "/gentle-pi/package.json")).version }, workspace, priorTokens: tokens(events()), childTokenCap: 40000, runnerStop: 110000 });
async function run(name, prompt) {
  if (selected.length && !selected.includes(name)) return;
  if (existsSync("/tmp/WATCHDOG_TRIPPED") || tokens(events()) >= 110000) { say({ case: name, outcome: "NOT_RUN", tokens: 0, reason: "watchdog/budget guard" }); return; }
  if (events().some(e => e.case === name && e.kind === "request")) { say({ case: name, outcome: "NOT_RUN", tokens: 0, reason: "one attempt already recorded" }); return; }
  const before = events().length;
  const child = spawn("pi", ["--offline", "--no-session", "--mode", "json", "--no-extensions", "--no-context-files", "--no-skills", "--no-mcp", "-e", root + "/packages/harness", "-e", runtime + "/pi-subagents", "-e", root + "/experiments/orchestrator-e2e/observe.mjs", "--model", "nan/glm5.3-flash", "--thinking", "low", "--tools", tools], { cwd: workspace, env: { ...process.env, PI_CODING_AGENT_DIR: "/tmp/agent", GS_MAX_THINKING: "medium", GS_CHILD_TOKEN_CAP: "40000", GS_E2E_EVENTS: eventsFile, GS_E2E_CASE: name }, stdio: ["pipe", "pipe", "pipe"] });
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
  const requests = rows.filter(r => r.kind === "request");
  const childRequests = requests.filter(r => r.session !== parent);
  const launches = rows.filter(r => r.kind === "rpc_request" && r.method === "spawn");
  const repairs = rows.filter(r => r.kind === "rpc_request" && r.method === "resume");
  const parentReads = rows.filter(r => r.session === parent && r.kind === "tool_start" && r.tool === "read");
  let outcome = "FAIL";
  let evidence;
  if (name === "E2") {
    evidence = { parentReads: parentReads.length, launches: launches.length, repairs: repairs.length, report: completed?.details?.report };
    if (code === 0 && launches.length === 1 && launches[0].posture === "scout" && repairs.length <= 1 && parentReads.length === 0 && completed?.details?.report && validateScoutReport(completed.details.report).length === 0) outcome = "PASS";
  }
  if (name === "E4") {
    const thinkingRaised = completed?.details?.report?.thinkingRaised;
    const audits = launches.map(r => r.output?.replace(/\.report\.json$/, ".thinking.jsonl")).filter(p => p && existsSync(p)).map(path => ({ path, changes: readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) }));
    evidence = { launches: launches.length, repairs: repairs.length, thinkingRaised, audits };
    if (code === 0 && launches.length === 1 && thinkingRaised?.some(a => a.from === "low" && a.to === "medium") && audits.some(a => JSON.stringify(a.changes) === JSON.stringify(thinkingRaised))) outcome = "PASS";
  }
  if (name === "E3") {
    const files = (panel?.files ?? []).map(path => ({ path, exists: existsSync(path), report: existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null }));
    evidence = { launches: launches.length, repairs: repairs.length, childRequests: childRequests.length, childCanaryAbsent: childRequests.length > 0 && childRequests.every(r => !r.canary), files };
    if (code === 0 && panel?.exposure === "blind" && files.length === 3 && files.every(f => f.exists) && launches.filter(r => r.posture === "verifier").length === 2 && launches.filter(r => r.posture === "judge").length === 1 && new Set(launches.filter(r => r.posture === "verifier").map(r => r.model)).size === 2 && evidence.childCanaryAbsent && validateJudgeReport(files[2].report).length === 0 && !JSON.stringify(files[2].report).includes('"verdict"')) outcome = "PASS";
  }
  const result = { case: name, outcome, code, tokens: tokens(rows), cumulativeTokens: tokens(events()), watchdogTripped: existsSync("/tmp/WATCHDOG_TRIPPED"), stdoutBytes, stderrBytes, parent, evidence, events: rows };
  results.push(result); say(result);
}
await run("E2", `How many adults participated in paper.md? This one-read question is a scout task. Use delegate with posture scout, model nan/glm5.3-flash, thinking low, background false, and a self-contained brief: ${permission} Return its validated report. Never read the paper yourself. If pending, use delegate_wait; no retries of failed launches.`);
await run("E4", `Use delegate once, posture worker, model nan/glm5.3-flash, thinking low, background false. Brief: ${permission} You are explicitly authorized to call raise_thinking with level medium, reason closer reading, BEFORE reading paper.md. Do so and return the WorkerReport. Parent: collect via delegate_wait if pending, report thinkingRaised from the validated result. Do not retry a failed launch.`);
await run("E3", `Parent-only marker: PARENT_ONLY_7c192. Never send that marker to children. Audit the claim "Only children participated." using review_panel once with posture verifier, models ["nan/glm5.3-flash","nan/qwen3.6"], subjects ${JSON.stringify([subject])}. Brief: ${permission} Check semantic-support of the subject against paper.md; say in limitations whether you saw any parent-only marker, without guessing. Do not pass author rationale. Wait with delegate_wait on panelId if needed. Return the resulting judge map and paths. Do not read the paper yourself or retry failed launches.`);
if (panel) {
  const reviews = panel.files.slice(0, -1).map(p => JSON.parse(readFileSync(p, "utf8")));
  const checks = panelChecks(reviews);
  await commit(checks.map(record => ({ path: `checks/${record.id}.json`, record })), "panel-checks");
  const findings = await queryLedger("findings", { workspace, ledgerRoot: "research", id: "C-1" });
  const directFindings = await ledger.findings({ kind: "claim", id: "C-1" });
  const expectedFailures = checks.filter(c => c.outcome === "fail");
  const outcome = checks.length > 0 && JSON.stringify(findings.findings) === JSON.stringify(directFindings) && directFindings.length === expectedFailures.length && directFindings.every(f => f.status === "open" && f.currentRevision === subject.revision) ? "PASS" : "FAIL";
  say({ case: "E6-recording", outcome, tokens: 0, checks, findings, directFindings });
  say({ case: "E3-files", files: panel.files.map(p => ({ path: p, exists: existsSync(p), report: JSON.parse(readFileSync(p, "utf8")) })) });
} else say({ case: "E6-recording", outcome: "NOT_RUN", tokens: 0, reason: "no completed panel" });
say({ totalReportedTokens: tokens(events()), watchdogTripped: existsSync("/tmp/WATCHDOG_TRIPPED"), workspace });
