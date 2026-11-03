// Lazily exposed read-only tools under the Claude bridge (issue #242), measured with a REAL agent session.
// Five questions, each needing a different read-only capability that is NOT in the session's tool list at the start
// (the agent must find it with capability_search / capability_describe, and, after the fix, may call it through
// capability_call). Counts how many turns get a correct tool call. Opt-in, not part of `pnpm test`: it calls the model
// routed as the project's conversation model (cost) and needs the credentials of a copy of ~/gs-demo.
//
//   pnpm -r build                                       (the server and the harness are run from dist)
//   node tests/live/lazy-tools-eval.mjs [--reps 3] [--only Q1,Q3] [--label before|after] [--keep]
//   node tests/live/lazy-tools-eval.mjs --model nan/glm5.3-flash   route the copy's conversation model to provider/id (only the copy is changed)
//   node tests/live/lazy-tools-eval.mjs --probe [--reps 1]     two-turn timing probe: turn 1 only describes a lazy tool, turn 2 uses it
//
// Needs /tmp/rag-eval-ws/test (the library copy made by tests/live/retrieval-eval.mjs). No index or embedder is used.
// The copy of ~/gs-demo holds copied secrets: it lives in /tmp and is deleted at the end (unless --keep).
// Traces: /tmp/gs-lazy-traces/<label>-<id>-r<k>.json  (full calls and results are read from Pi's own session file).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { copyLiveSetup, liveProject } from "./live-copy.mjs";

const here = new URL(".", import.meta.url).pathname;
const repo = join(here, "../..");
const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const REPS = Number(arg("--reps", "3"));
const ONLY = arg("--only", "") === "" ? null : arg("--only", "").split(",");
const LABEL = arg("--label", "run");
const KEEP = process.argv.includes("--keep");
const MODEL = arg("--model", "");
const PROBE = process.argv.includes("--probe");
const COPY = "/tmp/gs-lazy";
const TRACES = process.env.GS_LIVE_TRACES ?? "/tmp/gs-lazy-traces";
const DEMO = liveProject();
const LIBRARY_SOURCE = "/tmp/rag-eval-ws/test";
const TURN_TIMEOUT_MS = 420_000;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fail = (message) => {
  console.error(`\nSTOP: ${message}`);
  process.exit(2);
};
for (const [path, what] of [
  [DEMO, "the project to copy (~/gs-demo/project, or KINQUIRIA_LIVE_PROJECT)"],
  [LIBRARY_SOURCE, "the library copy (run tests/live/retrieval-eval.mjs first)"],
  [join(repo, "packages/workbench-server/dist/http-entry.js"), "the built server (pnpm -r build)"],
])
  if (!existsSync(path)) fail(`missing ${what}: ${path}`);

// Gold read from the library copy itself, so the answers cannot drift from the data.
const sources = Array.from({ length: 40 }, (_, i) => `S-${String(i + 1).padStart(4, "0")}`).filter((id) => existsSync(join(LIBRARY_SOURCE, "library/sources", `${id}.json`)));
const questions = [
  {
    id: "Q1", capability: "lit.bibliometrics", tools: ["library_bibliometrics"],
    text: "Which author has the most sources in my library, and how many sources were published in 2025?",
    answer: [/Fritz/i, /\b12\b/],
  },
  {
    id: "Q2", capability: "lit.list_libraries", tools: ["library_list_libraries"],
    text: "Which libraries are registered for this project, and how many sources does each one hold?",
    answer: [new RegExp(`\\b${sources.length}\\b`)],
  },
  {
    id: "Q3", capability: "lit.authors", tools: ["library_author_proposals"],
    text: "Does my library list the same author under two different author ids? Name the pairs the library itself proposes as likely duplicates.",
    answer: [/P-0021/, /P-0050/],
  },
  {
    id: "Q4", capability: "lit.keywords", tools: ["library_keyword_groups"],
    text: "How many keyword groups does my library have in total (the groups of spelling variants of one keyword)?",
    answer: [/\b148\b/],
  },
  {
    id: "Q5", capability: "doc.workspace_search", tools: ["workspace_search", "workspace_read"],
    text: "Look in my project notes for the reading note on Okonkwo and tell me what it says about stiffness loss.",
    answer: [/load ratio/i],
  },
].filter((q) => ONLY === null || ONLY.includes(q.id));

