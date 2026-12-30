import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { type AgentScript, type DriverEvent, ScriptedDriver } from "@kinquiria/driver";
import { scriptAgent } from "./agent-setup.js";
import { createFixtureProject } from "./fixture.js";
import type { AgentItem } from "./methods.js";
import {
  type MethodName,
  type Methods,
  validateEvent,
  validateParams,
  validateResult,
  type WorkbenchEvent,
} from "./protocol.js";
import { createWorkbenchServer, type WorkbenchServerOptions } from "./server.js";
import { errorOf, NOW } from "./test-support.js";

const demoPath = fileURLToPath(new URL("../src/fixtures/agent-demo.json", import.meta.url));
const demoPrompt = "What does the thesis library say about mesh refinement?";
const forbidden = /gentle-pi|posture|scout|worker|verifier|critic|judge|writer/i;

interface Rig {
  events: WorkbenchEvent[];
  call<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  raw: (
    method: string,
    params: unknown,
  ) => ReturnType<ReturnType<typeof createWorkbenchServer>["handle"]>;
  server: ReturnType<typeof createWorkbenchServer>;
  until(predicate: () => boolean): Promise<void>;
  items(sessionId: string): AgentItem[];
  states(sessionId: string): string[];
}

let counter = 0;

async function withRig(
  agent: WorkbenchServerOptions["agent"],
  run: (rig: Rig) => Promise<void>,
  clock: () => Date = () => NOW,
  keepSessions = false,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-agent-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: clock,
    watch: false,
    keepSessions,
    ...(agent ? { agent } : {}),
  });
  const events: WorkbenchEvent[] = [];
  server.subscribe((event) => events.push(event));
  const raw = (method: string, params: unknown) =>
    server.handle({ id: `a${++counter}`, method, params });
  const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
    assert.deepEqual(validateParams(method, params), [], `params of ${method}`);
    const response = await raw(method, params);
    assert.equal(response.ok, true, JSON.stringify(response));
    if (!response.ok) throw new Error("unreachable");
    assert.deepEqual(validateResult(method, response.result), [], `result of ${method}`);
    return response.result as Methods[M]["result"];
  };
  const until = async (predicate: () => boolean) => {
    for (let attempt = 0; attempt < 200; attempt++) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("condition not reached");
  };
  const items = (sessionId: string) => {
    const byId = new Map<string, AgentItem>();
    for (const event of events)
      if (
        event.event === "agent.item" &&
        (event.data as { sessionId: string }).sessionId === sessionId
      ) {
        const item = (event.data as { item: AgentItem }).item;
        byId.set(item.id, item);
      }
    return [...byId.values()];
  };
  const states = (sessionId: string) =>
    events
      .filter(
        (e) =>
          e.event === "agent.state" && (e.data as { sessionId: string }).sessionId === sessionId,
      )
      .map((e) => (e.data as { state: string }).state);
  try {
    await run({ events, call, raw, server, until, items, states });
    for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const demo = JSON.parse(readFileSync(demoPath, "utf8")) as AgentScript;
const lastState = (rig: Rig, sessionId: string) => rig.states(sessionId).at(-1);
const dialogId = (rig: Rig) => {
  const event = rig.events.find((e) => e.event === "agent.dialog");
  return (event?.data as { dialogId: string } | undefined)?.dialogId ?? "";
};

test("without a driver every agent method is unavailable and the library still works", () =>
  withRig(undefined, async (rig) => {
    const status = await rig.call("agent.status", {});
    assert.equal(status.available, false);
    assert.ok(status.reason && status.reason.length > 0);
    // The conversations of other programs are listed all the same.
    assert.deepEqual((await rig.call("agent.sessions", {})).sessions, []);
    const attempts: [string, unknown][] = [
      ["agent.session.create", { kind: "research" }],
      ["agent.prompt", { sessionId: "s1", text: "hi" }],
      ["agent.abort", { sessionId: "s1" }],
      ["agent.dialog.answer", { sessionId: "s1", dialogId: "d1", answer: true }],
      ["agent.transcript", { sessionId: "s1" }],
    ];
    for (const [method, params] of attempts) {
      const error = errorOf(await rig.raw(method, params));
      assert.equal(error.code, "agent_unavailable", method);
      assert.ok(error.message.length > 0);
    }
    const libraries = await rig.call("library.libraries", {});
    assert.ok(libraries.path.length > 0);
    assert.equal(rig.events.filter((e) => e.event.startsWith("agent.")).length, 0);
  }));

test("a scripted run streams ordered items and the transcript matches them", () =>
  withRig(scriptAgent(demo), async (rig) => {
    assert.equal((await rig.call("agent.status", {})).available, true);
    assert.deepEqual((await rig.call("agent.sessions", {})).sessions, [], "no session at start");
    const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
    await rig.call("agent.prompt", { sessionId, text: demoPrompt });
    await rig.until(() => rig.events.some((e) => e.event === "agent.dialog"));
    assert.equal(lastState(rig, sessionId), "needs_you");
    await rig.call("agent.dialog.answer", { sessionId, dialogId: dialogId(rig), answer: true });
    await rig.until(() => lastState(rig, sessionId) === "idle");
    assert.deepEqual(rig.states(sessionId), ["working", "needs_you", "working", "idle"]);

    const items = rig.items(sessionId);
    assert.deepEqual(
      items.map((item) => item.kind),
      ["user_text", "agent_text", "tool", "work", "agent_text"],
    );
    assert.deepEqual(items[0], {
      kind: "user_text",
      id: items[0]?.id,
      text: demoPrompt,
      ts: NOW.toISOString(),
    });
    const tool = items[2];
    assert.ok(tool?.kind === "tool");
    assert.equal(tool.tool, "library_retrieve");
    assert.equal(tool.state, "done");
    assert.equal(
      tool.summary,
      "mesh refinement",
      "what was asked, not the answer that the agent reads",
    );
    assert.deepEqual(
      {
        label: (items[3] as { label: string }).label,
        state: (items[3] as { state: string }).state,
      },
      { label: "Searching", state: "done" },
    );
    assert.equal(
      (items[4] as { text: string }).text,
      "Done: both sources agree that refinement near the wake improves accuracy.",
    );
    assert.deepEqual(await rig.call("agent.transcript", { sessionId }), { items, dialogs: [] });
    const [summary] = (await rig.call("agent.sessions", {})).sessions;
    assert.ok(summary);
    assert.equal(summary.state, "idle");
    assert.equal(summary.kind, "research");
    assert.equal(summary.createdAt, NOW.toISOString());
  }));

test("a wrong dialog answer ends in the error state with the script's message", () =>
  withRig(scriptAgent(demo), async (rig) => {
    const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
    await rig.call("agent.prompt", { sessionId, text: demoPrompt });
    await rig.until(() => rig.events.some((e) => e.event === "agent.dialog"));
    await rig.call("agent.dialog.answer", { sessionId, dialogId: dialogId(rig), answer: false });
    await rig.until(() => lastState(rig, sessionId) === "error");
    const failure = rig.events.find(
      (e) => e.event === "agent.state" && (e.data as { state: string }).state === "error",
    );
    assert.match(
      (failure?.data as { message?: string } | undefined)?.message ?? "",
      /Script mismatch/,
    );
    const [summary] = (await rig.call("agent.sessions", {})).sessions;
    assert.equal(summary?.state, "error");
    assert.match(summary?.message ?? "", /Script mismatch/);
  }));

test("abort stops a run that waits for the person", () =>
  withRig(
    scriptAgent({
      version: 1,
      steps: [
        { action: "prompt", text: "start" },
        { action: "event", event: { type: "turn_start" } },
        {
          action: "dialog",
          request: { kind: "confirm", title: "Go on", message: "Continue?" },
        },
        { action: "abort" },
      ],
    }),
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
      await rig.call("agent.prompt", { sessionId, text: "start" });
      await rig.until(() => lastState(rig, sessionId) === "needs_you");
      await rig.call("agent.abort", { sessionId });
      await rig.until(() => lastState(rig, sessionId) === "idle");
      assert.deepEqual((await rig.call("agent.transcript", { sessionId })).dialogs, []);
      const gone = await rig.raw("agent.dialog.answer", {
        sessionId,
        dialogId: "d1",
        answer: true,
      });
      assert.equal(errorOf(gone).code, "not_found");
    },
  ));

