import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fakeEngram } from "./fake-engram.js";
import type { Serve } from "./outside-door.js";
import { reachDoor } from "./outside-door.js";
import { createOutsideProgram } from "./outside-program.js";
import { createWorkbenchServer } from "./server.js";
import { type Harness, NOW, withHarness } from "./test-support.js";

interface Answer {
  readonly result?: {
    readonly tools?: { readonly name: string; readonly inputSchema: object }[];
    readonly content?: { readonly text: string }[];
    readonly isError?: boolean;
    readonly instructions?: string;
  };
  readonly error?: { readonly message: string };
}
/** Another program: it writes lines, and hears the answer to each. */
function program(connect: (hear: (line: string) => void) => (line: string) => void) {
  const waiting = new Map<number, (answer: Answer) => void>();
  let last = 0;
  const write = connect((line) => {
    const { id, ...answer } = JSON.parse(line) as Answer & { id: number };
    waiting.get(id)?.(answer);
  });
  const ask = (method: string, params: object = {}): Promise<Answer> => {
    const id = ++last;
    return new Promise((resolve) => {
      waiting.set(id, resolve);
      write(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    });
  };
  return {
    ask,
    tools: async () =>
      ((await ask("tools/list")).result?.tools ?? []).map(({ name }) => name).sort(),
    async use(name: string, params: object = {}) {
      const { result, error } = await ask("tools/call", { name, arguments: params });
      return {
        refused: result?.isError === true || error !== undefined,
        text: error?.message ?? result?.content?.[0]?.text ?? "",
      };
    },
  };
}
const served = (serve: Serve, client = "claude-code") =>
  program((hear) => {
    const peer = serve(hear, client);
    return (line) => peer.receive(line);
  });
const configOf = ({ fixture }: Harness) => dirname(fixture.registry);

test("nothing is given until the person opens the project, and then what they say and no more", () =>
  withHarness(async ({ call, server }) => {
    const claude = served(server.outside);
    assert.deepEqual(await claude.tools(), []);
    assert.match((await claude.ask("server/discover")).result?.instructions ?? "", /not opened/);
    await call("agent.outside.set", { does: "reads", hidden: [] });
    const reads = await claude.tools();
    assert.ok(reads.includes("library_search_across") && !reads.includes("note_suggest"));
    assert.equal((await claude.use("note_suggest", { title: "A", text: "B" })).refused, true);
    await call("agent.outside.set", { does: "suggests", hidden: [] });
    assert.ok((await claude.tools()).includes("note_suggest"));
    assert.ok(!(await claude.tools()).includes("execute_cell"));
    await call("agent.outside.set", { hidden: [] });
    assert.match((await claude.use("ledger_claims")).text, /not opened this project|Unknown tool/);
    assert.equal((await call("agent.outside.get", {})).does, undefined);
  }));

test("what it does is a conversation with its name, where a suggestion waits and nobody else writes", () =>
  withHarness(async ({ call, raw, server, events }) => {
    await call("agent.outside.set", { does: "suggests", hidden: [] });
    const claude = served(server.outside);
    const found = await claude.use("library_search_across", { query: "multigrid" });
    assert.match(found.text, /"page"|"text"/);
    assert.doesNotMatch(found.text, /"chunkId"|"regions"/);
    await claude.use("note_suggest", { title: "Multigrid", text: "It is used in the thesis." });
    const [session, ...more] = (await call("agent.sessions", {})).sessions;
    assert.ok(session !== undefined && more.length === 0);
    assert.deepEqual([session.title, session.outside], ["Claude Code", "Claude Code"]);
    const { items } = await call("agent.transcript", { sessionId: session.id });
    assert.deepEqual(
      items.map(({ kind }) => kind),
      ["tool", "suggestion"],
    );
    const refused = await raw("agent.prompt", { sessionId: session.id, text: "Go on" });
    assert.match(JSON.stringify(refused), /works here from its own window/);
    assert.deepEqual((await call("agent.outside.get", {})).last, {
      name: "Claude Code",
      at: NOW.toISOString(),
    });
    assert.ok(events.some(({ event }) => event === "agent.outside.changed"));
  }));

test("a library that is not shown is not searched, listed or read, and no folder can be pointed at", () =>
  withHarness(async ({ call, server, fixture }) => {
    await call("agent.outside.set", { does: "reads", hidden: ["lab-shared"] });
    const claude = served(server.outside);
    const search = await claude.use("library_search_across", { query: "fixture", limit: 50 });
    assert.match(search.text, /"libraryId":"thesis"/);
    assert.doesNotMatch(search.text, /lab-shared/);
    assert.doesNotMatch((await claude.use("library_sources")).text, /lab-shared/);
    const other = await claude.use("library_read", { library: "lab-shared", sourceId: "S-0001" });
    assert.deepEqual([other.refused, other.text], [true, "library must be one of: thesis"]);
    const away = await claude.use("workspace_search", { query: "a", workspace: "/" });
    assert.match(away.text, /workspace is not yours to say/);
    const root = await claude.use("library_sources", {
      libraryRoot: join(fixture.projectDir, ".."),
    });
    assert.equal(root.refused, true);
    const { result } = await claude.ask("tools/list");
    assert.doesNotMatch(
      JSON.stringify(result?.tools?.map(({ inputSchema }) => inputSchema)),
      /"(workspace|libraryRoot|registry|notesDir|proposalsRoot|ledgerRoot)":/,
    );
    const notes = await claude.use("workspace_search", { query: "a", notesDir: "/" });
    assert.match(notes.text, /notesDir is not yours to say/);
  }));

test("a library that is hidden says nothing by another way, and stays hidden when the project is closed and opened", () =>
  withHarness(async ({ call, server }) => {
    const claude = served(server.outside);
    const refs = async () => (await claude.use("reading_list")).text;
    for (const qualifiedRef of ["lab-shared:S-0001", "thesis:S-0001"])
      await call("reading.set", { qualifiedRef, state: "to_read" });
    await call("agent.outside.set", { does: "reads", hidden: [] });
    assert.match(await refs(), /lab-shared:/);
    await call("agent.outside.set", { does: "reads", hidden: ["lab-shared", "away"] });
    assert.doesNotMatch(await refs(), /lab-shared:/);
    assert.match(await refs(), /thesis:S-0001/);
    await call("agent.outside.set", { hidden: ["lab-shared"] });
    const { libraries } = await call("agent.outside.get", {});
    assert.deepEqual(
      libraries.filter(({ shown }) => !shown).map(({ id }) => id),
      ["lab-shared"],
    );
  }));

test("to run a script the person is asked each time, whatever they remembered for the agent of the application", () =>
  withHarness(async (h) => {
    const { call, server, fixture, events } = h;
    await writeFile(join(fixture.projectDir, "analysis", "fit.py"), "print(1)\n");
    const remembered = { kind: "edit", scope: "everywhere", grantedAt: NOW.toISOString() };
    await writeFile(
      join(configOf(h), "notebook-permissions.json"),
      JSON.stringify({ grants: [remembered] }),
    );
    assert.equal((await call("notebook.permissions.list", {})).permissions.length, 1);
    await call("agent.outside.set", { does: "works", hidden: [] });
    const claude = served(server.outside);
    const read = JSON.parse((await claude.use("script_read", { path: "analysis/fit.py" })).text);
    const edit = claude.use("script_edit", {
      path: "analysis/fit.py",
      baseRevision: read.revision,
      from: 1,
      to: 1,
      source: "print(2)",
    });
    const asked = await new Promise<{ sessionId: string; dialogId: string }>((resolve) => {
      const look = setInterval(() => {
        const dialog = events.find(({ event }) => event === "agent.dialog");
        if (dialog === undefined) return;
        clearInterval(look);
        resolve(dialog.data as { sessionId: string; dialogId: string });
      }, 10);
    });
    const { sessionId, dialogId } = asked;
    await call("agent.dialog.answer", { sessionId, dialogId, answer: false });
    await edit;
    assert.equal(
      await readFile(join(fixture.projectDir, "analysis", "fit.py"), "utf8"),
      "print(1)\n",
    );
  }));

test("the program finds the application by its door, and works with nobody in front while it is closed", () =>
  withHarness(async (h) => {
    const { call, fixture, server } = h;
    const configDir = configOf(h);
    await call("agent.outside.set", { does: "works", hidden: [] });
    let opened = 0;
    let closed = 0;
    let hear: (line: string) => void = () => {};
    const outside = createOutsideProgram({
      configDir,
      projectDir: fixture.projectDir,
      say: (line) => hear(line),
      async open() {
        opened++;
        const own = createWorkbenchServer({
          projectDir: fixture.projectDir,
          registry: fixture.registry,
          unattended: true,
          watch: false,
          env: {},
          memory: fakeEngram(),
        });
        return {
          outside: own.outside,
          async close() {
            closed++;
            await own.close();
          },
        };
      },
    });
    const codex = program((said) => {
      hear = said;
      return (line) => void outside.receive(line);
    });
    await codex.ask("initialize", { clientInfo: { name: "codex-mcp-client" } });
    assert.equal((await codex.use("ledger_claims")).refused, false);
    assert.equal(opened, 0, "the application answered");
    assert.equal((await call("agent.sessions", {})).sessions[0]?.title, "Codex");

    await server.close();
    // The other side of the socket hears of it a moment later.
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await codex.use("ledger_claims")).refused, false);
    assert.equal(opened, 1);
    const run = await codex.use("run_script", { path: "analysis/fit.py" });
    assert.match(run.text, /Ask them to open the project there/);

    const again = createWorkbenchServer({
      projectDir: fixture.projectDir,
      registry: fixture.registry,
      env: {},
      memory: fakeEngram(),
    });
    const door = async () => {
      for (let tries = 0; tries < 200; tries++) {
        const names = await readdir(join(configDir, "outside"));
        if (names.some((name) => name.endsWith(".door.json"))) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail("the door did not open");
    };
    await door();
    assert.equal((await codex.use("ledger_claims")).refused, false);
    assert.deepEqual([opened, closed], [1, 1], "the application took its place");
    await outside.close();
    await again.close();
    assert.equal(
      await reachDoor({
        configDir,
        projectDir: fixture.projectDir,
        client: undefined,
        line: () => {},
        closed: () => {},
      }),
      undefined,
      "a door that closed is not there",
    );
  }));

