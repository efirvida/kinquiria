import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { type AgentScript, ScriptedDriver } from "@kinquiria/driver";
import { scriptAgent } from "./agent.js";
import { createFixtureProject } from "./fixture.js";
import type { MethodName, Methods, WorkbenchEvent } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { changedLines, createSuggestionsService } from "./suggestions.js";
import { NOW } from "./test-support.js";

test("a change is told in whole lines, with how many lines stay", () => {
  assert.deepEqual(changedLines("a\nb\nc\nd\n", "a\nB\nc\nd\n"), {
    above: "a",
    before: "b",
    after: "B",
    unchanged: 2,
  });
  assert.deepEqual(changedLines("a\nb", "a\nb\nc"), {
    above: "b",
    before: "",
    after: "c",
    unchanged: 1,
  });
});

async function withProject(
  run: (h: {
    dir: string;
    offers: ReturnType<ReturnType<typeof createSuggestionsService>["portFor"]>;
    call<M extends MethodName>(m: M, p: Methods[M]["params"]): Promise<Methods[M]["result"]>;
    raw(method: string, params: unknown): Promise<unknown>;
    events: WorkbenchEvent[];
  }) => Promise<void>,
  script?: () => AgentScript,
) {
  const root = await mkdtemp(join(tmpdir(), "wb-suggest-"));
  const fixture = await createFixtureProject(root, { now: () => NOW });
  const offers = createSuggestionsService({
    projectDir: fixture.projectDir,
    proposalsRoot: fixture.proposalsRoot,
    now: () => NOW,
    documents: { announce: () => undefined },
    person: () => "human:test",
    changed: () => undefined,
  }).portFor(() => "s7");
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    proposalsRoot: fixture.proposalsRoot,
    registry: fixture.registry,
    now: () => NOW,
    watch: false,
    agent: {
      ...scriptAgent({ version: 1, steps: [] }),
      createDriver: async (onDialog) =>
        ScriptedDriver.create(script?.() ?? { version: 1, steps: [] }, onDialog),
    },
  });
  const events: WorkbenchEvent[] = [];
  server.subscribe((event) => events.push(event));
  const raw = (method: string, params: unknown) =>
    server.handle({ id: "1", method, params } as never);
  try {
    await run({
      dir: fixture.projectDir,
      offers,
      events,
      raw,
      async call(method, params) {
        const response = (await raw(method, params)) as { result?: never; error?: unknown };
        if (response.error !== undefined) throw new Error(JSON.stringify(response.error));
        return response.result as never;
      },
    });
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
}

test("a suggested file is written only when the person accepts it, and a rejected one is kept", () =>
  withProject(async ({ dir, offers, call, raw, events }) => {
    const change = { type: "create" as const, content: "x = 1\n" };
    const { proposalId } = await offers.file({
      path: "analysis/sn_fit.py",
      change,
      why: "The fit.",
    });
    const file = join(dir, "analysis/sn_fit.py");
    assert.equal(existsSync(file), false);
    const [waits] = (await call("agent.suggestions", { ids: [proposalId, "P-none"] })).suggestions;
    assert.deepEqual(
      [waits?.status, waits?.path, waits?.rationale],
      ["pending", "analysis/sn_fit.py", "The fit."],
    );
    const unconfirmed = (await raw("agent.suggestion.decide", {
      proposalId,
      decision: "accept",
    })) as { error?: { code?: string } };
    assert.equal(unconfirmed.error?.code, "confirmation_required");
    const yes = { proposalId, decision: "accept" as const, confirmed: true };
    assert.equal((await call("agent.suggestion.decide", yes)).status, "accepted");
    assert.equal(await readFile(file, "utf8"), "x = 1\n");
    assert.ok(events.some((e) => e.event === "suggestions.changed"));
    assert.ok(events.some((e) => e.event === "files.changed"));

    const other = await offers.file({ path: "analysis/b.py", change, why: "Another." });
    const no = { proposalId: other.proposalId, decision: "reject" as const, confirmed: true };
    assert.equal((await call("agent.suggestion.decide", no)).status, "rejected");
    assert.equal(existsSync(join(dir, "analysis/b.py")), false);
    const kept = await call("agent.suggestions", { ids: [other.proposalId] });
    assert.equal(kept.suggestions[0]?.status, "rejected");
  }));

