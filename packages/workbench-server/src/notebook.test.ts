import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join, posix } from "node:path";
import { mock, test } from "node:test";
import { layoutRelative, parseNote } from "@kinquiria/core";
import { readProject } from "@kinquiria/harness";

const readFileText = (path: string) => readFileSync(path, "utf8");

import { createFixtureProject } from "./fixture.js";
import { type NbOutput, type Notebook, parseNotebook, serializeNotebook } from "./ipynb.js";
import { createNotebookService, type Kernel, type KernelHost } from "./notebook.js";
import {
  type MethodName,
  type Methods,
  validateEvent,
  validateParams,
  validateResult,
} from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import type { Harness } from "./test-support.js";
import { errorOf, NOW, withHarness } from "./test-support.js";

const NB = "analysis/coupons.ipynb";
const NO_KERNEL = "no managed environment or Jupyter server in this build";
const revisionOf = (text: string | Buffer) =>
  `sha256:${createHash("sha256").update(text).digest("hex")}`;
/** A kept file as a note, which lives in the notes folder, links to it. */
const fromNotes = (name: string) =>
  posix.relative(layoutRelative("notes"), layoutRelative("keptOutputs", name));

const abs = (h: { fixture: { projectDir: string } }, path: string) =>
  join(h.fixture.projectDir, path);
const read = (h: { fixture: { projectDir: string } }, path = NB) =>
  readFileSync(abs(h, path), "utf8");
type Event = { event: string; data: Record<string, unknown> };
const eventsOf = (h: Harness | { events: Event[] }, name: string) =>
  (h.events as Event[]).filter((e) => e.event === name);

const stdout = (text: string): NbOutput => ({ output_type: "stream", name: "stdout", text });
const failure: NbOutput = {
  output_type: "error",
  ename: "ValueError",
  evalue: "boom",
  traceback: ["Traceback", "ValueError: boom"],
};

/** A kernel that yields `outputs` and records every source it was given. */
function fakeKernel(outputs: readonly NbOutput[]): Kernel & { sources: string[] } {
  const sources: string[] = [];
  return {
    language: "python",
    sources,
    async *run(source) {
      sources.push(source);
      for (const output of outputs) {
        await new Promise((resolve) => setImmediate(resolve));
        yield output;
      }
    },
  };
}

