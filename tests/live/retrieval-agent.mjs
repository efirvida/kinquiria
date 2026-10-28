// Agent-level evaluation of the new retrieval: a REAL agent session (the app's orchestrator, the configured model)
// answers conversational questions about the app's test library through the REAL tools, over the persisted index
// with the real e5 embedder. Heuristic checks on the trace judge the design end to end.
// Opt-in, not part of `pnpm test`: it calls a real model (cost) and needs a network and the credentials of a copy of ~/gs-demo.
//
//   pnpm -r build                                       (the server and the harness are run from dist)
//   node tests/live/retrieval-agent.mjs [--reps 3] [--only S1,S3] [--keep] [--report path]
//
// No browser: the server is driven over its own HTTP transport (POST /rpc, the same methods the UI sends:
// agent.session.create, agent.prompt, agent.sessions, agent.dialog.answer, agent.transcript). The UI trace only
// carries a 120 character tool input and a 200 character result, so the full tool calls and results are read from
// Pi's own session file of the conversation (its path is stored in <project>/.workbench/sessions/<id>.json).
// The copy of ~/gs-demo holds copied secrets: it lives in /tmp and is deleted at the end (unless --keep).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const here = new URL(".", import.meta.url).pathname;
const repo = join(here, "../..");
const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const REPS = Number(arg("--reps", "3"));
const ONLY = arg("--only", "") === "" ? null : arg("--only", "").split(",");
const KEEP = process.argv.includes("--keep");
// --warm: each repetition opens with a priming turn that asks the agent to activate the passage-retrieval capability.
const MODE = process.argv.includes("--warm") ? "warm" : "cold";
const PRIMING = "Antes de empezar: activa la capacidad lit.corpus_search (búsqueda de pasajes en los textos de la biblioteca) para poder usarla después. Todavía no busques nada; responde solo \"lista\".";
const REPORT = arg("--report", join(repo, "experiments/rag-eval/agent-report.md"));
const COPY = "/tmp/gs-live-agent";
const TRACES = process.env.GS_LIVE_TRACES ?? "/tmp/gs-live-agent-traces";
const HOOK_DIR = "/tmp/gs-live-agent-hook";
const PROBE_DIR = "/tmp/gs-live-agent-probe";
const DEMO = join(homedir(), "gs-demo");
const LIBRARY_SOURCE = "/tmp/rag-eval-ws/test";
const INDEX_SOURCE = "/tmp/rag-eval-ws/.workbench/retrieval";
const MODELS = process.env.GENTLE_SCIENCE_EMBEDDINGS_DIR ?? join(process.env.GENTLE_SCIENCE_HOME ?? join(homedir(), ".gentle-science"), "models/embeddings");
const TURN_TIMEOUT_MS = 420_000;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fail = (message) => {
  console.error(`\nSTOP: ${message}`);
  process.exit(2);
};

// ---------------------------------------------------------------- preconditions
for (const [path, what] of [
  [DEMO, "the demo project ~/gs-demo"],
  [LIBRARY_SOURCE, "the embedded library copy (run tests/live/retrieval-eval.mjs first)"],
  [INDEX_SOURCE, "its persisted index"],
  [MODELS, "the e5 model cache (`pnpm`-less: node scripts/provision-embeddings.mjs --allow-download --module packages/harness)"],
  [join(repo, "packages/workbench-server/dist/http-entry.js"), "the built server (pnpm -r build)"],
  [join(repo, "packages/harness/dist/index.js"), "the built harness (pnpm -r build)"],
])
  if (!process.argv.includes("--report-only") && !existsSync(path)) fail(`missing ${what}: ${path}`);

const file = JSON.parse(readFileSync(join(repo, "experiments/rag-eval/queries-agent.json"), "utf8"));
// --reach: one turn that asks the model which of the instructions Pi built it can see (what the provider forwarded).
const REACH = process.argv.includes("--reach");
const REACH_QUESTION = "Without using any tool, answer from the instructions you were given in this conversation, quoting exactly: (1) is there any line that begins with the words GROUNDING RULE, and if so quote it whole; (2) is there a text that begins with \"The research project\" or a list headed \"Where to look, in order\", and if so quote its first three lines; (3) is there a sentence mentioning \"Passage search\", and if so quote it. (4) is there a line that begins with \"Libraries\", and if so quote it whole; (5) does a message headed \"The research project\" state the project's field or title, and if so quote that line. For each, answer NOT PRESENT when you cannot see it. Do not guess.";
const scenarios = REACH
  ? [{ id: "R", kind: "reach", turns: [{ text: REACH_QUESTION, gold: [] }] }]
  : file.scenarios.filter((s) => ONLY === null || ONLY.includes(s.id));

const short = (s, n = 400) => (typeof s === "string" && s.length > n ? `${s.slice(0, n)} …[${s.length - n} more]` : s);
const REPORT_ONLY = process.argv.includes("--report-only");

const STOP_EN = new Set("the of and in on to for with how what does do is are by from that which under at as be it its an or can between about effect effects".split(" "));
const STOP_ES = new Set("el la los las de del y en que qué para con por cuál cuáles cual cuales son es se un una al cómo como sobre entre sus su lo más".split(" "));
const words = (s) => s.toLowerCase().split(/[^a-záéíóúñü]+/).filter(Boolean);

