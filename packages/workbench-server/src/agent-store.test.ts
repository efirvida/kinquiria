import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { slashed } from "@kinquiria/core/slashes";
import type { AgentScript } from "@kinquiria/driver";
import { scriptAgent } from "./agent-setup.js";
import { appendSessionLog, loadSessions, saveSession } from "./agent-store.js";
import { createFixtureProject } from "./fixture.js";
import type { Methods } from "./methods.js";
import { createWorkbenchServer } from "./server.js";

const NOW = new Date("2026-10-26T12:00:00.000Z");
const script: AgentScript = {
  version: 1,
  steps: [
    { action: "prompt", text: "*" },
    { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "text", text: "Here is the answer." } },
    { action: "event", event: { type: "turn_end" } },
  ],
};

async function open(projectDir: string, registry: string, piFile?: string) {
  const prompts: string[] = [];
  const asked: ({ dir: string; file?: string } | undefined)[] = [];
  const agent = scriptAgent(script);
  const server = createWorkbenchServer({
    projectDir,
    registry,
    now: () => NOW,
    watch: false,
    keepSessions: true,
    agent: {
      ...agent,
      createDriver: async (onDialog, session) => {
        asked.push(session);
        const driver = await agent.createDriver(onDialog);
        // Stand in for Pi's file: the driver says where its conversation is kept.
        if (piFile !== undefined) Object.assign(driver, { sessionFile: piFile });
        const original = driver.prompt.bind(driver);
        driver.prompt = (text: string) => {
          prompts.push(text);
          return original(text);
        };
        return driver;
      },
    },
  });
  let n = 0;
  const call = async <M extends keyof Methods>(method: M, params: Methods[M]["params"]) => {
    const response = await server.handle({ id: `p${++n}`, method, params });
    assert.equal(response.ok, true, JSON.stringify(response));
    return (response as { result: Methods[M]["result"] }).result;
  };
  const idle = async (sessionId: string) => {
    for (let attempt = 0; attempt < 300; attempt++) {
      const found = (await call("agent.sessions", {})).sessions.find((s) => s.id === sessionId);
      if (found?.state === "idle" || found?.state === "error") return found;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("session did not settle");
  };
  return { server, call, idle, prompts, asked };
}

test("conversations survive closing the server and can be continued", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-keep-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });

  const first = await open(fixture.projectDir, fixture.registry);
  const { sessionId } = await first.call("agent.session.create", { kind: "research" });
  await first.call("agent.prompt", { sessionId, text: "What is a cohesive zone?" });
  await first.idle(sessionId);
  const before = await first.call("agent.transcript", { sessionId });
  assert.equal(before.items.length, 2);
  await first.server.close();

  const second = await open(fixture.projectDir, fixture.registry);
  const listed = (await second.call("agent.sessions", {})).sessions;
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.id, sessionId);
  assert.equal(listed[0]?.title, "What is a cohesive zone?");
  assert.equal(listed[0]?.state, "idle");
  assert.deepEqual((await second.call("agent.transcript", { sessionId })).items, before.items);

  // Writing again starts a new agent run that is told what was said, and the new message is appended.
  await second.call("agent.prompt", { sessionId, text: "And a bilinear law?" });
  await second.idle(sessionId);
  assert.equal(second.prompts.length, 1);
  assert.match(second.prompts[0] ?? "", /you have no other memory of it/);
  assert.match(second.prompts[0] ?? "", /Person: What is a cohesive zone\?/);
  assert.match(second.prompts[0] ?? "", /Agent: Here is the answer\./);
  assert.match(second.prompts[0] ?? "", /And a bilinear law\?$/);
  const after = await second.call("agent.transcript", { sessionId });
  assert.equal(after.items.filter((item) => item.kind === "user_text").length, 2);

  // A new session after a restart does not reuse an id.
  const another = await second.call("agent.session.create", { kind: "research" });
  assert.notEqual(another.sessionId, sessionId);
  await second.server.close();
});

