// Live run of one whole agent session in the real Electron app, over a copy made by tests/live/live-copy.mjs
// (see tests/live/README.md). Everything the person does is done in the Agent view; the model is Claude Haiku 5.5
// through the provider already connected on this machine (the copy's conversation route is set to it, only in the copy).
//
//   node tests/live/electron-agent-session.mjs [dir]        dir defaults to /tmp/gs-live-agent-session
//
// Steps recorded (each prints one JSON line; the script exits 1 when a step 1-4 is missing):
//   1 a prompt typed in the Agent view is sent and answered
//   2 tool rows appear in the conversation while the agent works
//   3 a dialog the agent raises is answered by the person in the UI
//   4 one proposal (an edit of a notebook cell) is accepted and one is refused, each with its real effect on the file
// Observed, not blocking: T3.3 (the remembered choice spares the next edit) and T3.4 ("Not from the selected sources").
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "../ui/node_modules/@playwright/test/index.mjs";

const dir = process.argv[2] ?? "/tmp/gs-live-agent-session";
const appDir = fileURLToPath(new URL("../../packages/workbench-app", import.meta.url));
const executablePath = createRequire(`${appDir}/package.json`)("electron");
const t0 = Date.now();
const record = [];
const note = (what, data = {}) => {
  const entry = { t: Math.round((Date.now() - t0) / 1000), what, ...data };
  record.push(entry);
  console.log(JSON.stringify(entry));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODEL = { provider: "pi-claude", id: "claude-haiku-5-5" };
let turns = 0; // prompts sent; each is one or more model calls
mkdirSync(`${dir}/shots`, { recursive: true });

// Never against the person's own library or project: everything must live inside the copy.
const registry = JSON.parse(readFileSync(`${dir}/user-data/libraries.json`, "utf8"));
const outside = registry.libraries.filter((l) => !l.root.startsWith(`${dir}/`));
if (outside.length > 0) {
  console.error(`refusing to run: libraries outside ${dir}: ${outside.map((l) => l.root).join(", ")}`);
  process.exit(2);
}
// Route the copy's conversation model to Haiku 5.5 (in the copy's project settings only).
const settingsFile = `${dir}/project/.workbench/settings.json`;
const providers = JSON.parse(readFileSync(`${dir}/user-data/providers.json`, "utf8"));
const listed = providers[MODEL.provider]?.models?.find((m) => m.id === MODEL.id);
if (!listed || !providers[MODEL.provider].connected) {
  console.error(`refusing to run: ${MODEL.provider}/${MODEL.id} is not listed and connected in the copy`);
  process.exit(2);
}
mkdirSync(`${dir}/project/.workbench`, { recursive: true });
const settings = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, "utf8")) : {};
settings.routing = { ...settings.routing, conversation: { ...settings.routing?.conversation, model: { ...MODEL, family: listed.family } } };
writeFileSync(settingsFile, JSON.stringify(settings, null, 2));

const NOTEBOOK = `${dir}/project/analysis/coupons.ipynb`;
const cells = () => JSON.parse(readFileSync(NOTEBOOK, "utf8")).cells.map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source));
const lastCell = () => cells().at(-1);
const cellCount = () => cells().length;