test("a reloaded window rebuilds the conversation and the open dialog from the transcript", () =>
  withRig(scriptAgent(demo), async (rig) => {
    const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
    await rig.call("agent.prompt", { sessionId, text: demoPrompt });
    await rig.until(() => lastState(rig, sessionId) === "needs_you");
    const late: WorkbenchEvent[] = [];
    rig.server.subscribe((event) => late.push(event));
    const open = await rig.call("agent.transcript", { sessionId });
    assert.equal(late.length, 0, "a new subscriber misses past events");
    assert.deepEqual(open.items, rig.items(sessionId));
    assert.equal(open.dialogs.length, 1);
    assert.equal(open.dialogs[0]?.request.kind, "confirm");
    await rig.call("agent.dialog.answer", {
      sessionId,
      dialogId: open.dialogs[0]?.dialogId ?? "",
      answer: true,
    });
    await rig.until(() => lastState(rig, sessionId) === "idle");
    const done = await rig.call("agent.transcript", { sessionId });
    assert.equal(done.items.length, 5);
    assert.deepEqual(done.dialogs, []);
    assert.ok(late.some((e) => e.event === "agent.item"));
  }));

test("guards: unknown session, bad kind, a prompt while working", () =>
  withRig(scriptAgent(demo), async (rig) => {
    assert.equal(
      errorOf(await rig.raw("agent.transcript", { sessionId: "nope" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await rig.raw("agent.session.create", { kind: "chef" })).code,
      "invalid_params",
    );
    const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
    await rig.call("agent.prompt", { sessionId, text: demoPrompt });
    await rig.until(() => lastState(rig, sessionId) === "needs_you");
    assert.equal(
      errorOf(await rig.raw("agent.prompt", { sessionId, text: "again" })).code,
      "rejected",
    );
    assert.equal(
      errorOf(await rig.raw("agent.dialog.answer", { sessionId, dialogId: "zzz", answer: true }))
        .code,
      "not_found",
    );
  }));

test("words that merely contain a hidden name stay readable", () =>
  withRig(
    scriptAgent({
      version: 1,
      steps: [
        { action: "prompt", text: "go" },
        {
          action: "event",
          event: { type: "text", text: "7 were judged on titles only, by two writers." },
        },
        {
          action: "event",
          event: {
            type: "text",
            text: " The judge agent agreed: judge the methods, not the body posture.",
          },
        },
        { action: "event", event: { type: "turn_end" } },
      ],
    }),
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
      await rig.call("agent.prompt", { sessionId, text: "go" });
      await rig.until(() => lastState(rig, sessionId) === "idle");
      const text = rig
        .items(sessionId)
        .map((item) => (item as { text?: string }).text ?? "")
        .join("");
      assert.match(text, /judged on titles only, by two writers\./);
      assert.match(text, /The assistant agreed: judge the methods, not the body posture\./);
    },
  ));

test("no payload names a worker, a posture or the harness", () => {
  const agents = ["scout", "reader", "analyst", "reviewer", "critic", "judge", "writer", "planner"];
  const works = [
    "searching",
    "reading",
    "analysis",
    "reviewing",
    "reviewing",
    "judging",
    "writing",
  ];
  const script: AgentScript = {
    version: 1,
    steps: [
      { action: "prompt", text: "review it" },
      { action: "event", event: { type: "turn_start" } },
      ...agents.flatMap((agent, index) => [
        {
          action: "event" as const,
          event: {
            type: "tool_start" as const,
            id: `w${index}`,
            name: "delegate",
            input: { posture: agent },
          },
        },
        {
          action: "event" as const,
          event: {
            type: "subagent_start" as const,
            id: `w${index}`,
            ...(works[index] === undefined ? {} : { work: works[index] }),
          },
        },
        {
          action: "event" as const,
          event: { type: "handoff" as const, id: `w${index}`, target: `gentle-pi/${agent}` },
        },
        {
          action: "event" as const,
          event: {
            type: "subagent_end" as const,
            id: `w${index}`,
            ...(index % 2 === 1
              ? { isError: true, reason: `the ${agent} posture failed` }
              : { isError: false }),
          },
        },
      ]),
      {
        action: "event",
        event: {
          type: "tool_start",
          id: "t1",
          name: "library_retrieve",
          input: { query: "x" },
        },
      },
      {
        action: "event",
        event: {
          type: "tool_end",
          id: "t1",
          name: "library_retrieve",
          result: {
            content: [{ type: "text", text: "the judge agent and the Writer posture agree" }],
          },
          isError: true,
        },
      },
      {
        action: "event",
        event: { type: "error", message: "gentle-pi critic crashed" },
      },
      { action: "event", event: { type: "turn_end" } },
    ],
  };
  return withRig(scriptAgent(script), async (rig) => {
    const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
    await rig.call("agent.prompt", { sessionId, text: "review it" });
    await rig.until(() => lastState(rig, sessionId) === "error");
    const work = rig.items(sessionId).filter((item) => item.kind === "work");
    assert.equal(work.length, agents.length);
    const labels = new Set(work.map((item) => (item as { label: string }).label));
    assert.deepEqual([...labels].sort(), [
      "Analysis",
      "Background work",
      "Judging",
      "Reading",
      "Reviewing",
      "Searching",
      "Writing",
    ]);
    const everything = JSON.stringify([
      rig.events,
      await rig.call("agent.transcript", { sessionId }),
      await rig.call("agent.sessions", {}),
    ]);
    assert.doesNotMatch(everything, forbidden);
    assert.ok(everything.includes("library_retrieve"), "tool names stay");
  });
});

test("a session is renamed, given another model, and deleted with its file", async () => {
  const choices: unknown[] = [];
  let disposed = 0;
  await withRig(
    {
      async createDriver(onDialog, _session, _work, _grounded, choice) {
        choices.push(choice?.model?.id);
        const driver = await ScriptedDriver.create(demo, onDialog);
        const dispose = driver.dispose.bind(driver);
        driver.dispose = async () => {
          disposed++;
          await dispose();
        };
        return driver;
      },
      routed: (work, choice) => ({ work, model: choice?.model?.id ?? "from-settings" }),
    },
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
      await rig.call("agent.session.rename", { sessionId, title: "  Mesh refinement " });
      assert.equal((await rig.call("agent.sessions", {})).sessions[0]?.title, "Mesh refinement");
      const model = { provider: "local", id: "small", family: "small" };
      await rig.call("agent.session.setModel", { sessionId, model, thinking: "low" });
      assert.equal(disposed, 1, "the run with the earlier model is closed");
      const [chosen] = (await rig.call("agent.sessions", {})).sessions;
      assert.deepEqual([chosen?.model, chosen?.thinking], [model, "low"]);
      await rig.call("agent.prompt", { sessionId, text: demoPrompt });
      await rig.until(() => rig.events.some((e) => e.event === "agent.dialog"));
      assert.deepEqual(choices, [undefined, "small"]);
      assert.deepEqual((await rig.call("agent.session.about", { sessionId })).models, [
        { work: "conversation", model: "from-settings" },
        { work: "conversation", model: "small" },
        { work: "searching", model: "small" },
      ]);
      assert.equal(
        errorOf(await rig.raw("agent.session.setModel", { sessionId, model, thinking: "low" }))
          .code,
        "rejected",
      );
      await rig.call("agent.session.delete", { sessionId });
      assert.deepEqual((await rig.call("agent.sessions", {})).sessions, []);
      assert.ok(rig.events.some((e) => e.event === "agent.sessions.changed"));
      assert.equal(errorOf(await rig.raw("agent.transcript", { sessionId })).code, "not_found");
    },
  );
});