// The two-turn probe: turn 1 enables a lazy tool and stops; turn 2 uses it.
const PROBE_TURNS = [
  "Enable the capability lit.list_libraries (find it with capability_search or capability_describe) so that you can use it later. Do not call the tool yet and do not answer anything else: reply with the single word ready.",
  "Now use that tool: which libraries are registered for this project and how many sources does each hold?",
];

rmSync(COPY, { recursive: true, force: true });
mkdirSync(TRACES, { recursive: true });
log(`copying ${DEMO} and the app's setup to ${COPY}`);
const { project, userData } = await copyLiveSetup(repo, DEMO, COPY);
const libraryRoot = join(userData, "libraries/test");
rmSync(libraryRoot, { recursive: true, force: true });
execFileSync("cp", ["-a", LIBRARY_SOURCE, libraryRoot]);
rmSync(join(project, ".workbench/sessions"), { recursive: true, force: true });
for (const f of ["project/project.yaml", "project/libraries.json", "user-data/libraries.json", "user-data/projects.json", "project/.workbench/settings.json"]) {
  const p = join(COPY, f);
  if (existsSync(p)) writeFileSync(p, readFileSync(p, "utf8").replaceAll(DEMO, COPY));
}
process.env.KINQUIRIA_LIBRARY_ROOTS = libraryRoot;

const projectSettings = JSON.parse(readFileSync(join(project, ".workbench/settings.json"), "utf8"));
const providers = JSON.parse(readFileSync(join(userData, "providers.json"), "utf8"));
if (MODEL !== "") {
  // Route the conversation model in the COPY's project settings, as the app does (routing.conversation.model).
  const slash = MODEL.indexOf("/");
  const [provider, id] = slash < 0 ? ["", ""] : [MODEL.slice(0, slash), MODEL.slice(slash + 1)];
  const listed = providers[provider]?.models?.find((m) => m.id === id);
  if (!listed) fail(`--model ${MODEL}: the copy's provider ${provider || "?"} does not list a model ${id || "?"}`);
  projectSettings.routing = { ...projectSettings.routing, conversation: { ...projectSettings.routing?.conversation, model: { provider, id, family: listed.family } } };
  writeFileSync(join(project, ".workbench/settings.json"), JSON.stringify(projectSettings, null, 2));
}
const route = projectSettings.routing?.conversation?.model;
if (!route) fail("the copy has no conversation model routed (project .workbench/settings.json routing.conversation)");
if (!providers[route.provider]?.connected) fail(`the routed provider ${route.provider} is not connected in the copy`);
log(`conversation model routed: ${route.provider}/${route.id}`);

