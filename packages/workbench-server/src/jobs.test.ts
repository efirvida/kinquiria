import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { layoutPath } from "@kinquiria/core";
import type { Job } from "./jobs-methods.js";
import { pythonKernelAvailability } from "./kernel.js";
import { createWorkbenchServer } from "./server.js";
import { withHarness } from "./test-support.js";

const availability = pythonKernelAvailability();
const python = { pythonKernel: { python: process.env.KINQUIRIA_PYTHON ?? "python3" } };
const SCRIPT = "analysis/long.py";
type Harness = Parameters<Parameters<typeof withHarness>[0]>[0];

async function write(h: Harness, path: string, text: string): Promise<void> {
  await mkdir(join(h.fixture.projectDir, "analysis"), { recursive: true });
  await writeFile(join(h.fixture.projectDir, path), text);
}
const start = async (h: Harness, more: object = {}): Promise<string> => {
  const answer = await h.call("jobs.start", {
    path: SCRIPT,
    name: "Long one",
    maxSeconds: 60,
    graceSeconds: 10,
    ...more,
  });
  assert.ok("id" in answer);
  return answer.id;
};
/** The job once `ready` says so. */
async function until(h: Harness, id: string, ready: (text: string, job: Job) => boolean) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const { job, outputs } = await h.call("jobs.read", { id });
    const text = outputs
      .map((output) => (output.output_type === "stream" ? [output.text].flat().join("") : ""))
      .join("");
    if (ready(text, job)) return { job, text };
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("the job did not get there");
}
const ended = (h: Harness, id: string) => until(h, id, (_text, job) => job.state !== "running");

describe("a job", { skip: availability.ok ? false : availability.reason }, () => {
  it("runs a script in a process of its own, and says what it wrote, printed and used", () =>
    withHarness(async (h) => {
      await write(h, SCRIPT, 'open("analysis/out.csv", "w").write("a,b\\n")\nprint("done")\n');
      const id = await start(h);
      const list = await h.call("tasks.list", {});
      assert.ok(list.tasks.some((task) => task.kind === "job" && task.id === id));
      const { job, text } = await ended(h, id);
      assert.equal(job.state, "finished");
      assert.equal(text, "done\n");
      assert.deepEqual(job.files, [{ path: "analysis/out.csv", bytes: 4 }]);
      assert.equal(job.endsBy, undefined);
      assert.ok((job.seconds ?? 0) > 0);
      // The record of the script has it, as a run from a clean start.
      const { runs } = await h.call("scripts.runs", { path: SCRIPT });
      assert.deepEqual(
        runs.map(({ job, clean }) => ({ job, clean })),
        [{ job: "Long one", clean: true }],
      );
      assert.ok(h.events.some((event) => event.event === "jobs.changed"));
    }, python));

  it("is interrupted when its time is over, and has time to save", () =>
    withHarness(async (h) => {
      await write(
        h,
        SCRIPT,
        'import time\ntry:\n    time.sleep(60)\nexcept KeyboardInterrupt:\n    time.sleep(0.2)\n    open("saved.txt", "w").write("half")\n',
      );
      const { job } = await ended(h, await start(h, { maxSeconds: 12 }));
      assert.equal(job.state, "limit");
      assert.deepEqual(job.files, [{ path: "saved.txt", bytes: 4 }]);
    }, python));

  it("ends at once when it is stopped before its process is there", () =>
    withHarness(async (h) => {
      await write(h, SCRIPT, "import time\ntime.sleep(60)\n");
      const id = await start(h, { graceSeconds: 60 });
      await h.call("jobs.stop", { id });
      const { job } = await ended(h, id);
      assert.equal(job.state, "stopped");
      assert.ok((job.seconds ?? 60) < 30);
    }, python));

  it("is ended when it does not stop in the time it has for it", () =>
    withHarness(async (h) => {
      await write(
        h,
        SCRIPT,
        'import time\nprint("on", flush=True)\nwhile True:\n    try:\n        time.sleep(1)\n    except KeyboardInterrupt:\n        pass\n',
      );
      const id = await start(h, { graceSeconds: 1 });
      await until(h, id, (text) => text.includes("on"));
      assert.deepEqual(await h.call("jobs.stop", { id }), {});
      const { job, text } = await ended(h, id);
      assert.equal(job.state, "stopped");
      assert.match(text, /on/);
    }, python));

  it("runs the code of a notebook up to a cell, and stops at the first that fails", () =>
    withHarness(async (h) => {
      const cell = (source: string, cell_type = "code") => ({
        id: `c${source.replace(/\W+/g, "")}`,
        cell_type,
        metadata: {},
        source,
        ...(cell_type === "code" ? { execution_count: null, outputs: [] } : {}),
      });
      const path = "analysis/long.ipynb";
      await write(
        h,
        path,
        JSON.stringify({
          nbformat: 4,
          nbformat_minor: 5,
          metadata: {},
          cells: [cell("x = 2"), cell("# Text", "markdown"), cell("print(x * 21)"), cell("1 / 0")],
        }),
      );
      const good = await ended(h, await start(h, { path, cells: 3 }));
      assert.deepEqual([good.job.state, good.job.cells, good.text], ["finished", 3, "42\n"]);
      const bad = await ended(h, await start(h, { path, cells: 4 }));
      assert.equal(bad.job.state, "failed");
      const { jobs } = await h.call("jobs.list", { path });
      assert.equal(jobs.length, 2);
      await h.call("jobs.forget", { id: bad.job.id });
      assert.equal((await h.call("jobs.list", { path })).jobs.length, 1);
    }, python));

  it("says the next time that the application was closed under it", () =>
    withHarness(async (h) => {
      await write(
        h,
        SCRIPT,
        'import time\nprint("on", flush=True)\ntry:\n    time.sleep(60)\nexcept KeyboardInterrupt:\n    open("saved.txt", "w").write("half")\n',
      );
      const id = await start(h);
      await until(h, id, (text) => text.includes("on"));
      await h.server.close();
      const file = join(layoutPath(h.fixture.projectDir, "jobs"), `${id}.json`);
      const kept = JSON.parse(await readFile(file, "utf8")) as { job: Job };
      assert.equal(kept.job.state, "closed");
      assert.deepEqual(kept.job.files, [{ path: "saved.txt", bytes: 4 }]);
      // One that had no time to write it is read the same way.
      await writeFile(file, JSON.stringify({ ...kept, job: { ...kept.job, state: "running" } }));
      const again = createWorkbenchServer({
        projectDir: h.fixture.projectDir,
        env: {},
        watch: false,
      });
      const answer = await again.handle({ id: "1", method: "jobs.list", params: { path: SCRIPT } });
      await again.close();
      assert.ok(answer.ok);
      const { jobs } = answer.result as { jobs: Job[] };
      assert.deepEqual(
        jobs.map(({ state }) => state),
        ["closed"],
      );
    }, python));
});