test("a message written again goes on in another session, with what came before it and nothing after", async () => {
  const opened: unknown[] = [];
  const told: string[] = [];
  await withRig(
    {
      // Each driver keeps a file of its own, whose place moves with each message.
      async createDriver(_onDialog, session) {
        opened.push(session?.at);
        const listeners = new Set<(event: DriverEvent) => void>();
        const file = join(session?.dir ?? "", `${opened.length}.jsonl`);
        await mkdir(session?.dir ?? "", { recursive: true });
        await writeFile(file, "{}\n");
        return {
          sessionFile: file,
          get sessionPlace() {
            return told.length === 0 ? undefined : `after-${told.length}`;
          },
          subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
          async prompt(text) {
            told.push(text);
            for (const listener of listeners)
              listener({ type: "text", text: `Answer ${told.length}.` });
          },
          steer: async () => undefined,
          abort: async () => undefined,
          dispose: async () => undefined,
        };
      },
    },
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
      const ask = async (text: string, more = {}) => {
        await rig.call("agent.prompt", { sessionId, text, ...more });
        await rig.until(() => lastState(rig, sessionId) === "idle");
      };
      await ask("First", { about: "About the mesh." });
      await ask("Second");
      await ask("Third");
      const before = (await rig.call("agent.transcript", { sessionId })).items;
      const second = before.find((item) => item.kind === "user_text" && item.text === "Second");
      const { sessionId: other } = await rig.call("agent.session.branch", {
        sessionId,
        itemId: second?.id ?? "",
        text: "Second, in other words",
      });
      await rig.until(() => lastState(rig, other) === "idle");
      const words = async (id: string) =>
        (await rig.call("agent.transcript", { sessionId: id })).items.map((item) =>
          "text" in item ? item.text : item.kind,
        );
      assert.deepEqual(await words(other), [
        "First",
        "Answer 1.",
        "Second, in other words",
        "Answer 4.",
      ]);
      assert.deepEqual((await rig.call("agent.transcript", { sessionId })).items, before);
      assert.deepEqual(opened, [undefined, "after-1"], "the agent remembers up to there");
      assert.equal(told.at(-1), "Second, in other words", "and is not told it again");
      const listed = (await rig.call("agent.sessions", {})).sessions;
      assert.deepEqual(
        listed.map(({ title }) => title),
        ["First", "Second, in other words"],
      );
      const last = (await rig.call("agent.transcript", { sessionId: other })).items[2];
      assert.equal(last?.kind === "user_text" && last.from, sessionId);

      // The first message: nothing came before, and what it was about goes with it.
      const first = await rig.call("agent.session.branch", {
        sessionId,
        itemId: before[0]?.id ?? "",
        text: "First, better",
      });
      await rig.until(() => lastState(rig, first.sessionId) === "idle");
      assert.deepEqual(await words(first.sessionId), ["First, better", "Answer 5."]);
      assert.equal(told.at(-1), "About the mesh.\n\nFirst, better");
      assert.equal(opened.at(-1), undefined);

      // Deleting the first conversation leaves the others whole.
      await rig.call("agent.session.delete", { sessionId });
      assert.equal((await words(other)).length, 4);
      const wrong = await rig.raw("agent.session.branch", {
        sessionId: other,
        itemId: "a1",
        text: "No",
      });
      assert.equal(errorOf(wrong).code, "not_found");
      const missing = await rig.raw("agent.session.branch", {
        sessionId: other,
        itemId: last?.id ?? "",
        text: "Read this",
        files: [{ name: "gone.csv", path: "gone.csv" }],
      });
      assert.equal(missing.ok, false);
      assert.equal(
        (await rig.call("agent.sessions", {})).sessions.length,
        2,
        "a message that could not be sent leaves no session",
      );
    },
    undefined,
    true,
  );
});