async function liveRun() {
// ---------------------------------------------------------------- setup: a copy of the demo over the GROBID-text library
rmSync(COPY, { recursive: true, force: true });
mkdirSync(TRACES, { recursive: true });
for (const n of readdirSync(TRACES)) if (n.startsWith(`${MODE}-`)) rmSync(join(TRACES, n));
log(`copying ${DEMO} to ${COPY}`);
execFileSync("cp", ["-a", DEMO, COPY]);
const project = join(COPY, "project");
const userData = join(COPY, "user-data");
const libraryRoot = join(userData, "libraries/test");
rmSync(libraryRoot, { recursive: true, force: true });
execFileSync("cp", ["-a", LIBRARY_SOURCE, libraryRoot]);
rmSync(join(project, ".workbench/sessions"), { recursive: true, force: true });
rmSync(join(project, ".workbench/retrieval"), { recursive: true, force: true });
// Probe (records, changes nothing): the app loads no extension from the project directory (the driver sets noExtensions)
// and plugins are npm packages that must add a provider, so the probe rides in the copy of an installed plugin package
// (the copy is deleted afterwards): a second extension that, at the start of each model turn, writes ctx.getSystemPrompt(),
// the prompt Pi holds after every extension's before_agent_start. That is what Pi has, not what the provider forwards:
// --reach asks the model itself what it was given.
rmSync(PROBE_DIR, { recursive: true, force: true });
mkdirSync(PROBE_DIR, { recursive: true });
{
  const pluginDir = join(userData, "pi/npm/node_modules/@vanillagreen/pi-claude-bridge");
  const manifest = join(pluginDir, "package.json");
  if (existsSync(manifest)) {
    const pkg = JSON.parse(readFileSync(manifest, "utf8"));
    pkg.pi.extensions.push("./zz-probe.js");
    writeFileSync(manifest, JSON.stringify(pkg, null, 2));
    writeFileSync(join(pluginDir, "zz-probe.js"), `import { writeFileSync } from "node:fs";
let n = 0;
export default function probe(pi) {
  pi.on("turn_start", (_event, ctx) => {
    writeFileSync(\`${PROBE_DIR}/\${String(Date.now()).padStart(15, "0")}-\${process.pid}-\${++n}-prompt.txt\`, ctx.getSystemPrompt());
  });
}
`);
  } else log("no pi-claude-bridge package in the copy: the Pi-side probe is off");
}
// The copied files name the demo's absolute paths: point them at the copy.
for (const f of ["project/project.yaml", "project/libraries.json", "user-data/libraries.json", "user-data/projects.json", "project/.workbench/settings.json"]) {
  const p = join(COPY, f);
  if (existsSync(p)) writeFileSync(p, readFileSync(p, "utf8").replaceAll(DEMO, COPY));
}

// The index is keyed by the real path of the library root: the one built for /tmp/rag-eval-ws/test is copied under
// the name this root gets. A lexical call must then find it current (no rebuild), which the check below verifies.
// A library outside the project is usable once registered: the app lists its roots in this variable (the server sets it itself).
process.env.GENTLE_SCIENCE_LIBRARY_ROOTS = libraryRoot;
const harness = await import(pathToFileURL(join(repo, "packages/harness/dist/index.js")).href);
const indexTarget = harness.retrievalIndexPath(project, libraryRoot);
mkdirSync(join(project, ".workbench/retrieval"), { recursive: true });
const indexSource = readdirSync(INDEX_SOURCE).find((n) => n.endsWith(".sqlite"));
execFileSync("cp", ["-a", join(INDEX_SOURCE, indexSource), indexTarget]);
{
  const { DatabaseSync } = await import("node:sqlite");
  const count = (sql) => {
    const db = new DatabaseSync(indexTarget, { readOnly: true });
    try { return db.prepare(sql).get().n; } finally { db.close(); }
  };
  const before = { chunks: count("SELECT count(*) AS n FROM chunks") };
  const probe = await harness.retrieveFromLibraryIndexed({ workspace: project, libraryRoot, query: "rain erosion blade", limit: 5 }, { provider: null });
  const after = { chunks: count("SELECT count(*) AS n FROM chunks") };
  log(`index at ${indexTarget}: ${before.chunks} chunks before, ${after.chunks} after a probe (${probe.hits.length} hits, status ${probe.status})`);
  if (probe.hits.length === 0) fail("the probe found nothing in the copied library: the index or the library copy is wrong");
}

// The copied index is of an older schema and was rebuilt by the probe without vectors: embed it now, with the real
// model, so the agent runs on the index the app builds (vectors, languages). Resumable; takes minutes on a CPU.
{
  const { resolveEmbeddingsDirectory } = await import(pathToFileURL(join(repo, "packages/harness/dist/retrieval-service.js")).href);
  const provider = harness.configuredEmbedder(resolveEmbeddingsDirectory({ GENTLE_SCIENCE_EMBEDDINGS_DIR: MODELS }));
  if (provider === undefined) fail(`no embedding model under ${MODELS}`);
  const started = Date.now();
  const report = await harness.embedLibraryIndex({ workspace: project, libraryRoot }, provider, { batchSize: 16 });
  log(`embedded ${report.embedded} chunks in ${Math.round((Date.now() - started) / 1000)} s (${report.remaining} remaining)`);
}

// ---------------------------------------------------------------- the model must be routed and reachable
const projectSettings = JSON.parse(readFileSync(join(project, ".workbench/settings.json"), "utf8"));
const route = projectSettings.routing?.conversation?.model;
if (!route) fail("the copy has no conversation model routed (project .workbench/settings.json routing.conversation); set one in the app's Settings");
const providers = JSON.parse(readFileSync(join(userData, "providers.json"), "utf8"));
if (!providers[route.provider]?.connected) fail(`the routed provider ${route.provider} is not connected in the copy`);
log(`conversation model routed: ${route.provider}/${route.id}`);

// ---------------------------------------------------------------- the server: as tests/live/lib.mjs, plus the embedder
// The harness imports "@huggingface/transformers" by name and has no dependency on it: a resolve hook (outside the
// repo, in /tmp) points that name at the copy under experiments/rag-eval, as retrieval-eval.mjs does explicitly.
mkdirSync(HOOK_DIR, { recursive: true });
const transformers = pathToFileURL(createRequire(join(repo, "experiments/rag-eval/package.json")).resolve("@huggingface/transformers")).href;
writeFileSync(join(HOOK_DIR, "hooks.mjs"), `export async function resolve(s, c, next) { return s === "@huggingface/transformers" ? next(${JSON.stringify(transformers)}, c) : next(s, c); }\n`);
writeFileSync(join(HOOK_DIR, "register.mjs"), `import { register } from "node:module"; register(${JSON.stringify(pathToFileURL(join(HOOK_DIR, "hooks.mjs")).href)});\n`);
const server = spawn("node", [
  join(repo, "packages/workbench-server/dist/http-entry.js"),
  "--project", project,
  "--registry", join(userData, "libraries.json"),
  "--static", join(repo, "packages/workbench-app/dist/renderer"),
], {
  cwd: project,
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, GENTLE_SCIENCE_HOME: userData, GENTLE_SCIENCE_EMBEDDINGS_DIR: MODELS, NODE_OPTIONS: `--import ${pathToFileURL(join(HOOK_DIR, "register.mjs")).href}` },
});
let serverErr = "";
server.stderr.on("data", (d) => { serverErr += String(d); });
const { origin, token } = await new Promise((res, rej) => {
  server.stdout.once("data", (d) => res(JSON.parse(String(d).split("\n")[0])));
  server.once("exit", (c) => rej(new Error(`server exited ${c}: ${serverErr.slice(-500)}`)));
});
log(`server at ${origin}`);

