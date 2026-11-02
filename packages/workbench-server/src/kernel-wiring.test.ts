import assert from "node:assert/strict";
import childProcess, { type spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { describe, it, mock } from "node:test";
import { pythonKernelAvailability } from "./kernel.js";
import { withHarness } from "./test-support.js";

const availability = pythonKernelAvailability();
const NOTEBOOK = "analysis/kernel.ipynb";

/** A notebook of our own: the fixture's cells load data through pandas, which this test does not need. */
const notebook = (source: string) => ({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: {},
  cells: [
    { id: "run", cell_type: "code", execution_count: null, metadata: {}, outputs: [], source },
  ],
});

async function seed(projectDir: string, source: string): Promise<void> {
  await mkdir(join(projectDir, "analysis"), { recursive: true });
  await writeFile(join(projectDir, NOTEBOOK), JSON.stringify(notebook(source)));
}

type Harness = Parameters<Parameters<typeof withHarness>[0]>[0];

/** The event payloads this test reads; the contract validator checks the rest. */
interface CellEvent {
  readonly event: string;
  readonly data: {
    readonly runId?: string;
    readonly status?: string;
    readonly output?: { readonly output_type?: string; readonly text?: unknown };
  };
}
const cellEvents = (h: Harness): readonly CellEvent[] => h.events as unknown as CellEvent[];
/** The reason a run was refused, from the union the method returns. */
const refusalOf = (answer: unknown): string => {
  if (typeof answer === "object" && answer !== null && "reason" in answer)
    return String((answer as { reason: unknown }).reason);
  return "";
};
const statusOf = (answer: unknown): string =>
  typeof answer === "object" && answer !== null && "status" in answer
    ? String((answer as { status: unknown }).status)
    : "ran";

/** Run `body` with every child_process spawner replaced by a counter; returns how many were called. */
async function countingSpawns(body: () => Promise<void>): Promise<number> {
  const names = Object.keys(childProcess).filter(
    (name) =>
      /^(spawn|exec|fork)/.test(name) && typeof (childProcess as never)[name] === "function",
  );
  assert.ok(names.length >= 6, "the spawning functions were found");
  const table = childProcess as unknown as Record<string, typeof spawn>;
  const spies = names.map((name) =>
    mock.method(table, name, () => {
      throw new Error(`child_process.${name} called`);
    }),
  );
  syncBuiltinESMExports();
  try {
    await body();
  } finally {
    for (const spy of spies) spy.mock.restore();
    syncBuiltinESMExports();
  }
  return spies.reduce((total, spy) => total + spy.mock.callCount(), 0);
}

/** The run's events, once the server says the run ended. */
async function runCell(h: Harness, path = NOTEBOOK): Promise<string> {
  const { runId } = (await h.call("notebook.run", { path, cellId: "run" })) as {
    runId: string;
  };
  // A generous ceiling: a loaded machine must never fail a test merely by being slow.
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const events = cellEvents(h);
    const done = events.find(
      (event) => event.event === "notebook.run.done" && event.data.runId === runId,
    );
    if (done !== undefined) {
      assert.equal(done.data.status, "ok");
      return events
        .filter((event) => event.event === "notebook.output" && event.data.runId === runId)
        .filter((event) => event.data.output?.output_type === "stream")
        .map((event) => String(event.data.output?.text ?? ""))
        .join("");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("the run did not finish");
}

describe("the server's opt-in python kernel", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  it("runs a cell and streams what it printed", () =>
    withHarness(
      async (h) => {
        await seed(h.fixture.projectDir, "print(6 * 7)");
        assert.equal(await runCell(h), "42\n");
      },
      { pythonKernel: {} },
    ));

  it("gives each notebook its own namespace", () =>
    withHarness(
      async (h) => {
        await seed(h.fixture.projectDir, "value = 20");
        const other = "analysis/other.ipynb";
        await writeFile(join(h.fixture.projectDir, other), JSON.stringify(notebook("value = 99")));
        assert.equal(await runCell(h), "");
        assert.equal(await runCell(h, other), "");
        // Same cell id, different notebooks: each reads the value its own notebook set.
        await seed(h.fixture.projectDir, "print(value)");
        await writeFile(
          join(h.fixture.projectDir, other),
          JSON.stringify(notebook("print(value)")),
        );
        assert.equal(await runCell(h), "20\n");
        assert.equal(await runCell(h, other), "99\n");
      },
      { pythonKernel: {} },
    ));

  it("keeps the namespace between two runs of the same notebook", () =>
    withHarness(
      async (h) => {
        await seed(h.fixture.projectDir, "value = 20");
        assert.equal(await runCell(h), "");
        await seed(h.fixture.projectDir, "print(value + 22)");
        assert.equal(await runCell(h), "42\n");
      },
      { pythonKernel: {} },
    ));
});

describe("the server without a usable python", () => {
  it("answers kernel_unavailable with the interpreter as the reason", () =>
    withHarness(
      async (h) => {
        await seed(h.fixture.projectDir, "print(1)");
        const answer = await h.call("notebook.run", { path: NOTEBOOK, cellId: "run" });
        assert.equal(statusOf(answer), "kernel_unavailable");
        assert.match(
          refusalOf(answer),
          /no usable Python interpreter at \/nonexistent\/python-not-here/,
        );
      },
      { pythonKernel: { python: "/nonexistent/python-not-here" } },
    ));

  it("read says the same real reason a run does", () =>
    withHarness(
      async (h) => {
        await seed(h.fixture.projectDir, "print(1)");
        const read = (await h.call("notebook.read", { path: NOTEBOOK })) as {
          kernel: { available: boolean; reason?: string };
        };
        assert.equal(read.kernel.available, false);
        assert.match(
          read.kernel.reason ?? "",
          /no usable Python interpreter at \/nonexistent\/python-not-here/,
        );
      },
      { pythonKernel: { python: "/nonexistent/python-not-here" } },
    ));

  it("still spawns nothing when no kernel is asked for", () =>
    withHarness(async (h) => {
      await seed(h.fixture.projectDir, "print(1)");
      let answer: unknown;
      const spawned = await countingSpawns(async () => {
        answer = await h.call("notebook.run", { path: NOTEBOOK, cellId: "run" });
      });
      assert.equal(statusOf(answer), "kernel_unavailable");
      assert.match(refusalOf(answer), /no managed environment/);
      assert.equal(spawned, 0, "no process was spawned");
    }));
});