test("two programs with the application closed work through one server, and a call that was stopped keeps nobody waiting", () =>
  withHarness(async (h) => {
    const { call, fixture, server } = h;
    const configDir = configOf(h);
    await call("agent.outside.set", { does: "reads", hidden: [] });
    await server.close();
    let opened = 0;
    let closed = 0;
    const start = () => {
      let hear: (line: string) => void = () => {};
      const outside = createOutsideProgram({
        configDir,
        projectDir: fixture.projectDir,
        idleMs: 500,
        say: (line) => hear(line),
        async open() {
          opened++;
          const own = createWorkbenchServer({
            projectDir: fixture.projectDir,
            registry: fixture.registry,
            unattended: true,
            watch: false,
            env: {},
            memory: fakeEngram(),
          });
          return {
            outside: own.outside,
            outsideBusy: own.outsideBusy,
            async close() {
              closed++;
              await own.close();
            },
          };
        },
      });
      const speak = program((said) => {
        hear = said;
        return (line) => void outside.receive(line);
      });
      return { outside, ...speak };
    };
    const one = start();
    const two = start();
    // The words have the two signs at which the reader of lines of Node cuts, and a letter of several bytes.
    const query = "caf\u00e9\u2028flutter\u2029";
    const answers = await Promise.all([
      one.use("library_search_across", { query }),
      two.use("library_search_across", { query }),
    ]);
    assert.deepEqual(
      answers.map(({ refused }) => refused),
      [false, false],
    );
    assert.equal(opened, 1);
    await new Promise((resolve) => setTimeout(resolve, 700));
    assert.equal(closed, 0, "the other program is still there");
    await two.outside.close();
    await one.outside.close();

    const alone = start();
    void alone.outside.receive(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 900,
        method: "tools/call",
        params: { name: "library_search_across", arguments: { query } },
      }),
    );
    await alone.outside.receive(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/cancelled",
        params: { requestId: 900 },
      }),
    );
    for (let tries = 0; closed < 2 && tries < 200; tries++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(closed, 2, "it closed when nothing was left to answer");
    await alone.outside.close();
  }));

test("a project that cannot be opened says why, and the other program is not left with a failure", async () => {
  const dir = await mkdtemp(join(tmpdir(), "kq-outside-"));
  const said: string[] = [];
  const outside = createOutsideProgram({
    configDir: dir,
    projectDir: dir,
    say: (line) => said.push(line),
    open: () => Promise.reject(new Error("It needs to be migrated.")),
  });
  await outside.receive(
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-11-25" },
    }),
  );
  await outside.receive(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.match(said[0] ?? "", /"result".*needs to be migrated/);
  assert.deepEqual(JSON.parse(said[1] ?? "{}").result.tools, []);
  await outside.close();
  await rm(dir, { recursive: true, force: true });
});