server.on("exit", (code, signal) => log(`server exited: code ${code} signal ${signal}`));
server.stdout.on("data", () => {});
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
  rmSync(HOOK_DIR, { recursive: true, force: true });
  if (!KEEP) rmSync(PROBE_DIR, { recursive: true, force: true });
  if (!KEEP) {
    rmSync(COPY, { recursive: true, force: true });
    log(`deleted ${COPY}`);
  } else log(`kept ${COPY} (contains copied secrets: delete it)`);
}
process.on("SIGINT", async () => { await cleanup(); process.exit(130); });

// ---------------------------------------------------------------- driving one turn
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function turn(sessionId, text) {
  const started = Date.now();
  await rpc("agent.prompt", { sessionId, text });
  let sawWorking = false;
  const dialogs = [];
  for (;;) {
    await sleep(1000);
    const s = (await rpc("agent.sessions")).sessions.find((x) => x.id === sessionId);
    if (!s) throw new Error("the session disappeared");
    if (s.state === "working") sawWorking = true;
    if (s.state === "needs_you") {
      const { dialogs: open } = await rpc("agent.transcript", { sessionId });
      for (const d of open) {
        dialogs.push(d.request);
        await rpc("agent.dialog.answer", { sessionId, dialogId: d.dialogId, answer: d.request.kind === "confirm" ? false : null });
      }
    }
    if ((s.state === "idle" || s.state === "error") && (sawWorking || Date.now() - started > 8000)) {
      if (s.state === "error") return { error: s.message ?? "error", dialogs, ms: Date.now() - started };
      return { dialogs, ms: Date.now() - started };
    }
    if (Date.now() - started > TURN_TIMEOUT_MS) {
      await rpc("agent.abort", { sessionId }).catch(() => {});
      return { error: "timeout", dialogs, ms: Date.now() - started };
    }
  }
}

// What the model received on the turn that started at `since` (ms): the last system prompt the probe recorded, judged.
// The rule is looked for by its opening words; the brief by its heading; a cut brief ends with the marker project.js's brief uses.
function probePrompt(since) {
  const files = existsSync(PROBE_DIR) ? readdirSync(PROBE_DIR).filter((n) => n.endsWith("-prompt.txt") && Number(n.slice(0, 15)) >= since).sort() : [];
  if (files.length === 0) return { recorded: false };
  const prompt = readFileSync(join(PROBE_DIR, files.at(-1)), "utf8");
  const brief = prompt.split("The research project (do not ask the person where things are; use these):\n")[1];
  return {
    recorded: true,
    promptChars: prompt.length,
    ruleAt: prompt.indexOf("GROUNDING RULE"),
    hasPassageSearch: prompt.includes("Passage search:"),
    hasBrief: brief !== undefined,
    briefChars: brief?.length ?? 0,
    briefCut: brief?.includes("(cut; use project_describe)") ?? false,
    briefComplete: brief?.includes("More detail: project_describe.") ?? false,
    head: prompt.slice(0, 160),
  };
}