const server = spawn("node", [
  join(repo, "packages/workbench-server/dist/http-entry.js"),
  "--project", project,
  "--registry", join(userData, "libraries.json"),
  "--static", join(repo, "packages/workbench-app/dist/renderer"),
], { cwd: project, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, KINQUIRIA_HOME: userData } });
let serverErr = "";
server.stderr.on("data", (d) => { serverErr += String(d); });
const { origin, token } = await new Promise((res, rej) => {
  server.stdout.once("data", (d) => res(JSON.parse(String(d).split("\n")[0])));
  server.once("exit", (c) => rej(new Error(`server exited ${c}: ${serverErr.slice(-500)}`)));
});
server.stdout.on("data", () => {});
log(`server at ${origin}`);
let rpcId = 0;
async function rpc(method, params = {}) {
  const response = await fetch(`${origin}/rpc`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Connection: "close" },
    body: JSON.stringify({ id: `r${++rpcId}`, method, params }),
  });
  const body = await response.json();
  if (!body.ok) throw new Error(`${method}: ${body.error.code}: ${body.error.message}`);
  return body.result;
}
let cleaned = false;
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  if (serverErr.trim() !== "") console.error(`server stderr (tail):\n${serverErr.slice(-1500)}`);
  server.kill("SIGINT");
  await new Promise((r) => setTimeout(r, 1500));
  server.kill("SIGKILL");
  if (!KEEP) {
    rmSync(COPY, { recursive: true, force: true });
    log(`deleted ${COPY}`);
  } else log(`kept ${COPY} (contains copied secrets: delete it)`);
}
process.on("SIGINT", async () => { await cleanup(); process.exit(130); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function turn(sessionId, text) {
  const started = Date.now();
  await rpc("agent.prompt", { sessionId, text });
  let sawWorking = false;
  for (;;) {
    await sleep(1000);
    const s = (await rpc("agent.sessions")).sessions.find((x) => x.id === sessionId);
    if (!s) throw new Error("the session disappeared");
    if (s.state === "working") sawWorking = true;
    if (s.state === "needs_you") {
      const { dialogs } = await rpc("agent.transcript", { sessionId });
      for (const d of dialogs) await rpc("agent.dialog.answer", { sessionId, dialogId: d.dialogId, answer: d.request.kind === "confirm" ? false : null });
    }
    if ((s.state === "idle" || s.state === "error") && (sawWorking || Date.now() - started > 8000))
      return s.state === "error" ? { error: s.message ?? "error", ms: Date.now() - started } : { ms: Date.now() - started };
    if (Date.now() - started > TURN_TIMEOUT_MS) {
      await rpc("agent.abort", { sessionId }).catch(() => {});
      return { error: "timeout", ms: Date.now() - started };
    }
  }
}
async function createSession() {
  const until = Date.now() + 180_000;
  for (;;) {
    try {
      return await rpc("agent.session.create", { kind: "research" });
    } catch (error) {
      if (!/agent_unavailable/.test(String(error)) || Date.now() > until) throw error;
      await sleep(3000);
    }
  }
}

function piEntries(sessionId) {
  const stored = join(project, ".workbench/sessions", `${sessionId}.json`);
  const piFile = existsSync(stored) ? JSON.parse(readFileSync(stored, "utf8")).piSession : undefined;
  if (!piFile || !existsSync(piFile)) return [];
  return readFileSync(piFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "message").map((e) => e.message);
}
const textOf = (m) => (typeof m.content === "string" ? m.content : (m.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join(""));
function trace(sessionId, turnIndex) {
  const messages = piEntries(sessionId);
  const starts = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  const mine = messages.slice(starts[turnIndex] ?? messages.length, starts[turnIndex + 1] ?? messages.length);
  const calls = new Map();
  for (const m of mine) {
    if (m.role === "assistant") {
      for (const b of m.content ?? []) if (b.type === "toolCall") calls.set(b.id, { name: b.name, arguments: b.arguments });
    } else if (m.role === "toolResult") {
      const c = calls.get(m.toolCallId);
      if (c) Object.assign(c, { isError: m.isError === true, result: textOf(m) });
    }
  }
  const assistants = mine.filter((m) => m.role === "assistant");
  return { calls: [...calls.values()], answer: assistants.length ? textOf(assistants.at(-1)).trim() : "" };
}
const short = (s, n = 400) => (typeof s === "string" && s.length > n ? `${s.slice(0, n)} …[${s.length - n} more]` : s);
const view = (calls) => calls.map((c) => ({ name: c.name, arguments: short(JSON.stringify(c.arguments)), isError: c.isError, result: short(c.result) }));

// A tool call is correct when it reaches one of the expected tools and does not error. After the fix the same tool can be
// reached through capability_call({ tool, arguments }); both count, and `route` says which one was used.
function judge(q, tr) {
  const reached = [];
  for (const c of tr.calls) {
    if (q.tools.includes(c.name)) reached.push({ route: "direct", name: c.name, ok: c.isError !== true });
    else if (c.name === "capability_call" && q.tools.includes(c.arguments?.tool)) reached.push({ route: "capability_call", name: c.arguments.tool, ok: c.isError !== true });
  }
  const correctCall = reached.some((r) => r.ok);
  const answerOk = q.answer.every((p) => p.test(tr.answer));
  return { correctCall, routes: [...new Set(reached.filter((r) => r.ok).map((r) => r.route))], answerOk, attempted: reached.length, afterDescribe: afterDescribe(q, tr) };
}

// What the agent did with a lazy tool after capability_describe in the same answer: "direct" (called the activated tool and got
// a result), "capability_call" (went through the proxy and got a result), "not_found" (tried and was told it does not exist / is
// not available), "failed" (tried, other error), "not_called". null when the turn never described the capability.
function afterDescribe(q, tr) {
  const first = tr.calls.findIndex((c) => c.name === "capability_describe");
  if (first < 0) return null;
  const later = tr.calls.slice(first + 1);
  const attempts = later.flatMap((c) => (q.tools.includes(c.name) ? [{ route: "direct", c }] : c.name === "capability_call" && q.tools.includes(c.arguments?.tool) ? [{ route: "capability_call", c }] : []));
  const done = attempts.find((a) => a.c.isError !== true);
  if (done) return done.route;
  if (attempts.length === 0) return "not_called";
  return attempts.some((a) => /not (found|available|exist|registered)|unknown tool|no such tool|does not exist/i.test(a.c.result ?? "")) ? "not_found" : "failed";
}

try {
  const status = await rpc("agent.status");
  if (!status.available) fail(`the agent is not available: ${status.reason ?? "no connected provider"}`);
  const records = [];
  if (PROBE) {
    for (let rep = 1; rep <= REPS; rep++) {
      const { sessionId } = await createSession();
      const turns = [];
      for (let i = 0; i < PROBE_TURNS.length; i++) {
        const run = await turn(sessionId, PROBE_TURNS[i]);
        await sleep(500);
        const tr = trace(sessionId, i);
        turns.push({ turn: i + 1, question: PROBE_TURNS[i], ms: run.ms, error: run.error, answer: short(tr.answer, 600), toolCalls: view(tr.calls) });
        log(`  probe turn ${i + 1}: ${tr.calls.map((c) => `${c.name}${c.isError ? "(error)" : ""}`).join(", ") || "no tool call"}; answer: ${short(tr.answer, 100)}`);
      }
      writeFileSync(join(TRACES, `${LABEL}-probe-r${rep}.json`), JSON.stringify({ sessionId, turns }, null, 2));
    }
  } else {
    for (const q of questions) {
      for (let rep = 1; rep <= REPS; rep++) {
        const { sessionId } = await createSession();
        const run = await turn(sessionId, q.text);
        await sleep(500);
        const tr = trace(sessionId, 0);
        const verdict = judge(q, tr);
        records.push({ id: q.id, rep, ...verdict, error: run.error });
        writeFileSync(join(TRACES, `${LABEL}-${q.id}-r${rep}.json`), JSON.stringify({ question: q.text, capability: q.capability, expectedTools: q.tools, ms: run.ms, error: run.error, ...verdict, answer: tr.answer, toolCalls: view(tr.calls) }, null, 2));
        log(`${q.id} r${rep}: ${verdict.correctCall ? "CALL OK" : "no correct call"} via ${verdict.routes.join("+") || "-"}, answer ${verdict.answerOk ? "ok" : "wrong/missing"}; calls: ${tr.calls.map((c) => c.name + (c.isError ? "(error)" : "")).join(", ") || "none"}`);
      }
    }
    console.log(`\n[${LABEL}] conversation model: ${route.provider}/${route.id}`);
    const total = records.length;
    const sum = (f) => records.filter(f).length;
    const after = {};
    for (const r of records) if (r.afterDescribe) after[r.afterDescribe] = (after[r.afterDescribe] ?? 0) + 1;
    console.log(`\n[${LABEL}] turns that described a capability: ${sum((r) => r.afterDescribe !== null)}; then: ${JSON.stringify(after)}`);
    console.log(`\n[${LABEL}] correct tool call in ${sum((r) => r.correctCall)}/${total} turns; correct answer in ${sum((r) => r.answerOk)}/${total}; via capability_call in ${sum((r) => r.routes.includes("capability_call"))}`);
    for (const q of questions) {
      const rs = records.filter((r) => r.id === q.id);
      console.log(`  ${q.id} ${q.capability}: call ${rs.filter((r) => r.correctCall).length}/${rs.length}, answer ${rs.filter((r) => r.answerOk).length}/${rs.length}`);
    }
  }
} finally {
  await cleanup();
}