test("what is named with @ is told to the agent and not shown", () => {
  const sent: string[] = [];
  return withRig(
    {
      async createDriver() {
        const driver = await ScriptedDriver.create(
          { version: 1, steps: [] },
          async () => undefined,
        );
        driver.prompt = async (text) => void sent.push(text);
        return driver;
      },
    },
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
      const text = "What does @Okonkwo 2019 say?";
      const note = await rig.call("notes.create", { title: "Mesh", text: "Finer near the bond." });
      const [file] = (await rig.call("files.find", { query: "tex" })).files;
      assert.ok(file);
      await rig.call("agent.prompt", {
        sessionId,
        text,
        about: "About the file paper/results.tex.",
        mentions: [
          { name: "Okonkwo 2019", kind: "reference", ref: "thesis:S-0001" },
          { name: "Mesh", kind: "note", ref: note.path },
          { name: "text", kind: "file", ref: file.path },
          { name: "C-404", kind: "claim", ref: "C-404" },
        ],
      });
      await rig.until(() => sent.length === 1);
      // Each is read when the message is sent, with the revision that was read.
      assert.match(sent[0] ?? "", /thesis:S-0001, revision sha256:[\s\S]*"title": "[^"]*"/);
      assert.match(sent[0] ?? "", /@Mesh: note \S+, revision sha256:[\s\S]*Finer near the bond\./);
      assert.match(sent[0] ?? "", /@text: file \S+, revision sha256:/);
      assert.match(sent[0] ?? "", /@C-404: claim C-404\. It could not be read/);
      assert.match(sent[0] ?? "", /^About the file paper\/results\.tex\./);
      assert.match(sent[0] ?? "", /@Okonkwo 2019: reference thesis:S-0001/);
      const [item] = (await rig.call("agent.transcript", { sessionId })).items;
      assert.equal(item?.kind === "user_text" ? item.text : "", text);
      // What was given with the message was read, and the note says in which conversation.
      const about = await rig.call("agent.session.about", { sessionId });
      assert.deepEqual(about.read.map(({ label }) => label).sort(), ["Mesh", "Okonkwo 2019"]);
      const { backlinks } = await rig.call("notes.read", { path: note.path });
      assert.deepEqual(backlinks, [{ kind: "conversation", path: sessionId, title: text }]);
      // A conversation does not keep a note from being deleted.
      await rig.call("notes.delete", { path: note.path });
    },
  );
});