const app = await electron.launch({
  executablePath,
  args: [appDir, "--project", `${dir}/project`, ...(process.env.KINQUIRIA_LIVE_VISIBLE === "1" ? [] : ["--ozone-platform=headless"])],
  env: { ...process.env, WORKBENCH_TEST: "1", KINQUIRIA_HOME: `${dir}/user-data`, ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
  timeout: 60_000,
});
const page = await app.firstWindow();
await page.setViewportSize?.({ width: 1440, height: 900 }).catch(() => undefined);
await page.getByRole("status").filter({ hasText: /^Connected/ }).waitFor({ timeout: 60_000 });
note("connected");
const rpc = (method, params = {}) => page.evaluate(([m, p]) => window.workbench.request(m, p), [method, params]);
const shot = (name) => page.screenshot({ path: `${dir}/shots/${name}.png`, timeout: 15_000 }).catch(() => undefined);

await page.goto(page.url().replace(/#.*$/, "") + "#/agent");
const convo = page.getByRole("log", { name: "Conversation" });
// A grounded session's composer is labelled "Ask your sources".
const composer = page.getByRole("textbox", { name: /^(Message the agent|Ask your sources)$/ });

/** A new session from the New session menu; the plugins load after the server starts, so a refusal is retried. */
async function newSession(menuItem) {
  const before = (await rpc("agent.sessions")).sessions.map((s) => s.id);
  for (let attempt = 0; attempt < 12; attempt++) {
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    await page.getByRole("menuitem", { name: menuItem, exact: true }).click();
    await sleep(2500);
    const sessions = (await rpc("agent.sessions")).sessions;
    const fresh = sessions.find((s) => !before.includes(s.id));
    if (fresh) {
      await composer.waitFor({ timeout: 15_000 });
      return fresh.id;
    }
    note("session not created yet; retrying", { attempt });
    await sleep(10_000);
  }
  throw new Error(`no session was created from "${menuItem}"`);
}

const dialogCard = () => convo.getByRole("group", { name: /^Change cell .* of / }).or(convo.getByRole("group", { name: /^Run the agent’s cell/ }));
const anyDialog = () => convo.locator("fieldset.dialog, section.ask-card");

/**
 * Send a prompt and drive it to the end: while the agent works, answer each dialog it raises with `decide(card)`
 * (returns "allow" | "deny" | {allow, remember}); `onDialog` is told what was shown. Returns what happened.
 */
async function prompt(sessionId, text, { decide, timeoutMs = 240_000 } = {}) {
  turns++;
  await composer.fill(text);
  await composer.press("Enter");
  const seen = { dialogs: [], tools: new Set(), toolsWhileWorking: 0, answered: [] };
  const end = Date.now() + timeoutMs;
  let sawWork = false;
  for (;;) {
    if (Date.now() > end) throw new Error(`the turn did not finish in ${timeoutMs / 1000} s`);
    await sleep(1500);
    const state = (await rpc("agent.sessions")).sessions.find((s) => s.id === sessionId)?.state;
    const rows = await convo.locator("details.trace summary").allInnerTexts().catch(() => []);
    for (const r of rows) seen.tools.add(r.replace(/\s+/g, " ").trim());
    if (state === "working" || state === "needs_you") {
      sawWork = true;
      if (rows.length > seen.toolsWhileWorking) seen.toolsWhileWorking = rows.length;
    }
    if (state === "needs_you" || (await anyDialog().count()) > 0) {
      const card = anyDialog().first();
      const title = (await card.locator(".dialog-title").first().innerText().catch(() => "")).replace(/\s+/g, " ");
      const message = (await card.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 400);
      const decision = decide ? decide({ title, message }) : "deny";
      seen.dialogs.push({ title, message, decision });
      await shot(`dialog-${seen.dialogs.length}`);
      const wanted = typeof decision === "string" ? { allow: decision === "allow" } : decision;
      if (wanted.remember) {
        await card.getByRole("checkbox", { name: /Don.t ask again/ }).check();
        await card.getByRole("radio", { name: new RegExp(wanted.remember) }).check().catch(() => undefined);
      }
      const button = card.getByRole("button", { name: wanted.allow ? /^(Allow edit|Allow run|Confirm)$/ : /^(Deny|Cancel)$/ });
      await button.click();
      seen.answered.push(wanted.allow ? "allowed" : "denied");
      await sleep(1500);
      continue;
    }
    if (state === "error") {
      const message = await page.getByRole("alert").first().innerText().catch(() => "");
      throw new Error(`the session went to error: ${message.slice(0, 300)}`);
    }
    if (state === "idle" && (sawWork || Date.now() > end - timeoutMs + 20_000)) break;
  }
  const transcript = await rpc("agent.transcript", { sessionId });
  const answers = transcript.items.filter((i) => i.kind === "agent_text");
  seen.answer = (answers.at(-1)?.text ?? "").replace(/\s+/g, " ").slice(0, 300);
  seen.items = transcript.items.map((i) => (i.kind === "tool" ? `tool:${i.tool}:${i.state}` : i.kind));
  return seen;
}

const result = { step1: false, step2: false, step3: false, step4: false, t33: "not seen", t34: "not seen" };
try {
  // ── A research session: steps 1 and 2 (a prompt answered; tool rows), then 3 and 4 (a dialog; accept and refuse).
  const research = await newSession("Research session");
  note("session created", { kind: "research", id: research });
  const original = lastCell();
  const count0 = cellCount();

  const first = await prompt(research, "Open analysis/coupons.ipynb with your notebook tools and tell me in one short sentence what its first cell says. Do not change anything.");
  await shot("step1-answered");
  const userRows = await convo.locator(".msg-user").count();
  result.step1 = userRows >= 1 && first.answer.length > 0;
  note("step 1: prompt sent and answered", { ok: result.step1, answer: first.answer });
  result.step2 = first.tools.size > 0 && first.toolsWhileWorking > 0;
  note("step 2: tool rows while the agent worked", { ok: result.step2, rows: [...first.tools].slice(0, 6), items: first.items });

  // Accept: the edit is applied to the file.
  const acceptText = "print('agent edit accepted')";
  const accept = await prompt(research, `Using your notebook tools on analysis/coupons.ipynb, replace the source of its last cell (currently empty) with exactly this one line and nothing else: ${acceptText}. Do not run it.`, { decide: () => "allow" });
  const afterAccept = lastCell();
  const acceptedOk = accept.dialogs.length >= 1 && accept.answered[0] === "allowed" && afterAccept.trim() === acceptText && original.trim() === "";
  note("accepted edit", { dialogs: accept.dialogs.map((d) => d.title), lastCell: afterAccept, ok: acceptedOk, answer: accept.answer });

  // Refuse: nothing changes.
  const refused = await prompt(research, "Now using your notebook tools replace the source of that same last cell with exactly this one line and nothing else: print('agent edit refused'). Do not run it.", { decide: () => "deny" });
  const afterRefuse = lastCell();
  const refusedOk = refused.dialogs.length >= 1 && refused.answered[0] === "denied" && afterRefuse === afterAccept && cellCount() === count0;
  note("refused edit", { dialogs: refused.dialogs.map((d) => d.title), lastCell: afterRefuse, ok: refusedOk, answer: refused.answer });
  await shot("step4-refused");
  result.step3 = accept.dialogs.length >= 1 && refused.dialogs.length >= 1;
  note("step 3: dialogs answered by the person in the UI", { ok: result.step3, shown: [...accept.dialogs, ...refused.dialogs].map((d) => ({ title: d.title, answered: d.decision })) });
  result.step4 = acceptedOk && refusedOk;
  note("step 4: one accepted (applied), one refused (unchanged)", { ok: result.step4, acceptedOk, refusedOk });

  // T3.3: allow with "Don't ask again" for this notebook; the next edit must then be applied with no dialog.
  try {
    const remembered = await prompt(research, "Using your notebook tools replace the source of that same last cell with exactly this one line and nothing else: print('agent edit three'). Do not run it.", { decide: () => ({ allow: true, remember: "This notebook" }) });
    const next = await prompt(research, "Using your notebook tools replace the source of that same last cell with exactly this one line and nothing else: print('agent edit four'). Do not run it.", { decide: () => "deny" });
    const t33 = remembered.dialogs.length === 1 && lastCell().trim() === "print('agent edit four')" && next.dialogs.length === 0;
    result.t33 = t33 ? "seen" : "not seen";
    note("T3.3: edit asks first, and the remembered choice spares the next one", { seen: t33, asked: remembered.dialogs.length, askedAfterRemember: next.dialogs.length, lastCell: lastCell() });
  } catch (error) {
    note("T3.3: not completed", { error: String(error).slice(0, 200) });
  }

  // T3.4: a grounded turn with nothing retrieved is labelled "Not from the selected sources".
  try {
    const grounded = await newSession("Grounded research session");
    note("session created", { kind: "grounded", id: grounded });
    const g = await prompt(grounded, "From your own general knowledge only, without searching anything: what is the capital of France?");
    const label = await convo.getByText("Not from the selected sources:").count();
    result.t34 = label > 0 ? "seen" : "not seen";
    await shot("t34-grounded");
    note("T3.4: grounded turn with no retrieval", { seen: label > 0, answer: g.answer, items: g.items });
  } catch (error) {
    note("T3.4: not completed", { error: String(error).slice(0, 200) });
  }
} catch (error) {
  note("run stopped", { error: String(error).slice(0, 400) });
  await shot("stopped");
}

note("result", { ...result, promptsSent: turns });
writeFileSync(`${dir}/shots/record.json`, JSON.stringify(record, null, 2));
await app.close().catch(() => undefined);
process.exit(result.step1 && result.step2 && result.step3 && result.step4 ? 0 : 1);