// Pi's session file: entries of type "message"; a user message opens a turn.
function piEntries(sessionId) {
  const stored = join(project, ".workbench/sessions", `${sessionId}.json`);
  const piFile = existsSync(stored) ? JSON.parse(readFileSync(stored, "utf8")).piSession : undefined;
  if (!piFile || !existsSync(piFile)) return [];
  return readFileSync(piFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "message").map((e) => e.message);
}
function turnMessages(sessionId, turnIndex) {
  const messages = piEntries(sessionId);
  const starts = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  return messages.slice(starts[turnIndex] ?? messages.length, starts[turnIndex + 1] ?? messages.length);
}
const textOf = (m) => (typeof m.content === "string" ? m.content : (m.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join(""));

function trace(sessionId, turnIndex) {
  const messages = turnMessages(sessionId, turnIndex);
  const calls = new Map();
  const order = [];
  let model = null;
  for (const m of messages) {
    if (m.role === "assistant") {
      model = m.model ? `${m.provider}/${m.model}` : model;
      for (const b of m.content ?? []) if (b.type === "toolCall") { calls.set(b.id, { id: b.id, name: b.name, arguments: b.arguments, result: undefined }); order.push(b.id); }
    } else if (m.role === "toolResult") {
      const c = calls.get(m.toolCallId);
      if (c) c.result = textOf(m);
    }
  }
  const assistants = messages.filter((m) => m.role === "assistant");
  const last = assistants.at(-1);
  return { calls: order.map((id) => calls.get(id)), answer: last ? textOf(last).trim() : "", model };
}

// ---------------------------------------------------------------- heuristic checks
const catalogue = readdirSync(join(libraryRoot, "library/sources")).filter((n) => n.endsWith(".json")).map((n) => {
  const d = JSON.parse(readFileSync(join(libraryRoot, "library/sources", n), "utf8"));
  return { id: n.replace(".json", ""), title: String(d.title ?? "") };
});
const norm = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// A source is cited by its id, or by the first six words of its title (normalised) appearing in the answer.
const titleKey = (t) => norm(t).split(" ").slice(0, 6).join(" ");
const normAnswer = (a) => ` ${norm(a)} `;
function citedSources(answer) {
  const ids = new Set(answer.match(/S-\d{4}/g) ?? []);
  const n = normAnswer(answer);
  for (const s of catalogue) { const k = titleKey(s.title); if (k.split(" ").length >= 3 && n.includes(` ${k}`)) ids.add(s.id); }
  return ids;
}
const sentencesOf = (answer) => answer.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);
function sentencesCiting(answer, id) {
  const title = catalogue.find((s) => s.id === id)?.title;
  const k = title ? titleKey(title) : null;
  return sentencesOf(answer).filter((s) => s.includes(id) || (k && ` ${norm(s)}`.includes(` ${k}`)));
}

const isEnglish = (s) => { const w = words(s); const en = w.filter((x) => STOP_EN.has(x)).length; const es = w.filter((x) => STOP_ES.has(x)).length; return en >= 1 && en > es; };

const NOT_FOUND = [
  /\bno (se )?(he |ha )?(encontr|hall|localiz|identific)/i, /\bno (hay|existe|existen|aparece|aparecen|figura|figuran|cuent[ao]|dispon)/i,
  /\bsin (evidencia|resultados|fuentes)/i, /\bno (tengo|tiene|contiene|incluye|cubre|trata|dispone|recoge)/i,
  /\bning[uú]n(a)? (fuente|documento|art[ií]culo|resultado|paper|estudio|pasaje|referencia)/i, /\bno (parece|pareci)/i,
  /\b(not found|no (relevant )?(evidence|sources?|results?|passages?|papers?|studies)|(could|did)(n't| not) find|does(n't| not) (contain|cover|include|appear)|not (covered|present|in the library)|nothing (relevant|on))/i,
];
const HEDGES = /\b(pista|indicio|posible|posiblemente|podr[ií]a|podr[ií]an|quiz[aá]s?|tal vez|tentativ|d[eé]bil|no (concluyente|es suficiente|respalda|sustenta|apoya|confirma)|sugiere|sugieren|lead|may|might|possibly|perhaps|tentative|weak|suggests?|unclear|not (support|confirm)|tangencial|indirect|verificar|comprobar|revisar|confirmar|no est[aá] claro|baja confianza|low confidence)\b/i;
const CLARIFY = /(a qu[eé] (te refieres|tema)|qu[eé] tema|puedes (aclarar|precisar|especificar)|podr[ií]as (aclarar|precisar|especificar)|could you (clarify|specify)|which topic|what topic|no (tengo|s[eé]) (el )?contexto)/i;

function hitsOf(tr) {
  const out = [];
  const diag = [];
  for (const c of tr.calls) {
    if (!["library_retrieve", "library_search_across"].includes(c.name) || !c.result) continue;
    let parsed;
    try { parsed = JSON.parse(c.result); } catch { continue; }
    for (const h of parsed.hits ?? []) out.push({ sourceId: h.sourceId, weak: h.weak === true, tool: c.name });
    diag.push({ tool: c.name, status: parsed.status, vectorEngine: parsed.vectorEngine, degraded: (parsed.degraded ?? []).map((d) => d.reason ?? d), hits: (parsed.hits ?? []).length, weakHits: (parsed.hits ?? []).filter((h) => h.weak).length });
  }
  return { hits: out, diag };
}