test("closing the server disposes the driver", async () => {
  let disposed = 0;
  const driver = await ScriptedDriver.create({ version: 1, steps: [] }, async () => undefined);
  const dispose = driver.dispose.bind(driver);
  driver.dispose = async () => {
    disposed++;
    await dispose();
  };
  await withRig({ createDriver: () => driver }, async (rig) => {
    await rig.call("agent.session.create", { kind: "research" });
  });
  assert.equal(disposed, 1);
});

test("every item of the transcript carries the time it began, kept through its updates", () =>
  withRig(
    scriptAgent({
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        { action: "event", event: { type: "text", text: "Looking" } },
        { action: "event", event: { type: "text", text: " now." } },
        { action: "event", event: { type: "turn_end" } },
      ],
    }),
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
      await rig.call("agent.prompt", { sessionId, text: "hello" });
      await rig.until(() => lastState(rig, sessionId) === "idle");
      const stamps = rig.items(sessionId).map((item) => item.ts);
      assert.deepEqual(stamps, [NOW.toISOString(), NOW.toISOString()]);
      const transcript = await rig.call("agent.transcript", { sessionId });
      assert.deepEqual(
        transcript.items.map((item) => item.ts),
        stamps,
      );
    },
  ));

test("a task row carries how long the work took, once it ends", () => {
  let tick = 0;
  return withRig(
    scriptAgent({
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        { action: "event", event: { type: "subagent_start", id: "w1" } },
        { action: "event", event: { type: "subagent_end", id: "w1", isError: false } },
        { action: "event", event: { type: "turn_end" } },
      ],
    }),
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
      await rig.call("agent.prompt", { sessionId, text: "search" });
      await rig.until(() => lastState(rig, sessionId) === "idle");
      const first = rig.events
        .map((e) => (e.event === "agent.item" ? (e.data as { item: AgentItem }).item : undefined))
        .find((item) => item?.kind === "work");
      assert.ok(first?.kind === "work");
      assert.equal(first.durationMs, undefined, "running work has no duration yet");
      const work = rig.items(sessionId).find((item) => item.kind === "work");
      assert.ok(work?.kind === "work");
      assert.ok(work.durationMs !== undefined && work.durationMs > 0);
      assert.equal(work.durationMs % 1000, 0);
    },
    () => new Date(NOW.getTime() + 1000 * ++tick),
  );
});