/** A harness whose server has `kernel`, since `withHarness` makes one without. */
async function withKernel(
  kernel: Kernel,
  run: (h: {
    fixture: { projectDir: string };
    events: Event[];
    call<M extends MethodName>(m: M, p: Methods[M]["params"]): Promise<Methods[M]["result"]>;
    raw: Harness["raw"];
    until(predicate: () => boolean): Promise<void>;
  }) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-notebook-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
    watch: false,
    kernel,
  });
  const events: Event[] = [];
  server.subscribe((event) => events.push(event as Event));
  let counter = 0;
  const raw = (method: string, params: unknown) =>
    server.handle({ id: `k${++counter}`, method, params });
  const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
    assert.deepEqual(validateParams(method, params), [], `params of ${method}`);
    const response = await raw(method, params);
    assert.equal(response.ok, true, JSON.stringify(response));
    if (!response.ok) throw new Error("unreachable");
    assert.deepEqual(validateResult(method, response.result), [], `result of ${method}`);
    return response.result as Methods[M]["result"];
  };
  const until = async (predicate: () => boolean) => {
    for (let attempt = 0; attempt < 200 && !predicate(); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(predicate(), "condition not reached");
  };
  try {
    await run({ fixture, events, call, raw, until });
    for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test("list returns each .ipynb with its cell count, language and sha256 revision", () =>
  withHarness(async (h) => {
    await mkdir(abs(h, ".ipynb_checkpoints"), { recursive: true });
    await writeFile(abs(h, ".ipynb_checkpoints/coupons-checkpoint.ipynb"), "{}");
    await writeFile(abs(h, "notes.txt"), "not a notebook");
    assert.deepEqual((await h.call("notebook.list", {})).notebooks, [
      { path: NB, cells: 3, language: "python", revision: revisionOf(read(h)) },
    ]);
  }));

test("list says how many cells the agent wrote that nobody has run", () =>
  withHarness(async (h) => {
    const cell = (id: string, extra: object = {}) => ({
      cell_type: "code",
      id,
      metadata: { kinquiria: { origin: "agent" } },
      source: "x = 1",
      execution_count: null,
      outputs: [],
      ...extra,
    });
    await writeFile(
      abs(h, "agent.ipynb"),
      JSON.stringify({
        nbformat: 4,
        nbformat_minor: 5,
        metadata: {},
        cells: [cell("a"), cell("b", { execution_count: 3 }), cell("c", { metadata: {} })],
      }),
    );
    const { notebooks } = await h.call("notebook.list", {});
    assert.equal(notebooks.find((r) => r.path === "agent.ipynb")?.agentCells, 1);
    assert.equal(notebooks.find((r) => r.path === NB)?.agentCells, undefined);
  }));

test("list shows a notebook that is not valid, with the first problem, and does not drop it", () =>
  withHarness(async (h) => {
    await writeFile(abs(h, "bad.ipynb"), '{"nbformat":3,"metadata":{},"cells":[]}');
    await writeFile(abs(h, "worse.ipynb"), "{ nope");
    const { notebooks: rows } = await h.call("notebook.list", {});
    assert.match(rows.find((r) => r.path === "bad.ipynb")?.problem ?? "", /nbformat/);
    assert.equal(rows.find((r) => r.path === "bad.ipynb")?.cells, 0);
    assert.match(rows.find((r) => r.path === "worse.ipynb")?.problem ?? "", /not valid JSON/);
    assert.equal(rows.find((r) => r.path === NB)?.problem, undefined);
  }));

test("read returns the notebook as stored, its revision and that there is no kernel", () =>
  withHarness(async (h) => {
    const result = await h.call("notebook.read", { path: NB });
    assert.deepEqual(result.notebook, JSON.parse(read(h)));
    assert.equal(result.revision, revisionOf(read(h)));
    assert.deepEqual(result.kernel, { available: false, reason: NO_KERNEL });
  }));

test("read says which kernel is available when one is injected", () =>
  withKernel(fakeKernel([]), async (h) => {
    const result = await h.call("notebook.read", { path: NB });
    assert.deepEqual(result.kernel, { available: true, language: "python" });
  }));

test("read refuses what is not a notebook, is missing, outside the project or invalid", () =>
  withHarness(async (h) => {
    await writeFile(abs(h, "bad.ipynb"), "{}");
    await writeFile(abs(h, "notes.txt"), "x");
    const code = async (path: string) => errorOf(await h.raw("notebook.read", { path })).code;
    assert.equal(await code("notes.txt"), "rejected");
    assert.equal(await code("missing.ipynb"), "not_found");
    assert.equal(await code("../escape.ipynb"), "rejected");
    assert.equal(await code("bad.ipynb"), "rejected");
    assert.equal(await code("analysis"), "rejected");
  }));

test("save writes the notebook with unknown keys intact, announces it and leaves no temporary file", () =>
  withHarness(async (h) => {
    const before = await h.call("notebook.read", { path: NB });
    const edited = {
      ...before.notebook,
      "x-mine": { keep: true },
      cells: [...before.notebook.cells, { cell_type: "raw", id: "n1", metadata: {}, source: "k" }],
    } as Notebook;
    const { revision } = await h.call("notebook.save", {
      path: NB,
      notebook: edited,
      baseRevision: before.revision,
    });
    assert.equal(revision, revisionOf(read(h)));
    assert.deepEqual(JSON.parse(read(h)), edited);
    assert.deepEqual(readdirSync(abs(h, "analysis")), ["coupons.ipynb"]);
    assert.deepEqual(eventsOf(h, "notebook.changed"), [
      { event: "notebook.changed", data: { path: NB, revision } },
    ]);
    assert.equal((await h.call("notebook.read", { path: NB })).revision, revision);
  }));

test("save refuses a stale revision with conflict and data.revision, and writes nothing", () =>
  withHarness(async (h) => {
    const before = await h.call("notebook.read", { path: NB });
    const outside = serializeNotebook({ ...before.notebook, "x-outside": 1 });
    await writeFile(abs(h, NB), outside);
    const response = await h.raw("notebook.save", {
      path: NB,
      notebook: before.notebook,
      baseRevision: before.revision,
    });
    assert.equal(errorOf(response).code, "conflict");
    assert.deepEqual(!response.ok && response.error.data, { revision: revisionOf(outside) });
    assert.equal(read(h), outside);
    assert.deepEqual(eventsOf(h, "notebook.changed"), []);
  }));

test("save refuses an invalid notebook as invalid_params naming the problem, and writes nothing", () =>
  withHarness(async (h) => {
    const before = await h.call("notebook.read", { path: NB });
    const original = read(h);
    const bad = { ...before.notebook, cells: [{ cell_type: "code", source: "x" }] };
    const response = await h.raw("notebook.save", {
      path: NB,
      notebook: bad,
      baseRevision: before.revision,
    });
    assert.equal(errorOf(response).code, "invalid_params");
    assert.match(errorOf(response).message, /params\.notebook: cells\[0\]\.outputs: required/);
    assert.equal(read(h), original);
    // The check comes before the revision: a stale revision does not hide the invalid notebook.
    const stale = await h.raw("notebook.save", {
      path: NB,
      notebook: bad,
      baseRevision: "sha256:0",
    });
    assert.equal(errorOf(stale).code, "invalid_params");
    assert.equal(
      errorOf(
        await h.raw("notebook.save", {
          path: "notes.txt",
          notebook: before.notebook,
          baseRevision: "x",
        }),
      ).code,
      "rejected",
    );
  }));

test("save does not create a notebook and does not follow the path out of the project", () =>
  withHarness(async (h) => {
    const before = await h.call("notebook.read", { path: NB });
    for (const path of ["analysis/new.ipynb", "../out.ipynb"]) {
      const response = await h.raw("notebook.save", {
        path,
        notebook: before.notebook,
        baseRevision: before.revision,
      });
      assert.ok(["not_found", "rejected"].includes(errorOf(response).code), path);
    }
    assert.deepEqual(readdirSync(abs(h, "analysis")), ["coupons.ipynb"]);
  }));

test("create makes Untitled.ipynb with one empty code cell, announces it, and the next is Untitled-2", () =>
  withHarness(async (h) => {
    const first = await h.call("notebook.create", {});
    assert.equal(first.path, "analysis/Untitled.ipynb");
    assert.equal(first.revision, revisionOf(read(h, "analysis/Untitled.ipynb")));
    const notebook = parseNotebook(read(h, "analysis/Untitled.ipynb"));
    assert.equal(notebook.nbformat, 4);
    assert.equal(notebook.nbformat_minor, 5);
    assert.deepEqual(notebook.metadata, {
      kernelspec: { display_name: "Python 3", language: "python", name: "python3" },
      language_info: { name: "python" },
    });
    assert.equal(notebook.cells.length, 1);
    const [cell] = notebook.cells;
    assert.equal(cell?.cell_type, "code");
    assert.ok(typeof cell?.id === "string" && cell.id !== "");
    assert.equal(cell?.source, "");
    assert.deepEqual(cell && "outputs" in cell ? cell.outputs : undefined, []);
    assert.equal(cell && "execution_count" in cell ? cell.execution_count : undefined, null);
    assert.deepEqual(eventsOf(h, "notebook.changed"), [
      {
        event: "notebook.changed",
        data: { path: "analysis/Untitled.ipynb", revision: first.revision },
      },
    ]);
    const second = await h.call("notebook.create", {});
    assert.equal(second.path, "analysis/Untitled-2.ipynb");
    assert.equal((await h.call("notebook.read", { path: second.path })).revision, second.revision);
    const listed = (await h.call("notebook.list", {})).notebooks.map((row) => row.path);
    assert.deepEqual(listed, [
      "analysis/Untitled-2.ipynb",
      "analysis/Untitled.ipynb",
      "analysis/coupons.ipynb",
    ]);
  }));

test("create never overwrites a file that exists, and two at once make two files", () =>
  withHarness(async (h) => {
    await writeFile(abs(h, "analysis/Untitled.ipynb"), "mine");
    const both = await Promise.all([h.call("notebook.create", {}), h.call("notebook.create", {})]);
    assert.deepEqual(both.map((made) => made.path).sort(), [
      "analysis/Untitled-2.ipynb",
      "analysis/Untitled-3.ipynb",
    ]);
    assert.equal(read(h, "analysis/Untitled.ipynb"), "mine");
  }));

test(
  "create reports a file-system failure as a refusal and leaves nothing behind",
  { skip: process.platform === "win32" && "its folders have no mode" },
  () =>
    withHarness(async (h) => {
      const folder = abs(h, "analysis");
      await chmod(folder, 0o555);
      try {
        if (process.getuid?.() === 0) return;
        const error = errorOf(await h.raw("notebook.create", {}));
        assert.equal(error.code, "rejected");
        assert.equal(error.message, "the notebook could not be created");
      } finally {
        await chmod(folder, 0o755);
      }
      assert.equal(eventsOf(h, "notebook.changed").length, 0);
    }),
);

test("notebooks are found by type in any folder; a new one goes where the project's locations say, the folder made then", () =>
  withHarness(async (h) => {
    await mkdir(abs(h, "work/exp1"), { recursive: true });
    await writeFile(abs(h, "work/exp1/fit.ipynb"), serializeNotebook(parseNotebook(read(h))));
    const listed = async () => (await h.call("notebook.list", {})).notebooks.map((r) => r.path);
    assert.deepEqual(await listed(), [NB, "work/exp1/fit.ipynb"]);

    await writeFile(
      join(h.fixture.projectDir, layoutRelative("projectFile")),
      "schema: kinquiria.project/1\nproject:\n  title: P\nlocations:\n  notebooks:\n    path: runs/new\n",
    );
    const made = await h.call("notebook.create", {});
    assert.equal(made.path, "runs/new/Untitled.ipynb");
    assert.deepEqual(await listed(), [NB, "runs/new/Untitled.ipynb", "work/exp1/fit.ipynb"]);
  }));

test("an empty project lists nothing and has no folder but its own until something is created", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-notebook-empty-"));
  try {
    await mkdir(join(dir, layoutRelative("applicationFolder")), { recursive: true });
    const service = createNotebookService({
      projectDir: dir,
      changed: () => undefined,
      output: () => undefined,
      done: () => undefined,
    });
    assert.deepEqual(await service.list(), { notebooks: [] });
    assert.deepEqual(readdirSync(dir), [layoutRelative("applicationFolder")]);
    const made = await service.create({});
    assert.equal(made.path, "analysis/Untitled.ipynb");
    assert.deepEqual(
      readdirSync(dir).sort(),
      [layoutRelative("applicationFolder"), "analysis"].sort(),
    );
    // Made for a table, its first cell reads it from the project's folder, with the separator the file has.
    await writeFile(join(dir, "lives.csv"), "a;b\n1;2\n");
    const reading = await service.create({ data: "lives.csv" });
    assert.equal(reading.path, "analysis/lives.ipynb");
    assert.match(
      readFileSync(join(dir, reading.path), "utf8"),
      /pd\.read_csv\(\\"lives\.csv\\", sep=\\";\\"\)/,
    );
    await assert.rejects(service.create({ data: "gone.csv" }), /not found/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("run with no kernel answers kernel_unavailable and spawns nothing", () =>
  withHarness(async (h) => {
    const spawned = Object.keys(childProcess).filter(
      (name) =>
        /^(spawn|exec|fork)/.test(name) && typeof (childProcess as never)[name] === "function",
    );
    assert.ok(spawned.length >= 6, "the spawning functions were found");
    const spies = spawned.map((name) =>
      mock.method(childProcess as unknown as Record<string, () => never>, name, () => {
        throw new Error(`child_process.${name} called`);
      }),
    );
    try {
      const before = read(h);
      assert.deepEqual(await h.call("notebook.run", { path: NB, cellId: "load" }), {
        status: "kernel_unavailable",
        reason: NO_KERNEL,
      });
      assert.equal(read(h), before);
      assert.deepEqual(
        spies.filter((spy) => spy.mock.callCount() > 0).length,
        0,
        "nothing was spawned",
      );
    } finally {
      for (const spy of spies) spy.mock.restore();
    }
    assert.deepEqual(eventsOf(h, "notebook.output"), []);
    assert.deepEqual(eventsOf(h, "notebook.run.done"), []);
    // The module cannot spawn: it never imports child_process.
    for (const file of ["notebook.ts", "ipynb.ts"]) {
      const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(source, /child_process|node:worker_threads|spawn\(/, file);
    }
  }));

test("run with a kernel streams the outputs in order, then done, and the file is not written", () =>
  withKernel(
    fakeKernel([
      stdout("one\n"),
      stdout("two\n"),
      {
        output_type: "execute_result",
        execution_count: 3,
        data: { "text/plain": "3" },
        metadata: {},
      },
    ]),
    async (h) => {
      const before = read(h);
      const { runId } = (await h.call("notebook.run", { path: NB, cellId: "load" })) as {
        runId: string;
      };
      assert.ok(runId.length > 0);
      await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
      const run = h.events.filter(
        (e) => e.event.startsWith("notebook.run") || e.event === "notebook.output",
      );
      assert.deepEqual(
        run.map((e) => e.event),
        ["notebook.output", "notebook.output", "notebook.output", "notebook.run.done"],
      );
      assert.deepEqual(
        run.slice(0, 3).map((e) => [e.data.runId, e.data.cellId]),
        [
          [runId, "load"],
          [runId, "load"],
          [runId, "load"],
        ],
      );
      assert.deepEqual(
        run.slice(0, 2).map((e) => (e.data.output as NbOutput & { text: string }).text),
        ["one\n", "two\n"],
      );
      assert.deepEqual(run[3]?.data, { runId, status: "ok" });
      assert.equal(read(h), before, "the file on disk is unchanged until notebook.save");
      assert.deepEqual(eventsOf(h, "notebook.changed"), []);
      // The view keeps the outputs by saving them.
      const doc = await h.call("notebook.read", { path: NB });
      const kept = {
        ...doc.notebook,
        cells: doc.notebook.cells.map((cell) =>
          cell.id === "load"
            ? { ...cell, outputs: run.slice(0, 3).map((e) => e.data.output) }
            : cell,
        ),
      } as Notebook;
      await h.call("notebook.save", { path: NB, notebook: kept, baseRevision: doc.revision });
      assert.notEqual(read(h), before);
      assert.equal(eventsOf(h, "notebook.changed").length, 1);
    },
  ));

test("run hands the kernel the cell's source, joined when it is an array", () => {
  const kernel = fakeKernel([]);
  return withKernel(kernel, async (h) => {
    await h.call("notebook.run", { path: NB, cellId: "load" });
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    const doc = await h.call("notebook.read", { path: NB });
    const cell = doc.notebook.cells.find((c) => c.id === "load");
    assert.deepEqual(kernel.sources, [
      Array.isArray(cell?.source) ? cell.source.join("") : cell?.source,
    ]);
  });
});

test("an error output comes through and the run ends with status error", () =>
  withKernel(fakeKernel([stdout("start\n"), failure]), async (h) => {
    const { runId } = (await h.call("notebook.run", { path: NB, cellId: "fit" })) as {
      runId: string;
    };
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    const outputs = eventsOf(h, "notebook.output").map((e) => e.data.output);
    assert.deepEqual(outputs, [stdout("start\n"), failure]);
    assert.deepEqual(eventsOf(h, "notebook.run.done")[0]?.data, { runId, status: "error" });
  }));

const files = {
  via: "python-audit-hook" as const,
  entries: [
    { path: "data/coupons.csv", role: "read" as const, bytes: 1200, mtime: "2026-12-18T09:00:00Z" },
    { path: "fit-params.json", role: "written" as const },
  ],
};

test("a run that ends carries the count and the use its kernel measured, and a cancelled one does not", () => {
  const report = { executionCount: 7, wallSeconds: 1.5, cpuSeconds: 1, peakRssKb: 2048, files };
  const kernel: Kernel = {
    language: "python",
    async *run(source, signal) {
      if (source.includes("WAIT"))
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      yield stdout("x\n");
    },
    lastRun: () => report,
  };
  return withKernel(kernel, async (h) => {
    const { runId } = (await h.call("notebook.run", { path: NB, cellId: "fit" })) as {
      runId: string;
    };
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    const done = eventsOf(h, "notebook.run.done")[0];
    assert.deepEqual(validateEvent(done as never), []);
    assert.deepEqual(done?.data, {
      runId,
      status: "ok",
      executionCount: 7,
      usage: { wallSeconds: 1.5, cpuSeconds: 1, peakRssKb: 2048 },
      files,
    });
  });
});

test("a failed run carries the files its kernel saw, and a kernel that does not observe files carries none", () => {
  const failing: Kernel = {
    language: "python",
    async *run() {
      yield { output_type: "error", ename: "FileNotFoundError", evalue: "x", traceback: [] };
    },
    lastRun: () => ({ wallSeconds: 0.4, cpuSeconds: 0.2, peakRssKb: 84_000, files }),
  };
  const blind: Kernel = {
    language: "python",
    async *run() {
      yield stdout("x\n");
    },
    lastRun: () => ({ wallSeconds: 0.1, cpuSeconds: 0.1, peakRssKb: 1 }),
  };
  return withKernel(failing, async (h) => {
    await h.call("notebook.run", { path: NB, cellId: "fit" });
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    const done = eventsOf(h, "notebook.run.done")[0];
    assert.deepEqual(validateEvent(done as never), []);
    assert.equal(done?.data.status, "error");
    assert.deepEqual(done?.data.files, files);
  }).then(() =>
    withKernel(blind, async (h) => {
      await h.call("notebook.run", { path: NB, cellId: "fit" });
      await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
      assert.equal("files" in (eventsOf(h, "notebook.run.done")[0]?.data ?? {}), false);
    }),
  );
});

test("cancel stops a run that is waiting on the kernel and ends it as cancelled", () => {
  const kernel: Kernel = {
    language: "python",
    async *run(_source, signal) {
      yield stdout("started\n");
      await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      yield stdout("never shown\n");
    },
  };
  return withKernel(kernel, async (h) => {
    const { runId } = (await h.call("notebook.run", { path: NB, cellId: "load" })) as {
      runId: string;
    };
    await h.until(() => eventsOf(h, "notebook.output").length === 1);
    await h.call("notebook.cancel", { runId });
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    assert.deepEqual(eventsOf(h, "notebook.run.done")[0]?.data, { runId, status: "cancelled" });
    assert.equal(eventsOf(h, "notebook.output").length, 1);
    // A finished run is gone: cancelling it again is not_found.
    assert.equal(errorOf(await h.raw("notebook.cancel", { runId })).code, "not_found");
  });
});

test("input(): the run announces the request, notebook.input answers it, and the answer reaches the kernel", () => {
  const answers: string[] = [];
  const kernel: Kernel = {
    language: "python",
    async *run(_source, _signal, hooks) {
      yield stdout("before\n");
      answers.push((await hooks?.input?.("name? ", false)) ?? "no hook");
      hooks?.clear?.(true);
      yield stdout("after\n");
    },
  };
  return withKernel(kernel, async (h) => {
    const { runId } = (await h.call("notebook.run", { path: NB, cellId: "load" })) as {
      runId: string;
    };
    await h.until(() => eventsOf(h, "notebook.input.request").length === 1);
    assert.deepEqual(eventsOf(h, "notebook.input.request")[0]?.data, {
      runId,
      cellId: "load",
      prompt: "name? ",
      password: false,
    });
    // Answered once; a second answer, or one for another run, is not_found.
    assert.equal(
      errorOf(await h.raw("notebook.input", { runId: "nope", value: "x" })).code,
      "not_found",
    );
    await h.call("notebook.input", { runId, value: "Ada" });
    assert.equal(
      errorOf(await h.raw("notebook.input", { runId, value: "again" })).code,
      "not_found",
    );
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    assert.deepEqual(answers, ["Ada"]);
    // Order on the wire: output, request, then (after the answer) clear, output, done.
    const wire = h.events
      .map((e) => e.event)
      .filter(
        (name) =>
          name.startsWith("notebook.output") ||
          name.startsWith("notebook.input") ||
          name === "notebook.run.done",
      );
    assert.deepEqual(wire, [
      "notebook.output",
      "notebook.input.request",
      "notebook.output.clear",
      "notebook.output",
      "notebook.run.done",
    ]);
    assert.deepEqual(eventsOf(h, "notebook.output.clear")[0]?.data, {
      runId,
      cellId: "load",
      wait: true,
    });
  });
});

test("cancelling a run that waits for input ends the wait and the run", () => {
  const kernel: Kernel = {
    language: "python",
    async *run(_source, signal, hooks) {
      yield stdout("asking\n");
      const answer = hooks?.input?.("?", false);
      await Promise.race([
        answer,
        new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true })),
      ]);
    },
  };
  return withKernel(kernel, async (h) => {
    const { runId } = (await h.call("notebook.run", { path: NB, cellId: "load" })) as {
      runId: string;
    };
    await h.until(() => eventsOf(h, "notebook.input.request").length === 1);
    await h.call("notebook.cancel", { runId });
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    assert.deepEqual(eventsOf(h, "notebook.run.done")[0]?.data, { runId, status: "cancelled" });
    // The wait is gone with the run: there is nothing left to answer.
    assert.equal(
      errorOf(await h.raw("notebook.input", { runId, value: "late" })).code,
      "not_found",
    );
  });
});

test("cancel ends a run whose kernel ignores the signal", () => {
  const kernel: Kernel = {
    language: "python",
    async *run() {
      yield stdout("a\n");
      await new Promise(() => undefined);
    },
  };
  return withKernel(kernel, async (h) => {
    const { runId } = (await h.call("notebook.run", { path: NB, cellId: "load" })) as {
      runId: string;
    };
    await h.until(() => eventsOf(h, "notebook.output").length === 1);
    await h.call("notebook.cancel", { runId });
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    assert.equal(eventsOf(h, "notebook.run.done")[0]?.data.status, "cancelled");
  });
});

test("a kernel that fails ends the run as error without echoing its message", () => {
  const kernel: Kernel = {
    language: "python",
    // biome-ignore lint/correctness/useYield: it fails before it yields anything
    async *run() {
      throw new Error("secret /home/someone/path");
    },
  };
  return withKernel(kernel, async (h) => {
    const { runId } = (await h.call("notebook.run", { path: NB, cellId: "load" })) as {
      runId: string;
    };
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    assert.deepEqual(eventsOf(h, "notebook.run.done")[0]?.data, { runId, status: "error" });
    assert.doesNotMatch(JSON.stringify(h.events), /secret/);
  });
});

test("an output that is not valid nbformat is not sent and ends the run as error", () =>
  withKernel(
    fakeKernel([stdout("fine\n"), { output_type: "html" } as never, stdout("late\n")]),
    async (h) => {
      await h.call("notebook.run", { path: NB, cellId: "load" });
      await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
      assert.deepEqual(
        eventsOf(h, "notebook.output").map((e) => e.data.output),
        [stdout("fine\n")],
      );
      assert.equal(eventsOf(h, "notebook.run.done")[0]?.data.status, "error");
    },
  ));

/** A notebook whose cells carry no ids, as nbformat before 4.5 and older files do. */
const PLAIN = "analysis/plain.ipynb";
const PLAIN_NOTEBOOK = {
  cells: [
    { cell_type: "markdown", metadata: {}, source: "# No ids here\n\nOlder than nbformat 4.5.\n" },
    {
      cell_type: "code",
      metadata: {},
      execution_count: null,
      outputs: [],
      source: "print('plain')\n",
    },
    { cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: "6 * 7" },
  ],
  metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" } },
  nbformat: 4,
  nbformat_minor: 4,
};

test("run by cellIndex runs a notebook whose cells have no ids, and the events name the index", () => {
  const kernel = fakeKernel([stdout("plain\n")]);
  return withKernel(kernel, async (h) => {
    await writeFile(abs(h, PLAIN), serializeNotebook(PLAIN_NOTEBOOK));
    const before = read(h, PLAIN);
    const { runId } = (await h.call("notebook.run", { path: PLAIN, cellIndex: 1 })) as {
      runId: string;
    };
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    assert.deepEqual(kernel.sources, ["print('plain')\n"]);
    // No id to report: the address is the index the caller passed, which it can pass again.
    assert.deepEqual(
      eventsOf(h, "notebook.output").map((e) => e.data),
      [{ runId, cellId: "1", output: stdout("plain\n") }],
    );
    assert.deepEqual(eventsOf(h, "notebook.run.done")[0]?.data, { runId, status: "ok" });
    assert.equal(read(h, PLAIN), before, "the file on disk is unchanged, ids are not invented");
    assert.deepEqual(eventsOf(h, "notebook.changed"), []);
  });
});

test("run by cellIndex on a cell that has an id reports the id, not the index", () =>
  withKernel(fakeKernel([stdout("one\n")]), async (h) => {
    const before = read(h);
    const { runId } = (await h.call("notebook.run", { path: NB, cellIndex: 1 })) as {
      runId: string;
    };
    await h.until(() => eventsOf(h, "notebook.run.done").length > 0);
    assert.deepEqual(
      eventsOf(h, "notebook.output").map((e) => e.data.cellId),
      ["load"],
    );
    assert.deepEqual(eventsOf(h, "notebook.run.done")[0]?.data, { runId, status: "ok" });
    assert.equal(read(h), before);
  }));

test("run by cellIndex refuses a markdown cell and names the count for an index past the end", () =>
  withKernel(fakeKernel([]), async (h) => {
    const markdown = errorOf(await h.raw("notebook.run", { path: NB, cellIndex: 0 }));
    assert.equal(markdown.code, "rejected");
    assert.equal(markdown.message, "not a code cell");
    for (const cellIndex of [3, 99]) {
      const past = errorOf(await h.raw("notebook.run", { path: NB, cellIndex }));
      assert.equal(past.code, "not_found", `index ${cellIndex}`);
      assert.equal(
        past.message,
        `no cell at index ${cellIndex}: the notebook has 3 cells`,
        `index ${cellIndex}`,
      );
    }
    assert.deepEqual(eventsOf(h, "notebook.run.done"), []);
  }));

test("run refuses both addresses at once and neither, with a message naming the problem", () =>
  withKernel(fakeKernel([]), async (h) => {
    const before = read(h);
    const both = errorOf(await h.raw("notebook.run", { path: NB, cellId: "load", cellIndex: 1 }));
    assert.equal(both.code, "invalid_params");
    assert.equal(both.message, "params: expected cellId or cellIndex, not both");
    const neither = errorOf(await h.raw("notebook.run", { path: NB }));
    assert.equal(neither.code, "invalid_params");
    assert.equal(neither.message, "params: expected cellId or cellIndex");
    assert.equal(read(h), before);
    assert.deepEqual(eventsOf(h, "notebook.output"), []);
    assert.deepEqual(eventsOf(h, "notebook.run.done"), []);
  }));

test("run refuses a missing cell, a cell that is not code, and an unknown path or run", () =>
  withKernel(fakeKernel([]), async (h) => {
    const code = async (method: string, params: unknown) =>
      errorOf(await h.raw(method, params)).code;
    assert.equal(await code("notebook.run", { path: NB, cellId: "nope" }), "not_found");
    assert.equal(await code("notebook.run", { path: NB, cellId: "intro" }), "rejected");
    assert.equal(
      await code("notebook.run", { path: "missing.ipynb", cellId: "load" }),
      "not_found",
    );
    assert.equal(await code("notebook.cancel", { runId: "nope" }), "not_found");
    assert.deepEqual(eventsOf(h, "notebook.run.done"), []);
  }));

test("the fixture's notebook has a markdown cell, a stored table result and a stored error", () =>
  withHarness(async (h) => {
    const { notebook } = await h.call("notebook.read", { path: NB });
    assert.deepEqual(
      notebook.cells.map((c) => c.cell_type),
      ["markdown", "code", "code"],
    );
    const outputs = notebook.cells.flatMap((c) => (c.cell_type === "code" ? c.outputs : []));
    assert.deepEqual(
      outputs.map((o) => o.output_type),
      ["execute_result", "error"],
    );
    assert.match(read(h), /data\/coupons\.csv/);
    const csv = readFileSync(abs(h, "data/coupons.csv"), "utf8");
    assert.match(csv, /^coupon,/);
  }));

test("an outside edit of a .ipynb file sends notebook.changed once, a save is not repeated", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-notebook-watch-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
  });
  const events: { path: string; revision: string }[] = [];
  server.subscribe((event) => {
    if (event.event === "notebook.changed") events.push(event.data as (typeof events)[number]);
  });
  const wait = async (until: () => boolean) => {
    for (let attempt = 0; attempt < 100 && !until(); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 50));
  };
  try {
    const stored = JSON.parse(readFileSync(join(fixture.projectDir, NB), "utf8"));
    const outside = serializeNotebook({ ...stored, "x-outside": 1 });
    await writeFile(join(fixture.projectDir, NB), outside);
    await wait(() => events.length > 0);
    assert.deepEqual(events, [{ path: NB, revision: revisionOf(outside) }]);
    const mine = serializeNotebook({ ...stored, "x-mine": 1 });
    const response = await server.handle({
      id: "s1",
      method: "notebook.save",
      params: { path: NB, notebook: JSON.parse(mine), baseRevision: revisionOf(outside) },
    });
    assert.ok(response.ok);
    // Deterministic: the watcher sees the files in the order they changed, so once it announces a
    // marker file written after the save, it has had its chance to repeat the save's revision.
    await writeFile(join(fixture.projectDir, "marker.ipynb"), serializeNotebook(stored));
    await wait(() => events.some((event) => event.path === "marker.ipynb"));
    events.splice(0, events.length, ...events.filter((event) => event.path === NB));
    assert.deepEqual(
      events.map((e) => e.revision),
      [revisionOf(outside), revisionOf(mine)],
    );
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

/** A host that makes one counting kernel per notebook and records what happened to it. */
function fakeHost() {
  const made: string[] = [];
  const kernels = new Map<string, Kernel>();
  const host: KernelHost & { made: string[]; disposed: number } = {
    language: "python",
    made,
    disposed: 0,
    kernelFor(path) {
      let kernel = kernels.get(path);
      if (kernel === undefined) {
        made.push(path);
        let runs = 0;
        kernel = {
          language: "python",
          async *run() {
            await new Promise((resolve) => setImmediate(resolve));
            yield stdout(`${path}:${++runs}\n`);
          },
        };
        kernels.set(path, kernel);
      }
      return kernel;
    },
    dispose() {
      host.disposed++;
    },
  };
  return host;
}

/** The notebook service on a fixture project, with its events collected. */
async function withService(
  extra: Partial<Parameters<typeof createNotebookService>[0]>,
  run: (ctx: {
    service: ReturnType<typeof createNotebookService>;
    dir: string;
    outputs: string[];
    ran(path: string): Promise<void>;
  }) => Promise<void>,
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "wb-notebook-svc-"));
  const fixture = await createFixtureProject(root, { now: () => NOW });
  const outputs: string[] = [];
  let done = 0;
  const service = createNotebookService({
    projectDir: fixture.projectDir,
    changed: () => undefined,
    output: (_run, _cell, output) => {
      if (output.output_type === "stream") outputs.push(String(output.text));
    },
    done: () => {
      done++;
    },
    ...extra,
  });
  const ran = async (path: string) => {
    const before = done;
    await service.run({ path, cellId: "load" });
    for (let attempt = 0; attempt < 400 && done === before; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(done, before + 1, "the run ended");
  };
  try {
    await run({ service, dir: fixture.projectDir, outputs, ran });
  } finally {
    service.close();
    await rm(root, { recursive: true, force: true });
  }
}

test("a kernel per notebook: made on its first run, kept for its next runs, never shared", () => {
  const host = fakeHost();
  return withService({ kernels: host }, async ({ dir, outputs, ran }) => {
    await copyFile(join(dir, NB), join(dir, "analysis/other.ipynb"));
    assert.deepEqual(host.made, [], "nothing is made before a run");
    await ran(NB);
    await ran(NB);
    await ran("analysis/other.ipynb");
    assert.deepEqual(host.made, [NB, "analysis/other.ipynb"]);
    assert.deepEqual(outputs, [`${NB}:1\n`, `${NB}:2\n`, "analysis/other.ipynb:1\n"]);
  });
});

test("restart asks the host to stop that notebook's kernel; a host that cannot, or no kernel, answers false", async () => {
  const host = fakeHost();
  const stopped: string[] = [];
  host.restart = (path) => {
    stopped.push(path);
    return host.made.includes(path);
  };
  await withService({ kernels: host }, async ({ service, ran }) => {
    assert.deepEqual(service.restart({ path: NB }), { restarted: false });
    await ran(NB);
    assert.deepEqual(service.restart({ path: NB }), { restarted: true });
    assert.deepEqual(stopped, [NB, NB]);
    assert.throws(() => service.restart({ path: "../outside.ipynb" }));
  });
  await withService({ kernels: fakeHost() }, async ({ service, ran }) => {
    await ran(NB);
    assert.deepEqual(service.restart({ path: NB }), { restarted: false });
  });
  await withService({}, async ({ service }) => {
    assert.deepEqual(service.restart({ path: NB }), { restarted: false });
  });
});

test("closing the service disposes every kernel it made, once", () => {
  const host = fakeHost();
  return withService({ kernels: host }, async ({ service, ran }) => {
    await ran(NB);
    service.close();
    assert.equal(host.disposed, 1);
  });
});

test("read reports the real reason there is no kernel, and the language when there is one", () =>
  withService(
    { kernelUnavailableReason: "no usable Python interpreter at /x" },
    async ({ service }) => {
      const answer = await service.read({ path: NB });
      assert.deepEqual(answer.kernel, {
        available: false,
        reason: "no usable Python interpreter at /x",
      });
      const run = await service.run({ path: NB, cellId: "load" });
      assert.deepEqual(run, {
        status: "kernel_unavailable",
        reason: "no usable Python interpreter at /x",
      });
    },
  ).then(() =>
    withService({ kernels: fakeHost() }, async ({ service }) => {
      assert.deepEqual((await service.read({ path: NB })).kernel, {
        available: true,
        language: "python",
        running: false,
      });
    }),
  ));

test(
  "list keeps an unreadable notebook with a problem, and does not read one over the size limit",
  {
    skip:
      process.platform === "win32"
        ? "its files have no mode"
        : process.getuid?.() === 0
          ? "root can read any file"
          : false,
  },
  () =>
    withService({}, async ({ service, dir }) => {
      await writeFile(join(dir, "locked.ipynb"), "{}");
      await chmod(join(dir, "locked.ipynb"), 0o000);
      try {
        const { notebooks: rows } = await service.list();
        assert.match(
          rows.find((r) => r.path === "locked.ipynb")?.problem ?? "",
          /permission denied/,
        );
        assert.equal(rows.find((r) => r.path === NB)?.problem, undefined);
      } finally {
        await chmod(join(dir, "locked.ipynb"), 0o600);
      }
    }),
);

test("list names a notebook over the size limit without reading it", () =>
  withService({}, async ({ service, dir }) => {
    await writeFile(join(dir, "huge.ipynb"), "");
    await truncate(join(dir, "huge.ipynb"), 33 * 1024 * 1024);
    const { notebooks: rows } = await service.list();
    const huge = rows.find((r) => r.path === "huge.ipynb");
    assert.equal(huge?.problem, "file too large");
    assert.equal(huge?.cells, 0);
    assert.ok(rows.some((r) => r.path === NB && r.problem === undefined));
  }));

test("notebooks are project files: outside the project, library roots and hidden folders are refused everywhere", () =>
  withService({ kernels: fakeHost() }, async ({ service, dir }) => {
    const library = await mkdtemp(join(tmpdir(), "wb-notebook-lib-"));
    const previous = process.env.KINQUIRIA_LIBRARY_ROOTS;
    process.env.KINQUIRIA_LIBRARY_ROOTS = library;
    try {
      await writeFile(join(library, "lib.ipynb"), await readFileText(join(dir, NB)));
      await mkdir(join(dir, ".hidden"), { recursive: true });
      await copyFile(join(dir, NB), join(dir, ".hidden/h.ipynb"));
      await mkdir(join(dir, "node_modules/pkg"), { recursive: true });
      await copyFile(join(dir, NB), join(dir, "node_modules/pkg/n.ipynb"));
      const doc = JSON.parse(await readFileText(join(dir, NB)));
      const refused = [
        join(library, "lib.ipynb"),
        "../escape.ipynb",
        ".hidden/h.ipynb",
        "analysis/../.hidden/h.ipynb",
        "node_modules/pkg/n.ipynb",
      ];
      await symlink(library, join(dir, "linked"));
      refused.push("linked/lib.ipynb");
      for (const path of refused) {
        const calls = {
          read: () => service.read({ path }),
          save: () => service.save({ path, notebook: doc, baseRevision: "sha256:x" }),
          run: () => service.run({ path, cellId: "load" }),
        };
        for (const [name, call] of Object.entries(calls))
          await assert.rejects(call(), (error: unknown) => {
            assert.equal((error as { code?: string }).code, "rejected", `${name} ${path}`);
            return true;
          });
      }
      // list agrees: none of them is shown.
      assert.deepEqual(
        (await service.list()).notebooks.map((r) => r.path),
        [NB],
      );
    } finally {
      if (previous === undefined) delete process.env.KINQUIRIA_LIBRARY_ROOTS;
      else process.env.KINQUIRIA_LIBRARY_ROOTS = previous;
      await rm(library, { recursive: true, force: true });
    }
  }));

test("the artifacts of a notebook: what is kept, and the figures and tables that could be", () =>
  withHarness(async (h) => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString("base64");
    const notebook = {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: {},
      cells: [
        { cell_type: "markdown", metadata: {}, source: ["# T"] },
        {
          cell_type: "code",
          id: "plot",
          metadata: {},
          execution_count: 3,
          source: ["plt.plot([1])"],
          outputs: [
            { output_type: "stream", name: "stdout", text: ["printed\n"] },
            {
              output_type: "display_data",
              metadata: {},
              data: { "image/png": png, "text/plain": ["<Figure>"] },
            },
            {
              output_type: "execute_result",
              execution_count: 3,
              metadata: {},
              data: {
                "text/html": ["<table><tr><th>a</th></tr><tr><td>1</td></tr></table>"],
                "text/plain": "a",
              },
            },
          ],
        },
      ],
    };
    await writeFile(abs(h, "analysis/figs.ipynb"), JSON.stringify(notebook));
    const before = await h.call("notebook.artifacts", { path: "analysis/figs.ipynb" });
    assert.deepEqual(before.artifacts, []);
    assert.deepEqual(
      before.candidates.map((c) => [c.cellIndex, c.output, c.file, c.kind]),
      [
        [1, 1, "figs-cell-2-output-2.png", "figure"],
        [1, 2, "figs-cell-2-output-3.csv", "table"],
      ],
      "a printed text is not offered, a figure and a table are",
    );
    const kept = await h.call("notebook.keepOutput", {
      path: "analysis/figs.ipynb",
      cellIndex: 1,
      output: 1,
      name: "S–N curve",
    });
    assert.equal(kept.artifact.file, "s-n-curve.png");
    assert.equal(kept.artifact.intact, true);
    assert.equal(kept.artifact.executionCount, 3);
    assert.equal(kept.artifact.cellId, "plot");
    assert.equal(readFileSync(abs(h, ".kinquiria/kept-outputs/files/s-n-curve.png")).length, 7);
    const after = await h.call("notebook.artifacts", { path: "analysis/figs.ipynb" });
    assert.deepEqual(
      after.artifacts.map((a) => a.name),
      ["s-n-curve"],
    );
    assert.deepEqual(
      after.candidates.map((c) => c.output),
      [2],
      "what is kept is no longer a candidate",
    );
    // Another notebook does not see them.
    assert.deepEqual((await h.call("notebook.artifacts", { path: NB })).artifacts, []);
    // A cell is added above: what was kept is of the same cell, which is at another place now.
    await writeFile(
      abs(h, "analysis/figs.ipynb"),
      JSON.stringify({
        ...notebook,
        cells: [
          {
            cell_type: "code",
            id: "new",
            metadata: {},
            execution_count: null,
            source: [],
            outputs: [],
          },
          ...notebook.cells,
        ],
      }),
    );
    const moved = await h.call("notebook.artifacts", { path: "analysis/figs.ipynb" });
    assert.deepEqual(
      moved.artifacts.map((a) => [a.name, a.cellIndex, a.output]),
      [["s-n-curve", 2, 1]],
    );
    assert.deepEqual(
      moved.candidates.map((c) => [c.cellIndex, c.output]),
      [[2, 2]],
      "what is kept is not offered again in the place the cell has now",
    );
    await writeFile(abs(h, "analysis/figs.ipynb"), JSON.stringify(notebook));
    // A file changed since it was kept says so.
    await writeFile(abs(h, ".kinquiria/kept-outputs/files/s-n-curve.png"), "edited");
    assert.equal(
      (await h.call("notebook.artifacts", { path: "analysis/figs.ipynb" })).artifacts[0]?.intact,
      false,
    );
    // A cell or an output that is not there is refused with where it looked.
    assert.equal(
      errorOf(
        await h.raw("notebook.keepOutput", {
          path: "analysis/figs.ipynb",
          cellIndex: 1,
          output: 9,
        }),
      ).code,
      "not_found",
    );
    assert.equal(
      errorOf(
        await h.raw("notebook.keepOutput", {
          path: "analysis/figs.ipynb",
          cellIndex: 7,
          output: 0,
        }),
      ).code,
      "not_found",
    );
  }));