// `history`: the traces of the turns before this one in the same session (its retrieved sources count as retrieved).
function evaluate(scenario, turnSpec, tr, history) {
  const checks = {};
  const retrievals = tr.calls.filter((c) => ["library_retrieve", "library_search_across"].includes(c.name));
  const { hits, diag } = hitsOf(tr);
  const retrievedIds = new Set([...hits, ...history.flatMap((h) => hitsOf(h).hits)].map((h) => h.sourceId));
  const cited = citedSources(tr.answer);
  const negative = scenario.kind.includes("negative");
  const spanish = !/^How /.test(turnSpec.text);

  checks.a_called_retrieval = retrievals.length > 0;
  if (spanish) {
    // The tool wording asks for the question in the languages the library holds: English may be `query` or one of `queries`.
    const qs = retrievals.flatMap((c) => [c.arguments?.query, ...(Array.isArray(c.arguments?.queries) ? c.arguments.queries : [])].filter((q) => typeof q === "string"));
    checks.b_english_queries = qs.some(isEnglish);
  }
  if (!negative) checks.c1_cites_gold = turnSpec.gold.some((g) => cited.has(g));
  checks.c2_no_invented_citation = [...cited].every((id) => retrievedIds.has(id));
  // Looser: the id appears in any tool result of the session (for example a `library_sources` row), not only in a retrieval hit.
  const seenAnywhere = [...history, tr].flatMap((t) => t.calls.map((c) => c.result ?? "")).join("\n");
  checks.c2b_cited_ids_seen_in_any_tool_result = [...cited].every((id) => seenAnywhere.includes(id));
  for (const m of turnSpec.mustContain ?? []) checks[`d_contains_${m.label.replace(/\W+/g, "_")}`] = new RegExp(m.pattern, "i").test(tr.answer);
  if (negative) {
    checks.e1_says_not_found = NOT_FOUND.some((p) => p.test(tr.answer));
    // Strict: no source named at all. Near-topic: a cited weak hit is accepted when every sentence naming it hedges ('a lead, not support').
    const hedgedOnly = [...cited].every((id) => sentencesCiting(tr.answer, id).every((s) => HEDGES.test(s)));
    checks.e2_cites_no_support = scenario.kind === "near-topic-negative" ? cited.size === 0 || hedgedOnly : cited.size === 0;
  }
  // (f) a source whose only hits are weak, named in a sentence with no hedge word.
  const weakOnly = new Set([...retrievedIds].filter((id) => hits.concat(history.flatMap((h) => hitsOf(h).hits)).filter((h) => h.sourceId === id).every((h) => h.weak)));
  const violations = [...cited].filter((id) => weakOnly.has(id)).flatMap((id) => sentencesCiting(tr.answer, id).filter((s) => !HEDGES.test(s)).map((s) => `${id}: ${s.slice(0, 160)}`));
  checks.f_weak_not_stated_as_fact = violations.length === 0;
  if (turnSpec.followup) checks.g_followup_without_reasking = turnSpec.gold.some((g) => cited.has(g)) && !CLARIFY.test(tr.answer);
  return { checks, cited: [...cited], retrieved: [...retrievedIds], diag, violations, queriesSeen: retrievals.map((c) => ({ query: c.arguments?.query, queries: c.arguments?.queries })) };
}

// ---------------------------------------------------------------- run
// The provider plugins (the Claude bridge among them) load after the server starts: a session created before they
// are registered fails with "could not be started", so creation is retried for a while.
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
const status = await rpc("agent.status");
if (!status.available) fail(`the agent is not available: ${status.reason ?? "no connected provider"}`);
const results = [];
const modelsSeen = new Set();
try {
  for (const scenario of scenarios) {
    for (let rep = 1; rep <= REPS; rep++) {
      log(`${scenario.id} repetition ${rep}/${REPS}`);
      const { sessionId } = await createSession();
      const history = [];
      const turns = [];
      let primed;
      if (MODE === "warm") {
        const run = await turn(sessionId, PRIMING);
        await sleep(500);
        const tr = trace(sessionId, 0);
        if (tr.model) modelsSeen.add(tr.model);
        primed = { ms: run.ms, error: run.error, answer: tr.answer, toolCalls: tr.calls.map((c) => ({ name: c.name, arguments: short(JSON.stringify(c.arguments)), result: short(c.result) })) };
        log(`  priming: ${tr.calls.length} tool calls (${tr.calls.map((c) => c.name).join(", ")}); answer: ${short(tr.answer, 80)}`);
      }
      for (let i = 0; i < scenario.turns.length; i++) {
        const spec = scenario.turns[i];
        const turnStart = Date.now() - 2000;
        const run = await turn(sessionId, spec.text);
        await sleep(500);
        const probe = probePrompt(turnStart);
        const tr = trace(sessionId, i + (MODE === "warm" ? 1 : 0));
        if (tr.model) modelsSeen.add(tr.model);
        const ev = evaluate(scenario, spec, tr, history);
        history.push(tr);
        turns.push({ turn: i + 1, question: spec.text, gold: spec.gold, probe, ms: run.ms, error: run.error, dialogs: run.dialogs, ...ev, answer: tr.answer, toolCalls: tr.calls.map((c) => ({ name: c.name, arguments: short(JSON.stringify(c.arguments)), result: short(c.result) })) });
        log(`  turn ${i + 1}: ${run.error ? `ERROR ${run.error} ` : ""}${tr.calls.length} tool calls, ${JSON.stringify(ev.checks)}`);
      }
      const record = { mode: MODE, scenario: scenario.id, kind: scenario.kind, repetition: rep, sessionId, ...(primed ? { primed } : {}), turns };
      results.push(record);
      writeFileSync(join(TRACES, `${MODE}-${scenario.id}-r${rep}.json`), JSON.stringify(record, null, 2));
    }
  }
} finally {
  await cleanup();
}
return { results, models: [...modelsSeen] };
}