test("a change shows its lines; when the file moved it is out of date and writes nothing", () =>
  withProject(async ({ dir, offers, call }) => {
    const file = join(dir, "analysis/qc.py");
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, "import a\nrunout = cycles >= 1e7\nprint(1)\n");
    const { proposalId } = await offers.file({
      path: "analysis/qc.py",
      change: { type: "replace", quote: "1e7", prefix: "", suffix: "", replacement: "5e6" },
      why: "ASTM E739.",
    });
    const read = async () =>
      (await call("agent.suggestions", { ids: [proposalId] })).suggestions[0];
    assert.deepEqual((await read())?.lines, {
      above: "import a",
      before: "runout = cycles >= 1e7",
      after: "runout = cycles >= 5e6",
      unchanged: 1,
    });
    await writeFile(file, "import a\nrunout = cycles >= 1e7\nprint(2)\n");
    assert.equal((await read())?.inputsChanged, true);
    const yes = { proposalId, decision: "accept" as const, confirmed: true };
    assert.equal((await call("agent.suggestion.decide", yes)).status, "stale");
    assert.match(await readFile(file, "utf8"), /1e7\nprint\(2\)/);
  }));

test("a note is offered as a note of the agent; the application's folder and files with their own tool are refused", () =>
  withProject(async ({ offers, call }) => {
    const note = { title: "No fatigue limit", text: "49 sources searched.", tags: ["fatigue"] };
    const { proposalId } = await offers.note(note);
    const again = await offers.note(note);
    const found = (await call("agent.suggestions", { ids: [proposalId, again.proposalId] }))
      .suggestions;
    assert.deepEqual(found[0]?.note, { ...note, tags: [{ name: "fatigue", used: false }] });
    assert.equal(new Set(found.map((one) => one.path)).size, 2);
    await call("agent.suggestion.decide", { proposalId, decision: "accept", confirmed: true });
    const notes = (await call("notes.list", {})).notes;
    assert.equal(notes.find((one) => one.title === note.title)?.by, "agent");
    const change = { type: "create" as const, content: "x" };
    for (const path of [".kinquiria/x.json", ".git/config", "a.ipynb", "a.tex", "../out.txt"])
      await assert.rejects(offers.file({ path, change, why: "w" }), path);
  }));

test("what a call offers takes its place in the conversation, once; a blocked one does not", () => {
  const tool = (id: string, details: object) =>
    [
      { action: "event", event: { type: "tool_start", id, name: "file_suggest", input: {} } },
      {
        action: "event",
        event: {
          type: "tool_end",
          id,
          name: "file_suggest",
          result: { content: [], details },
          isError: false,
        },
      },
    ] as AgentScript["steps"];
  const script: AgentScript = {
    version: 1,
    steps: [
      { action: "prompt", text: "*" },
      ...tool("1", { status: "waiting", proposalId: "P-1" }),
      ...tool("2", { status: "waiting", proposalId: "P-1" }),
      ...tool("3", { status: "blocked", proposalId: "P-2" }),
      ...tool("4", { proposal: { id: "P-3" }, status: "pending" }),
    ],
  };
  return withProject(
    async ({ call, events }) => {
      const { sessionId } = await call("agent.session.create", { kind: "research" });
      await call("agent.prompt", { sessionId, text: "Go" });
      while (
        !events.some(
          (e) => e.event === "agent.state" && (e.data as { state?: string }).state === "idle",
        )
      )
        await new Promise((done) => setTimeout(done, 5));
      const { items } = await call("agent.transcript", { sessionId });
      assert.deepEqual(
        items.flatMap((item) => (item.kind === "suggestion" ? [item.proposalId] : [])),
        ["P-1", "P-3"],
      );
    },
    () => script,
  );
});
