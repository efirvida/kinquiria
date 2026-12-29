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
import { createFarAnalyses } from "./far-analyses-port.js";
import { createFarFolders } from "./far-folders.js";
import { createFarNotebooks } from "./far-notebooks.js";
import { insideOf } from "./folders-port.js";
import { emptyNotebook, type Notebook, serializeNotebook } from "./ipynb.js";
import type { Methods } from "./methods.js";
import { listArtifacts } from "./notebook-notes.js";
import { madeIn } from "./own-results.js";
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
      notes: { taken: () => new Set(["taken.md"]), tags: (tags) => [...tags] },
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
  const wrote: string[] = [];
  /** The tools of the agent for what is there. */
  const agent = () =>
    createFarAnalyses({
      folders,
      notebooks,
      inside: insideOf(folders),
      wrote: (_, path) => wrote.push(path),
    })(id);
  return { home, study, write, notebooks, make, id, ask, run, until, there, events, agent, wrote };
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

  it("is worked with by the agent in the same session, and keeps what it ran", async (t) => {
    const { study, run, ask, agent, wrote, events } = await rig(t, false);
    const path = "forces.ipynb";
    await run("c0");
    const { computer, notebooks, scripts } = agent();
    assert.equal(computer, "campus");
    const first = await notebooks.read(path);
    assert.equal(first.kernel.available, true);
    const { cellId = "", revision } = await notebooks.insertCell({
      path,
      baseRevision: first.revision,
      source: "x = 6\nprint(os.getcwd(), x * 7)",
      type: "code",
    });
    assert.notEqual(revision, first.revision);
    // The session has what the person ran in it before.
    const ran = await notebooks.run({ path, cellId });
    assert.deepEqual({ ...ran, runId: "" }, { runId: "", status: "ok", outputs: `${study} 42` });
    const { notebook } = await ask("notebook.read", { path });
    assert.match(JSON.stringify(notebook.cells[1]), /"origin":"agent".*42|42.*"origin":"agent"/);
    // The page that has it open hears of the new cell, and of what it printed.
    assert.equal(events.filter(({ event }) => event === "notebook.changed").length, 2);

    writeFileSync(join(study, "fit.py"), "a = 2\nprint(a + 1)\n");
    writeFileSync(join(study, "case.slurm"), "#SBATCH -t 5\n");
    const script = await scripts.run({ path: "fit.py" });
    assert.deepEqual({ ...script, runId: "" }, { runId: "", status: "ok", outputs: "3" });
    const { entries } = await ask("console.read", { console: "1" });
    assert.deepEqual([entries[0]?.by, entries[0]?.from, entries[0]?.to], ["agent", 1, 2]);
    const batch = await scripts.read("case.slurm");
    await scripts.save({
      path: "case.slurm",
      text: "#SBATCH -t 9\n",
      baseRevision: batch.revision,
    });
    assert.equal(readFileSync(join(study, "case.slurm"), "utf8"), "#SBATCH -t 9\n");
    assert.deepEqual(wrote, ["case.slurm"]);
    await assert.rejects(
      scripts.save({ path: "case.slurm", text: "", baseRevision: batch.revision }),
      /changed since it was read/,
    );
    await assert.rejects(scripts.run({ path: "case.slurm" }), /folders_run/);
    await assert.rejects(scripts.read(".ssh/id"), /begins with a dot/);
    await assert.rejects(notebooks.read(".kept/a.ipynb"), /begins with a dot/);
  });

  it("takes no place of the queue for the agent: the person starts the session", async (t) => {
    const { home, study, notebooks: all, id, ask, agent } = await rig(t, true);
    all.ask({ id, asks: ASKS });
    writeFileSync(join(study, "fit.py"), "print(1)\n");
    const { notebooks, scripts } = agent();
    const { kernel } = await notebooks.read("forces.ipynb");
    assert.equal(kernel.available, false);
    assert.match(kernel.reason ?? "", /The person starts it/);
    const answer = await notebooks.run({ path: "forces.ipynb", cellId: "c0" });
    assert.ok("status" in answer && answer.status === "kernel_unavailable");
    assert.match(scripts.unavailable() ?? "", /The person starts it/);
    // What a person types asks nothing of the queue either.
    const typed = { console: "1", source: "pri", cursor: 3 };
    assert.deepEqual((await ask("console.complete", typed)).completions, []);
    assert.equal((await ask("console.help", typed)).found, false);
    assert.equal(existsSync(join(home, "scratch", "kq")), false);
  });

  it("does not begin another session for a run of the agent that waited while the session ended", async (t) => {
    const { home, write, notebooks: all, id, ask, agent, until, there } = await rig(t, true);
    all.ask({ id, asks: ASKS });
    write(
      "forces.ipynb",
      notebookOf(
        "import os, signal, time\ntime.sleep(2)\nos.kill(os.getppid(), signal.SIGKILL)",
        "print('again')",
      ),
    );
    const path = "forces.ipynb";
    await ask("notebook.run", { path, cellId: "c0" });
    const { notebooks } = agent();
    for (let tries = 0; tries < 300 && !(await notebooks.read(path)).kernel.available; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    const answer = await notebooks.run({ path, cellId: "c1" });
    assert.ok("outputs" in answer && answer.status === "error", JSON.stringify(answer));
    assert.match(answer.outputs ?? "", /The person starts it/);
    await until(() => !existsSync(join(home, "scratch", "kq")) || there().length === 0, "another");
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

  it("keeps what came out there in the project with where it came from, and makes notes of it", async (t) => {
    const { home, study, write, ask, until, events } = await rig(t, false);
    const project = join(home, "here");
    const path = "forces.ipynb";
    const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    const draw = `from IPython.display import SVG, display\ndisplay(SVG('${SVG}'))`;
    // One of the project is called the same, and it is another.
    writeFileSync(join(project, path), serializeNotebook(notebookOf("z = 0")));
    // The editor writes what a cell printed when it ends.
    const ran = notebookOf("x = 1", draw);
    const output = { output_type: "display_data", metadata: {}, data: { "image/svg+xml": SVG } };
    write(path, {
      ...ran,
      cells: ran.cells.map((one, at) =>
        at === 1 ? { ...one, execution_count: 1, outputs: [output] } : one,
      ),
    } as Notebook);
    const cell = { path, cellIndex: 1, output: 0 };
    const before = await ask("notebook.artifacts", { path });
    assert.deepEqual(
      [before.artifacts.length, before.candidates.map(({ file }) => file)],
      [0, ["forces-cell-2-output-1.svg"]],
    );
    const { artifact } = await ask("notebook.keepOutput", cell);
    const kept = await ask("notebook.artifacts", { path });
    assert.deepEqual(
      [kept.artifacts.map(({ name }) => name), kept.candidates],
      [[artifact.name], []],
    );
    const [record] = listArtifacts(project);
    assert.ok(record !== undefined);
    assert.deepEqual(record.source, {
      there: { computer: "campus", folder: study, path },
      cellIndex: 1,
      cellId: "c1",
      output: 0,
      executionCount: 1,
    });
    assert.equal(record.data, undefined);
    assert.equal(madeIn(record.source), "forces.ipynb, cell 2, campus");

    const words = { title: "Taken", text: "It is flat.", tags: ["load"] };
    const read = (note: { path?: string }) => readFileSync(join(project, note.path ?? ""), "utf8");
    const figure = read(
      await ask("references.create", {
        from: "notebook",
        ...words,
        anchor: { notebook: path, cellIndex: 1, output: 0, artifact: artifact.name },
      }),
    );
    assert.match(figure, /From forces\.ipynb, cell 2, campus\./);
    assert.match(figure, /type: figure/);
    // It names no file as one of the project.
    assert.doesNotMatch(figure, /notebook: /);
    const code = read(
      await ask("references.create", {
        from: "notebook",
        ...words,
        anchor: { notebook: path, cellIndex: 0 },
      }),
    );
    assert.match(code, /type: note/);
    assert.match(code, /```python\nx = 1\n```/);
    await assert.rejects(
      ask("references.create", { from: "link", ...words, url: "https://example.org" } as never),
      /./,
    );

    writeFileSync(join(study, "draw.py"), draw);
    const started = await ask("scripts.run", { path: "draw.py", lines: { from: 1, to: 2 } });
    assert.ok("runId" in started);
    await until(
      () =>
        events.some(
          ({ event, data }) =>
            event === "console.entry" && (data.entry as { status: string }).status === "ok",
        ),
      "it did not end",
    );
    const plot = { console: "1", id: started.id, output: 0 };
    assert.equal((await ask("console.keepOutput", plot)).artifact.file, "draw-plot.svg");
    const note = read(await ask("references.create", { from: "console", ...plot, ...words }));
    assert.match(note, /!\[Taken\]\(.*draw-plot/);
    assert.doesNotMatch(note, /script: /);
    assert.deepEqual(listArtifacts(project).find(({ name }) => name === "draw-plot")?.source, {
      there: { computer: "campus", folder: study, path: "draw.py" },
      output: 0,
    });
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
