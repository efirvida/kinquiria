import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { installFakeCluster } from "../test-fixtures/install-fake-cluster.mjs";
import { createFarFolders } from "./far-folders.js";
import { createFarNotebooks } from "./far-notebooks.js";
import { emptyNotebook, type Notebook, serializeNotebook } from "./ipynb.js";
import type { Methods } from "./methods.js";
import type { PlaceFiles } from "./places/place-files.js";
import { validateEvent, validateResult } from "./protocol.js";
import { sshService } from "./services/ssh.js";

const python = process.env.KINQUIRIA_PYTHON ?? "python3";
const able =
  process.platform === "linux" &&
  spawnSync(python, ["-c", "import ipykernel, jupyter_client"]).status === 0;

const ASKS = { queue: "cpu", maxSeconds: 600, cores: 1, memoryGb: 2, gpus: 0 };
const notebookOf = (...sources: string[]): Notebook => {
  const empty = emptyNotebook("a");
  const cell = empty.cells[0];
  return {
    ...empty,
    cells: sources.map((source, at) => ({ ...cell, id: `c${at}`, source })),
  } as Notebook;
};

/** A study with a notebook on a computer that answers here: with a queue, or without. */
async function rig(t: TestContext, queued: boolean) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "kq-fnb-")));
  const program = installFakeCluster(home);
  const study = join(home, "home", "joint");
  mkdirSync(study, { recursive: true });
  const write = (name: string, notebook: Notebook) =>
    writeFileSync(join(study, name), serializeNotebook(notebook));
  write("forces.ipynb", notebookOf("import os\nprint(os.getcwd(), os.environ['LOADED'])"));
  const service = sshService({ env: { PATH: process.env.PATH ?? "" }, home, program });
  const backend = service.backends[queued ? 0 : 1];
  assert.ok(backend);
  const folders = createFarFolders({
    listFile: join(home, "here", "folders.json"),
    knownFile: join(home, "here", "known.json"),
    computers: () => ["campus"],
    open: backend.files as (name: string) => PlaceFiles,
    machineOf: () => undefined,
    gone: () => undefined,
    toolsOf: () => ({ modules: undefined, queue: undefined, before: "" }),
    now: () => new Date(),
  });
  const events: { event: string; data: Record<string, unknown> }[] = [];
  const make = () =>
    createFarNotebooks({
      projectDir: join(home, "here"),
      folders,
      place: () => ({
        place: backend.place,
        folder: join(home, "scratch", "kq"),
        before: `export PATH=${dirname(python)}:$PATH`,
        queued,
      }),
      asksFile: join(home, "here", "asks.json"),
      takenFile: join(home, "here", "taken.json"),
      ownDir: join(home, "here", "own"),
      limits: () => ({}),
      now: () => new Date(),
      told: (id, event, data) => {
        assert.deepEqual(validateEvent({ event: "folders.python", data: { id, event, data } }), []);
        assert.deepEqual(validateEvent({ event, data }), []);
        events.push({ event, data: data as Record<string, unknown> });
      },
      pausesMs: [50, 200],
    });
  const notebooks = make();
  const { folder } = await folders.add({ computer: "campus", path: study });
  folders.prepare({ id: folder.id, modules: [], before: "export LOADED=yes" });
  const { id } = folder;
  const ask = async <M extends Methods["folders.python"]["params"]["method"]>(
    method: M,
    params: Methods[M]["params"],
  ) => {
    const answer = await notebooks.python({ id, method, params });
    assert.deepEqual(validateResult(method, answer), []);
    return answer as Methods[M]["result"];
  };
  const until = async (is: () => boolean, what: string) => {
    for (let tries = 0; tries < 300 && !is(); tries++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(is(), what);
  };
  const run = async (cellId: string) => {
    const started = await ask("notebook.run", { path: "forces.ipynb", cellId });
    assert.ok("runId" in started, JSON.stringify(started));
    const { runId } = started;
    const ended = () =>
      events.find(({ event, data }) => event === "notebook.run.done" && data.runId === runId);
    await until(() => ended() !== undefined, "it did not end");
    return {
      status: ended()?.data.status,
      printed: events
        .filter(({ event, data }) => event === "notebook.output" && data.runId === runId)
        .map(({ data }) => (data.output as { text?: string }).text ?? JSON.stringify(data.output))
        .join(""),
    };
  };
  const there = () =>
    readdirSync(join(home, "scratch", "kq")).filter((one) => one.startsWith("J-"));
  t.after(async () => {
    notebooks.close();
    if (existsSync(join(home, "scratch", "kq")))
      await until(() => there().length === 0, "it did not give back what it took");
    folders.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { home, study, write, notebooks, make, id, ask, run, until, there, events };
}

describe("a notebook in a folder of another computer", { skip: !able }, () => {
  it("is read, run in its folder after its lines, and saved there", async (t) => {
    const { study, write, notebooks, id, ask, run } = await rig(t, false);
    assert.deepEqual(notebooks.session({ id }), { queued: false });
    const path = "forces.ipynb";
    const first = await ask("notebook.read", { path });
    assert.equal(first.kernel.available, true);
    assert.equal(first.kernel.computer, "campus");
    assert.deepEqual(await run("c0"), { status: "ok", printed: `${study} yes\n` });
    assert.equal((await ask("notebook.read", { path })).kernel.running, true);
    const next = notebookOf("x = 5", "print(x)");
    const { revision } = await ask("notebook.save", {
      path,
      notebook: next,
      baseRevision: first.revision,
    });
    assert.equal(readFileSync(join(study, path), "utf8"), serializeNotebook(next));
    await run("c0");
    assert.equal((await run("c1")).printed, "5\n");
    const { variables } = await ask("notebook.variables", { path });
    assert.ok(variables.some(({ name }) => name === "x"));
    // Somebody changed it there.
    write(path, notebookOf("y = 1"));
    await assert.rejects(
      ask("notebook.save", { path, notebook: next, baseRevision: revision }),
      /changed since it was read/,
    );
    await assert.rejects(ask("notebook.read", { path: "../forces.ipynb" }), /inside of the folder/);
    await assert.rejects(
      notebooks.python({ id, method: "notebook.read", params: { file: path } }),
      /params/,
    );
    assert.deepEqual(await ask("notebook.shutdown", { path }), { stopped: true });
  });

  it("runs lines of a script of there in its console, which keeps what they made", async (t) => {
    const { study, write, notebooks, id, ask, until, events } = await rig(t, false);
    const path = "forces.py";
    const lines = [
      "# %% read",
      "import os, sys",
      "x = 21",
      "# %% say",
      "",
      "print(os.getcwd(), sys.argv[0], x * 2)",
      "1 / 0",
    ];
    writeFileSync(join(study, path), lines.join("\n"));
    const inConsole = { console: "1" };
    assert.deepEqual((await ask("console.read", inConsole)).entries, []);
    const runLines = async (from: number, to: number) => {
      const started = await ask("scripts.run", { path, lines: { from, to } });
      assert.ok("runId" in started, JSON.stringify(started));
      const last = () =>
        events.findLast(
          ({ event, data }) =>
            event === "console.entry" && (data.entry as { id: string }).id === started.id,
        )?.data.entry as { status: string; outputs: { text?: string; ename?: string }[] };
      await until(() => last() !== undefined && last().status !== "running", "it did not end");
      return last();
    };
    assert.equal((await runLines(1, 3)).status, "ok");
    const said = await runLines(4, 7);
    assert.equal(said.status, "error");
    assert.equal(said.outputs[0]?.text, `${study} ${join(study, path)} 42\n`);
    assert.equal(said.outputs[1]?.ename, "ZeroDivisionError");
    const { entries, kernel } = await ask("console.read", inConsole);
    assert.deepEqual(
      entries.map(({ kind, from, to }) => [kind, from, to]),
      [
        ["lines", 1, 3],
        ["lines", 4, 7],
      ],
    );
    assert.equal(kernel.running, true);
    assert.equal(kernel.computer, "campus");
    assert.ok(events.some(({ event }) => event === "console.kernel"));
    // What is typed is in the same session, and a notebook has its own.
    await ask("console.run", { ...inConsole, source: "y = x" });
    await until(
      () => events.filter(({ event }) => event === "console.entry").length >= 6,
      "what was typed did not end",
    );
    const names = (await ask("console.variables", inConsole)).variables.map(({ name }) => name);
    assert.ok(names.includes("x") && names.includes("y"));
    write("forces.ipynb", notebookOf("x"));
    assert.deepEqual((await ask("notebook.variables", { path: "forces.ipynb" })).variables, []);
    await assert.rejects(ask("scripts.run", { path }), /only lines/);
    await assert.rejects(ask("scripts.run", { path: "../a.py", lines: { from: 1, to: 1 } }), /./);
    assert.deepEqual(await ask("console.shutdown", inConsole), { stopped: true });
    assert.equal(notebooks.session({ id }).queued, false);
  });

  it("asks first what it needs of the queue, and says that it waits", async (t) => {
    const { home, notebooks, id, ask, run, until, events } = await rig(t, true);
    const path = "forces.ipynb";
    const { kernel } = await ask("notebook.read", { path });
    assert.equal(kernel.available, false);
    assert.equal(kernel.asksFirst, true);
    assert.equal(
      "status" in (await ask("notebook.run", { path, cellId: "c0" })) && "kernel_unavailable",
      "kernel_unavailable",
    );
    notebooks.ask({ id, asks: ASKS });
    assert.deepEqual(notebooks.session({ id }), { queued: true, asks: ASKS });
    writeFileSync(join(home, "hold"), "");
    const running = run("c0");
    await until(() => events.some(({ event }) => event === "notebook.kernel"), "nothing was said");
    // It is there, and why it waits is not known yet.
    const waitsFor = async () => (await ask("notebook.read", { path })).kernel.waitsFor;
    assert.equal(await waitsFor(), "");
    for (let tries = 0; tries < 100 && (await waitsFor()) === ""; tries++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(await waitsFor(), "Priority");
    rmSync(join(home, "hold"));
    assert.equal((await running).status, "ok");
    assert.equal((await ask("notebook.read", { path })).kernel.waitsFor, undefined);
  });

  it("gives back what was left there when the application was closed at once", async (t) => {
    const { home, notebooks, make, id, run, there, until } = await rig(t, true);
    notebooks.ask({ id, asks: ASKS });
    await run("c0");
    const [left] = there();
    const taken = join(home, "here", "taken.json");
    const { sessions } = JSON.parse(readFileSync(taken, "utf8"));
    assert.equal(sessions[0].job.id, left);
    // Another start of the application, that knows of it only by what was written.
    make().resume();
    await until(() => there().length === 0, "it is still there");
    await until(() => JSON.parse(readFileSync(taken, "utf8")).sessions.length === 0, "not told");
    assert.equal(readFileSync(join(home, "cancelled"), "utf8"), `${sessions[0].number}\n`);
  });
});