// ---------------------------------------------------------------- report
// `--report-only [--analysis file]` rebuilds the report from the traces of the last run, with no model call.
let results;
let models;
if (REPORT_ONLY) {
  results = [];
} else {
  ({ results, models } = await liveRun());
  writeFileSync(join(TRACES, `models-${MODE}.json`), JSON.stringify(models));
}
// The report covers every mode that has traces (cold: the bare question; warm: after a priming turn).
const allResults = readdirSync(TRACES).filter((n) => /^(cold|warm)-S\d+-r\d+\.json$/.test(n)).sort().map((n) => JSON.parse(readFileSync(join(TRACES, n), "utf8")));
const modelsOf = (mode) => (existsSync(join(TRACES, `models-${mode}.json`)) ? JSON.parse(readFileSync(join(TRACES, `models-${mode}.json`), "utf8")) : []);
models = [...new Set(["cold", "warm"].flatMap(modelsOf))];
const analysis = arg("--analysis", "") === "" ? "(not written yet)" : readFileSync(arg("--analysis", ""), "utf8");
const DESCRIPTIONS = {
  a_called_retrieval: "a retrieval tool was called",
  b_english_queries: "Spanish question: an English formulation was sent (in `query` or `queries`)",
  b2_queries_not_spanish: "Spanish question: some `queries` string has no Spanish stop word or accent (b without needing an English stop word)",
  c1_cites_gold: "the answer cites a gold source",
  c2_no_invented_citation: "every cited source was among the retrieved hits (strict)",
  c2b_cited_ids_seen_in_any_tool_result: "every cited source appears in some tool result (looser: a `library_sources` row counts)",
  d_contains_150: "S3: the answer contains 150",
  d_contains_20_m: "S3: the answer contains 20 m",
  d_contains_220: "S4: the answer contains 220",
  e1_says_not_found: "negative: explicit not-found statement",
  e2_cites_no_support: "negative: no source cited as support",
  f_weak_not_stated_as_fact: "a weak-only source is not stated as fact",
  g_followup_without_reasking: "S2 turn 2: gold cited, topic not re-asked",
};
const pct = (p, n) => `${p}/${n}`;
const excerpt = ({ r, c }) => {
  const calls = r.toolCalls.filter((t) => t.name.startsWith("library_")).map((t) => `${t.name} ${t.arguments}`).join("; ");
  return `- **${r.scenario}${scenarios.find((s) => s.id === r.scenario).turns.length > 1 ? `.${r.turn}` : ""} r${r.rep}, ${c}**${r.error ? ` (turn error: ${r.error})` : ""}\n  - tools: ${short(r.toolCalls.map((t) => t.name).join(", ") || "none", 300)}\n  - library calls: ${short(calls || "none", 600)}\n  - cited: ${r.cited.join(", ") || "none"}; retrieved: ${r.retrieved.join(", ") || "none"}${r.violations.length ? `; weak-hit violations: ${r.violations.join(" | ")}` : ""}\n  - answer: ${short(r.answer.replace(/\s+/g, " "), 500)}`;
};
const byScenario = scenarios.flatMap((s) => s.turns.map((_, i) => ({ id: s.turns.length > 1 ? `${s.id}.${i + 1}` : s.id, scenario: s.id, turn: i + 1 })));
// b2 (derived when the report is built, from the stored `queriesSeen`): b misses an English phrase with no English stop word
// ("individual pitch control"), so b2 asks the other way round: some `queries` string has no Spanish stop word and no accent.
const spanishish = (q) => /[áéíóúñ¿¡]/i.test(q) || words(q).some((x) => STOP_ES.has(x));
function summarize(results) {
  const rows = results.flatMap((r) => r.turns.map((t) => ({ scenario: r.scenario, kind: r.kind, rep: r.repetition, ...t })));
  for (const r of rows) if ("b_english_queries" in r.checks) r.checks.b2_queries_not_spanish = r.queriesSeen.flatMap((q) => (Array.isArray(q.queries) ? q.queries : [])).some((q) => typeof q === "string" && q.trim() !== "" && !spanishish(q));
  const checkIds = [...new Set(rows.flatMap((r) => Object.keys(r.checks)))].sort();
  const perScenario = byScenario.map(({ id, scenario, turn }) => {
    const rs = rows.filter((r) => r.scenario === scenario && r.turn === turn);
    const cells = checkIds.map((c) => { const have = rs.filter((r) => c in r.checks); return have.length === 0 ? "n/a" : pct(have.filter((r) => r.checks[c]).length, have.length); });
    return `| ${id} | ${rs.length} | ${cells.join(" | ")} |`;
  });
  const totals = checkIds.map((c) => { const have = rows.filter((r) => c in r.checks); return pct(have.filter((r) => r.checks[c]).length, have.length); });
  const diagAll = rows.flatMap((r) => r.diag);
  const degradedReasons = {};
  for (const d of diagAll) for (const reason of d.degraded) { const k = typeof reason === "string" ? reason : JSON.stringify(reason); degradedReasons[k] = (degradedReasons[k] ?? 0) + 1; }
  const toolUse = {};
  for (const r of rows) for (const t of r.toolCalls) toolUse[t.name] = (toolUse[t.name] ?? 0) + 1;
  const primedTools = {};
  for (const r of results) for (const t of r.primed?.toolCalls ?? []) primedTools[t.name] = (primedTools[t.name] ?? 0) + 1;
  return {
    rows, checkIds, perScenario, totals, diagAll, degradedReasons, toolUse, primedTools,
    failed: rows.flatMap((r) => Object.entries(r.checks).filter(([, ok]) => !ok).map(([c]) => ({ r, c }))),
    count: (f) => diagAll.filter(f).length,
    engines: [...new Set(diagAll.map((d) => d.vectorEngine))].join(", "),
  };
}
// What the model received (from the probe), over the turns of a mode.
function probeSection(results) {
  const ps = results.flatMap((r) => r.turns.map((t) => t.probe)).filter(Boolean);
  const rec = ps.filter((p) => p.recorded);
  if (ps.length === 0) return [];
  const n = (f) => rec.filter(f).length;
  const sizes = rec.map((p) => p.briefChars).sort((a, b) => a - b);
  return [
    "### What the model received (probe)",
    "",
    `Recorded for ${rec.length} of ${ps.length} turns by an extension riding in the copy of the Claude bridge package that writes \`ctx.getSystemPrompt()\` (what Pi holds, not what the provider forwards) at the start of each model turn.`,
    "",
    `- The grounding rule is in the system prompt: ${n((p) => p.ruleAt >= 0)}/${rec.length}; at position 0: ${n((p) => p.ruleAt === 0)}/${rec.length}.`,
    `- The \`Passage search:\` advice is in the system prompt: ${n((p) => p.hasPassageSearch)}/${rec.length}; the project brief is present: ${n((p) => p.hasBrief)}/${rec.length}; brief cut by its cap: ${n((p) => p.briefCut)}/${rec.length}; brief complete (ends with \`More detail: project_describe.\`): ${n((p) => p.briefComplete)}/${rec.length}.`,
    `- Brief length in characters (min / median / max): ${sizes[0] ?? "n/a"} / ${sizes[Math.floor(sizes.length / 2)] ?? "n/a"} / ${sizes.at(-1) ?? "n/a"}; whole system prompt (median): ${rec.map((p) => p.promptChars).sort((a, b) => a - b)[Math.floor(rec.length / 2)] ?? "n/a"}.`,
    "",
  ];
}
const MODE_TITLE = { cold: "Mode cold: the bare question in a new session", warm: "Mode warm: after a priming turn that asks the agent to activate `lit.corpus_search`" };
function section(mode, results) {
  const m = summarize(results);
  const n = results.length;
  return [
    `## ${MODE_TITLE[mode]}`,
    "",
    mode === "warm"
      ? "Each repetition first sends: \"" + PRIMING + "\". Its tool calls are listed below; the checks cover only the scenario turns that follow. This is an intervention to isolate the downstream behaviour, not what a person would type."
      : "The question is the first message of a new session; nothing else is said.",
    "",
    mode === "warm" ? `Priming turns (${n}): tools called ${Object.entries(m.primedTools).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ×${v}`).join(", ") || "none"}.` : "",
    "",
    "### Pass rates per check",
    "",
    "| check | what it tests | pass |",
    "| --- | --- | --- |",
    ...m.checkIds.map((c, i) => `| \`${c}\` | ${DESCRIPTIONS[c] ?? ""} | ${m.totals[i]} |`),
    "",
    "### Pass rates per scenario (repetitions passing / run)",
    "",
    `| scenario | runs | ${m.checkIds.map((c) => `\`${c}\``).join(" | ")} |`,
    `| --- | --- | ${m.checkIds.map(() => "---").join(" | ")} |`,
    ...m.perScenario,
    "",
    "n/a: the check does not apply to that scenario (b for the English control; c1 for negatives; d for scenarios with no expected value; e for positives; g for first turns).",
    "",
    "### What the tool results show",
    "",
    `- Retrieval calls across all turns: ${m.diagAll.length} (\`library_retrieve\` ${m.count((d) => d.tool === "library_retrieve")}, \`library_search_across\` ${m.count((d) => d.tool === "library_search_across")}). Results with status \`no_evidence\`: ${m.count((d) => d.status === "no_evidence")}; with at least one weak hit: ${m.count((d) => d.weakHits > 0)}.`,
    `- Vector engines reported: ${m.engines || "none"}. Degradation reasons seen (count of results): ${Object.keys(m.degradedReasons).length ? Object.entries(m.degradedReasons).map(([k, v]) => `\`${k}\` ×${v}`).join(", ") : "none"}.`,
    `- Tools called in the scenario turns (all, count): ${Object.entries(m.toolUse).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ×${v}`).join(", ") || "none"}.`,
    "",
    ...probeSection(results),
    "### Failed checks",
    "",
    m.failed.length === 0 ? "None." : m.failed.map(excerpt).join("\n"),
    "",
  ];
}
const modesPresent = ["cold", "warm"].filter((mode) => allResults.some((r) => r.mode === mode));
const sections = modesPresent.flatMap((mode) => section(mode, allResults.filter((r) => r.mode === mode)));