test("a code session of before is still listed and read; work that was going when the application closed is shown as stopped", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-keep-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const ts = NOW.toISOString();
  saveSession(layoutPath(fixture.projectDir, "sessions"), {
    id: "s1",
    kind: "code",
    state: "working",
    counter: 2,
    title: "Fit the curve",
    createdAt: ts,
    items: [
      { kind: "user_text", id: "u1", text: "Fit the curve", ts },
      { kind: "work", id: "w1", label: "Reading", state: "running", ts },
    ],
  });
  const rig = await open(fixture.projectDir, fixture.registry);
  const [listed] = (await rig.call("agent.sessions", {})).sessions;
  assert.equal(listed?.kind, "code");
  assert.equal(listed?.title, "Fit the curve");
  const { items } = await rig.call("agent.transcript", { sessionId: "s1" });
  assert.equal(items.length, 2);
  assert.ok(items[1]?.kind === "work");
  assert.equal(items[1].state, "error");
  await rig.server.close();
});

test("a damaged conversation file is skipped, not fatal", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-keep-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const sessions = layoutPath(fixture.projectDir, "sessions");
  mkdirSync(sessions, { recursive: true });
  writeFileSync(join(sessions, "s1.json"), "{ not json");
  const rig = await open(fixture.projectDir, fixture.registry);
  assert.deepEqual((await rig.call("agent.sessions", {})).sessions, []);
  await rig.server.close();
});

test("a restored conversation is resumed from Pi's own session file, and only re-told when that file is gone", async () => {
  const { writeFileSync, rmSync } = await import("node:fs");
  const dir = await mkdtemp(join(tmpdir(), "wb-keep-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const piFile = join(dir, "pi-session.jsonl");
  writeFileSync(piFile, "{}\n");

  const first = await open(fixture.projectDir, fixture.registry, piFile);
  const { sessionId } = await first.call("agent.session.create", { kind: "research" });
  // Pi is asked to keep the conversation in a file inside the project's sessions folder.
  assert.match(slashed(first.asked[0]?.dir ?? ""), /\.kinquiria\/sessions\/pi$/);
  assert.equal(first.asked[0]?.file, undefined);
  await first.call("agent.prompt", { sessionId, text: "Remember the word kiwi." });
  await first.idle(sessionId);
  await first.server.close();

  const second = await open(fixture.projectDir, fixture.registry, piFile);
  await second.call("agent.prompt", { sessionId, text: "Which word?" });
  await second.idle(sessionId);
  // Pi is handed the file to resume, and the prompt is sent as the person wrote it.
  assert.equal(second.asked[0]?.file, piFile);
  assert.deepEqual(second.prompts, ["Which word?"]);
  await second.server.close();

  // The file is gone: the agent is told what was said instead.
  rmSync(piFile);
  const third = await open(fixture.projectDir, fixture.registry, piFile);
  await third.call("agent.prompt", { sessionId, text: "And again?" });
  await third.idle(sessionId);
  assert.match(third.prompts[0] ?? "", /you have no other memory of it/);
  await third.server.close();
});

test("a grounded session keeps its scope, handle counter and hit registry; the exact calls go to a log beside it", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-store-grounded-"));
  const hit = {
    handle: "[[h:3]]",
    kind: "passage" as const,
    label: "Okonkwo et al. 2019 · p. 7",
    text: "the quote",
    score: 1,
    sourceId: "S-0001",
  };
  saveSession(dir, {
    id: "s1",
    kind: "research",
    title: "t",
    createdAt: NOW.toISOString(),
    state: "idle",
    counter: 4,
    items: [],
    grounded: { libraries: ["thesis"], notes: true },
    handleCounter: 3,
    registry: [hit],
  });
  appendSessionLog(dir, "s1", { tool: "library_retrieve", input: { query: "q" } });
  appendSessionLog(dir, "s1", { tool: "library_retrieve", input: { query: "r" } });
  appendSessionLog(dir, "../escape", { tool: "x" });
  const [loaded] = loadSessions(dir);
  assert.deepEqual(loaded?.grounded, { libraries: ["thesis"], notes: true });
  assert.equal(loaded?.handleCounter, 3);
  assert.deepEqual(loaded?.registry, [hit]);
  // The log is not read back as a session, and holds one call per line.
  assert.equal(loadSessions(dir).length, 1);
  const lines = readFileSync(join(dir, "s1.log.jsonl"), "utf8").trim().split("\n");
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).input.query),
    ["q", "r"],
  );
});

test("a session saved before grounded mode loads as a plain one", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-store-plain-"));
  saveSession(dir, {
    id: "s2",
    kind: "research",
    title: "t",
    createdAt: NOW.toISOString(),
    state: "idle",
    counter: 1,
    items: [],
  });
  const [loaded] = loadSessions(dir);
  assert.equal(loaded?.grounded, undefined);
  assert.equal(loaded?.registry, undefined);
});
