import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { type AgentScript, ScriptedDriver } from "@kinquiria/driver";
import { scriptAgent } from "./agent-setup.js";
import { createFixtureProject } from "./fixture.js";
import { createMapService } from "./map.js";
import { createMapSuggestions, freePlace } from "./map-suggestions.js";
import { createOriginals } from "./originals.js";
import { createSigner } from "./person.js";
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

/** What went by, for a test where the order counts. */
let passed = 0;
const later = (ms: number) => {
  passed += ms;
};

async function withProject(
  run: (h: {
    dir: string;
    offers: ReturnType<ReturnType<typeof createSuggestionsService>["portFor"]>;
    waitingFile: ReturnType<typeof createSuggestionsService>["waitingFile"];
    call<M extends MethodName>(m: M, p: Methods[M]["params"]): Promise<Methods[M]["result"]>;
    raw(method: string, params: unknown): Promise<unknown>;
    events: WorkbenchEvent[];
  }) => Promise<void>,
  script?: () => AgentScript,
) {
  passed = 0;
  const root = await mkdtemp(join(tmpdir(), "wb-suggest-"));
  const fixture = await createFixtureProject(root, { now: () => NOW });
  const maps = createMapService({
    projectDir: fixture.projectDir,
    sourceExists: () => true,
    changed: () => undefined,
  });
  const originals = createOriginals({
    projectDir: fixture.projectDir,
    now: () => NOW,
    changed: () => undefined,
  });
  const service = createSuggestionsService({
    originals,
    projectDir: fixture.projectDir,
    maps: createMapSuggestions({ map: maps, waiting: () => [] }),
    proposalsRoot: fixture.proposalsRoot,
    now: () => new Date(NOW.getTime() + passed),
    documents: { announce: () => undefined },
    signer: createSigner(() => "human:test"),
    changed: () => undefined,
    quotes: (session, path) =>
      session === "s7" && path === "answer.md"
        ? { points: 2, missing: [{ by: "Reviewer 1", point: 2 }] }
        : undefined,
  });
  const offers = service.portFor(() => "s7");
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
      waitingFile: service.waitingFile,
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

test("a change in original data is refused to the agent, and one that was waiting cannot be accepted", () =>
  withProject(async ({ dir, offers, call, raw }) => {
    writeFileSync(join(dir, "runs.csv"), "id,mass\na,1\n");
    const change = {
      type: "replace" as const,
      quote: "a,1",
      prefix: "",
      suffix: "",
      replacement: "a,2",
    };
    const { proposalId } = await offers.file({ path: "runs.csv", change, why: "A typing error." });
    await call("files.original", { path: "runs.csv", keep: true });
    await assert.rejects(
      async () => offers.file({ path: "./runs.csv", change, why: "Again." }),
      /original data.*new file/,
    );
    const answer = (await raw("agent.suggestion.decide", {
      proposalId,
      decision: "accept",
      confirmed: true,
    })) as { ok: boolean; error?: { message: string } };
    assert.equal(answer.ok, false);
    assert.match(String(answer.error?.message), /kept as it came/);
    assert.equal(readFileSync(join(dir, "runs.csv"), "utf8"), "id,mass\na,1\n");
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
    for (const path of [".kinquiria/x.json", ".git/config", "a.ipynb", "a.canvas", "../out.txt"])
      await assert.rejects(offers.file({ path, change, why: "w" }), path);
    // A new LaTeX file is a file like another; one that is there is changed beside its text.
    const { proposalId: slides } = await offers.file({ path: "a.tex", change, why: "w" });
    await call("agent.suggestion.decide", {
      proposalId: slides,
      decision: "accept",
      confirmed: true,
    });
    const edit = { type: "replace" as const, quote: "x", prefix: "", suffix: "", replacement: "y" };
    await assert.rejects(offers.file({ path: "a.tex", change: edit, why: "w" }), /its own tool/);
  }));

test("a new file says which points of the reviewers it does not quote, when it is asked to answer them", () =>
  withProject(async ({ offers, call }) => {
    const change = { type: "create", content: "> One." } as const;
    const answer = await offers.file({ path: "answer.md", change, why: "w" });
    const other = await offers.file({ path: "other.md", change, why: "w" });
    const ids = [answer.proposalId, other.proposalId];
    const { suggestions } = await call("agent.suggestions", { ids });
    const quotes = (path: string) => suggestions.find((one) => one.path === path)?.quotes;
    assert.deepEqual(quotes("answer.md"), {
      points: 2,
      missing: [{ by: "Reviewer 1", point: 2 }],
    });
    assert.equal(suggestions.length, 2);
    assert.equal(quotes("other.md"), undefined);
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

test("a suggested card finds a place that no card has", () => {
  const near = { x: 0, y: 0, width: 200, height: 100 };
  const first = freePlace([near], near);
  const second = freePlace([near, first], near);
  const apart = (a: typeof first, b: typeof first) =>
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  assert.ok(apart(first, near) && apart(second, near) && apart(first, second));
});

test("a card suggested for a map is on it only once the person accepts, joined where it was drawn", async () => {
  await withProject(async ({ dir, offers, call }) => {
    const map = "maps/early.canvas";
    const text = (id: string, x: number, words: string) => ({
      id,
      type: "text",
      x,
      y: 0,
      width: 200,
      height: 100,
      text: words,
    });
    await mkdir(join(dir, "maps"), { recursive: true });
    const write = JSON.stringify({
      nodes: [text("q", 0, "# Why do joints fail early?"), text("m", 400, "Miner ignores order")],
      edges: [],
      "x-app": 1,
    });
    await writeFile(join(dir, map), write);
    const card = {
      map,
      title: "Rainflow counting discards block order",
      text: "Cycle-block tests keep the sequence.",
      tags: [],
      why: "It answers the question of this map.",
      reference: "thesis:S-0001",
      page: 4,
    };
    // The agent names the card by its words; words that name none, or two, are refused with what there is.
    await assert.rejects(offers.card({ ...card, to: "crack growth" }), /q: Why do joints fail/);
    const { proposalId } = await offers.card({
      ...card,
      to: "why do joints fail",
      label: "answers",
    });
    const other = await offers.card({ ...card, title: "Another" });

    const { cards } = await call("map.suggestions", { path: map });
    const waiting = cards.find((one) => one.proposalId === proposalId);
    assert.equal(waiting?.to, "q");
    assert.equal(waiting?.page, 4);
    assert.equal(waiting?.why, card.why);
    assert.equal(await readFile(join(dir, map), "utf8"), write);

    const decide = { confirmed: true } as const;
    await call("agent.suggestion.decide", { ...decide, proposalId, decision: "accept" });
    const { canvas, embeds } = await call("map.read", { path: map });
    const made = canvas.nodes?.find(({ type }) => type === "file");
    assert.ok(made);
    assert.deepEqual(
      { x: made.x, y: made.y, width: made.width, height: made.height },
      waiting?.place,
    );
    const embed = embeds[made.id];
    assert.equal(embed?.kind === "note" && embed.title, card.title);
    assert.deepEqual(
      canvas.edges?.map(({ fromNode, toNode, label }) => [fromNode, toNode, label]),
      [[made.id, "q", "answers"]],
    );
    // What nobody here knows stays in the file.
    assert.equal((canvas as Record<string, unknown>)["x-app"], 1);

    await call("agent.suggestion.decide", {
      ...decide,
      proposalId: other.proposalId,
      decision: "reject",
    });
    assert.deepEqual(await call("map.suggestions", { path: map }), { path: map, cards: [] });
    assert.equal((await call("map.read", { path: map })).canvas.nodes?.length, 3);
  });
});

test("of several suggestions of one new file, the last one is what runs", () =>
  withProject(async ({ dir, offers, waitingFile }) => {
    const path = "analysis/interval.py";
    for (let at = 0; at < 8; at += 1) {
      later(1000);
      const change = { type: "create" as const, content: `print(${at})\n` };
      await offers.file({ path, change, why: "The interval." });
      assert.equal(waitingFile(path)?.text, `print(${at})\n`);
    }
    await waitingFile(path)?.accept();
    assert.equal(await readFile(join(dir, path), "utf8"), "print(7)\n");
  }));

test("a new file that waits is accepted by who runs it, and then waits no more", () =>
  withProject(async ({ dir, offers, waitingFile, call }) => {
    const path = "analysis/interval.py";
    const change = { type: "create" as const, content: "print(1)\n" };
    const { proposalId } = await offers.file({ path, change, why: "The interval." });
    assert.equal(waitingFile("analysis/other.py"), undefined);
    const waiting = waitingFile("./analysis/interval.py");
    assert.equal(waiting?.text, "print(1)\n");
    assert.equal(existsSync(join(dir, path)), false);
    await waiting?.accept();
    assert.equal(await readFile(join(dir, path), "utf8"), "print(1)\n");
    assert.equal(waitingFile(path), undefined);
    const [kept] = (await call("agent.suggestions", { ids: [proposalId] })).suggestions;
    assert.equal(kept?.status, "accepted");
  }));