test("a tool of another program that is allowed in the project is not asked about again, whatever is sent; another tool is", () => {
  const ask = (tool: string, sent: string) => ({
    action: "dialog" as const,
    request: {
      kind: "confirm" as const,
      title: "t",
      message: "m",
      permission: { kind: "connector" as const, connector: "site-1", name: "Site", tool, sent },
    },
    answer: true,
  });
  return withRig(
    scriptAgent({
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        ask("find", "1"),
        ask("find", "2"),
        ask("write", "1"),
        { action: "event", event: { type: "turn_end" } },
      ],
    }),
    async (rig) => {
      const asked = () => rig.events.filter((e) => e.event === "agent.dialog");
      const { sessionId } = await rig.call("agent.session.create", { kind: "research" });
      await rig.call("agent.prompt", { sessionId, text: "go" });
      for (const [count, scope] of [
        [1, "project"],
        [2, undefined],
      ] as const) {
        await rig.until(() => asked().length === count);
        const last = asked().at(-1)?.data as { dialogId: string } | undefined;
        await rig.call("agent.dialog.answer", {
          sessionId,
          dialogId: String(last?.dialogId),
          answer: scope === undefined ? true : { approved: true, remember: { scope } },
        });
      }
      await rig.until(() => lastState(rig, sessionId) === "idle");
      assert.equal(asked().length, 2);
      const [kept] = (await rig.call("notebook.permissions.list", {})).permissions;
      assert.deepEqual([kept?.kind, kept?.tool], ["connector", "site-1/find"]);
      await rig.call("notebook.permissions.forget", {
        kind: "connector",
        scope: "project",
        tool: "site-1/find",
      });
      assert.deepEqual((await rig.call("notebook.permissions.list", {})).permissions, []);
    },
  );
});