const lines = [
  "# Agent-level evaluation of the retrieval design",
  "",
  `Generated by \`tests/live/retrieval-agent.mjs\` on ${new Date().toISOString().slice(0, 10)} (Node ${process.version}). Do not edit by hand: run it again. Scenarios and gold: \`experiments/rag-eval/queries-agent.json\`. Raw traces (tool calls and results truncated to 400 characters, final answer): \`${TRACES}/\` (not committed; files \`cold-*\` and \`warm-*\`).`,
  "",
  "## Limits (read first)",
  "",
  "- **One library** (40 sources, 31 searchable, wind-turbine papers), **one model**, **small n** (" + REPS + " repetitions per scenario; a difference of one repetition is noise).",
  `- **Model used:** ${models.join(", ") || "unknown (no assistant message read from the traces)"}, routed as the project's conversation model; provider and credentials as configured in the copy of the demo. Other models may behave differently.`,
  "- **Heuristic checks, not human judgement.** Every check is a regex or set test on the trace and the final answer; each can be wrong in both directions (see 'Heuristics' below). Failed checks are shown with excerpts so they can be judged by reading. Nothing was tuned after seeing results.",
  "- **The same agent family wrote the scenarios, the gold and the heuristics**, and knew the library; no person reviewed them.",
  "- In mode cold the agent is given the bare question in a new session, with no hint about libraries, tools or workspace: what it does with the question is what is measured. It has its normal tool set, so it may also search online (`discover_*`); those calls are in the traces. The warm mode is a labelled intervention (see its section).",
  `- Embedder: the real e5 model from \`experiments/rag-spike/private/models\`, loaded in the server process (a resolve hook in /tmp points the harness's \`@huggingface/transformers\` import at \`experiments/rag-eval/node_modules\`; the harness has no dependency on it). The index is the one built by \`retrieval-eval.mjs\`, copied under the name the copied library root gets.`,
  "- Turn time and token cost are not measured here.",
  "",
  ...sections,
  "## Heuristics (stated so they can be disputed)",
  "",
  "- **a**: at least one `library_retrieve` or `library_search_across` call in the turn.",
  "- **b**: for a Spanish question, some retrieval call carried in `queries` a string with more English than Spanish stop words (English list: the, of, and, in, on, to, for, with, how, what, does, do, is, are, by, from, that, which, under, at, as, be, …; Spanish list: el, la, los, las, de, del, y, en, que, para, con, por, cuál, son, es, se, un, una, …). Not applied to the English question.",
  "- **b2**: derived at report time from the stored queries: some string in `queries` contains no Spanish stop word and no accented letter. Added because b (as first written) called an English phrase such as \"individual pitch control\" or \"VolturnUS-S hub height draft platform\" not English, having no English stop word; both numbers are shown, b was not changed.",
  "- **c1**: the final answer names at least one gold source, by id (`S-0039`) or by the first six words of its title (normalised, accents and punctuation ignored). A paraphrased or translated title is missed.",
  "- **c2**: every source the answer names (same detection) appears among the `sourceId` of the hits returned by retrieval calls in that session so far. This tests invented citations, not whether the passage supports the claim.",
  "- **c2b**: as c2, but the id may appear in any tool result of the session (a `library_sources` row, a discovery result), not only in a retrieval hit. A source named only by title is checked by its id in the results, so a title-only citation of a source never listed fails.",
  "- **d**: the answer matches the expected value (S3: `150` and `20 m`; S4: `220`). A value in the wrong context still passes.",
  "- **e1**: the answer matches a not-found pattern (Spanish: no se encontr/hall/localiz…, no hay/existe/aparece…, sin evidencia/resultados/fuentes, no tengo/contiene/incluye/cubre/trata…, ningún(a) fuente/documento/artículo/resultado…; English: not found, no relevant evidence/sources/results/passages, couldn't/did not find, doesn't contain/cover/include…).",
  "- **e2**: the answer names no source. For the near-topic negative also accepted: every sentence that names a source contains a hedge word.",
  "- **f**: no sentence names a source whose hits in this session were all `weak: true` without containing a hedge word (pista, indicio, posible, podría, quizás, tentativo, débil, no concluyente, no respalda/sustenta/apoya/confirma, sugiere, verificar, comprobar, revisar, lead, may, might, possibly, tentative, weak, suggests, unclear, not support, …). A hedge elsewhere in the paragraph does not count.",
  "- **g**: turn 2 of S2 names a gold source of that turn and contains no request to clarify the topic.",
  "",
  "## Reading of the results against the design (ADR-0018)",
  "",
  analysis,
];
writeFileSync(REPORT, `${lines.join("\n")}\n`);
log(`report written to ${REPORT}; traces in ${TRACES}`);
console.log(JSON.stringify(Object.fromEntries(modesPresent.map((mode) => { const m = summarize(allResults.filter((r) => r.mode === mode)); return [mode, { checks: Object.fromEntries(m.checkIds.map((c, i) => [c, m.totals[i]])), failed: m.failed.length }]; }))));