test("a note made from an output names its notebook and cell, embeds the kept figure, and is not a claim", () =>
  withHarness(async (h) => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]).toString("base64");
    await writeFile(
      abs(h, "analysis/figs2.ipynb"),
      JSON.stringify({
        nbformat: 4,
        nbformat_minor: 5,
        metadata: {},
        cells: [
          {
            cell_type: "code",
            id: "c",
            metadata: {},
            execution_count: 1,
            source: ["x"],
            outputs: [{ output_type: "display_data", metadata: {}, data: { "image/png": png } }],
          },
        ],
      }),
    );
    const kept = await h.call("notebook.keepOutput", {
      path: "analysis/figs2.ipynb",
      cellIndex: 0,
      output: 0,
      name: "fig two",
    });
    const made = await h.call("references.create", {
      from: "notebook",
      title: "A figure of the fit",
      text: "It slopes down.",
      tags: ["fatigue"],
      anchor: {
        notebook: "analysis/figs2.ipynb",
        cellIndex: 0,
        output: 0,
        artifact: kept.artifact.name,
      },
    });
    assert.equal(made.path, layoutRelative("notes", "a-figure-of-the-fit.md"));
    const text = readFileSync(abs(h, made.path), "utf8");
    const parsed = parseNote(text);
    assert.ok("note" in parsed, JSON.stringify(parsed));
    const { reference } = parsed.note;
    assert.equal(reference.type, "figure");
    assert.equal(reference.title, "A figure of the fit");
    assert.deepEqual(reference.tags, ["fatigue"]);
    assert.equal(reference.origin.by, "person");
    assert.equal(reference.origin.from, "notebook");
    // Who answers for it and for which project: the same person id as the library's actions, and project.yaml's id.
    assert.equal(reference.origin.actor.id, `human:${userInfo().username}`);
    assert.equal(reference.origin.project, readProject(h.fixture.projectDir)?.project.id);
    assert.ok(reference.origin.project.length > 0);
    assert.deepEqual(
      { ...reference.anchor, hash: undefined },
      {
        artifact: ".kinquiria/kept-outputs/files/fig-two.png",
        hash: undefined,
        notebook: "analysis/figs2.ipynb",
        cell: "c",
        run: 1,
        output: 0,
      },
    );
    assert.ok(text.includes(`![A figure of the fit](${fromNotes("fig-two.png")})`), text);
    // A blank title is refused, by the schema or by the service, and nothing is written.
    assert.ok(
      ["invalid_params", "rejected"].includes(
        errorOf(
          await h.raw("references.create", {
            from: "notebook",
            title: "  ",
            text: "",
            tags: [],
          }),
        ).code,
      ),
    );
    assert.equal(
      errorOf(
        await h.raw("references.create", {
          from: "notebook",
          title: "T",
          text: "",
          tags: [],
          anchor: { notebook: "analysis/figs2.ipynb", cellIndex: 9 },
        }),
      ).code,
      "not_found",
    );
    assert.equal(
      errorOf(
        await h.raw("references.create", {
          from: "notebook",
          title: "T",
          text: "",
          tags: [],
          anchor: { notebook: "../escape.ipynb", cellIndex: 0 },
        }),
      ).code,
      "rejected",
    );
  }));