test("a permission given for the session is not asked again in it, one for the project not even in another, and nothing like it is let through", () => {
  const command = (reads: string[]) => ({
    kind: "command" as const,
    command: "python fit.py",
    seconds: 60,
    reads,
    writes: [],
    sites: [],
  });
  const site = { kind: "site" as const, site: "data.example.org" };
  const ask = (permission: ReturnType<typeof command> | typeof site) => ({
    action: "dialog" as const,
    request: { kind: "confirm" as const, title: "t", message: "m", permission },
    answer: true,
  });
  return withRig(
    scriptAgent({
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        ask(command(["a.csv"])),
        ask(command(["a.csv"])),
        ask(command(["b.csv"])),
        ask(site),
        { action: "event", event: { type: "turn_end" } },
      ],
    }),
    async (rig) => {
      const asked = () => rig.events.filter((e) => e.event === "agent.dialog").length;
      const answer = (sessionId: string, scope?: "session" | "project") =>
        rig.call("agent.dialog.answer", {
          sessionId,
          dialogId: String(
            (
              rig.events.filter((e) => e.event === "agent.dialog").at(-1)?.data as
                | { dialogId: string }
                | undefined
            )?.dialogId,
          ),
          answer: scope === undefined ? true : { approved: true, remember: { scope } },
        });
      const first = await rig.call("agent.session.create", { kind: "research" });
      await rig.call("agent.prompt", { sessionId: first.sessionId, text: "go" });
      await rig.until(() => asked() === 1);
      await answer(first.sessionId, "session");
      // The same command went through; the one that reads another file is a new question.
      await rig.until(() => asked() === 2);
      await answer(first.sessionId);
      await rig.until(() => asked() === 3);
      await answer(first.sessionId, "project");
      await rig.until(() => lastState(rig, first.sessionId) === "idle");
      assert.deepEqual(
        (await rig.call("notebook.permissions.list", {})).permissions.map(
          ({ kind, scope, site: where }) => [kind, scope, where],
        ),
        [["site", "project", "data.example.org"]],
      );
      const second = await rig.call("agent.session.create", { kind: "research" });
      await rig.call("agent.prompt", { sessionId: second.sessionId, text: "go" });
      for (const count of [4, 5, 6]) {
        await rig.until(() => asked() === count);
        await answer(second.sessionId);
      }
      await rig.until(() => lastState(rig, second.sessionId) === "idle");
      assert.equal(asked(), 6, "the site was not asked about again");
      await rig.call("notebook.permissions.forget", {
        kind: "site",
        scope: "project",
        site: "data.example.org",
      });
      assert.deepEqual((await rig.call("notebook.permissions.list", {})).permissions, []);
    },
  );
});
