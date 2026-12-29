import assert from "node:assert/strict";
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
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { installFakeCluster } from "../test-fixtures/install-fake-cluster.mjs";
import { createFarRuns } from "./far-runs.js";
import type { PlaceRuns } from "./places/place-runs.js";
import { validateResult } from "./protocol.js";
import { sshService } from "./services/ssh.js";

const F = "f-1";
/** A cluster that answers here, and a study in it. `kind`: 0 with its queue, 1 as a computer with none. */
function rig(t: TestContext, { kind = 0, before = "" } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "kq-runs-")));
  const program = installFakeCluster(home);
  const study = join(home, "home", "joint");
  mkdirSync(join(study, "scripts"), { recursive: true });
  mkdirSync(join(study, "logs"));
  const service = sshService({ env: { PATH: process.env.PATH ?? "" }, home, program });
  const place = service.backends[kind]?.runs as PlaceRuns;
  const list = { has: true };
  const make = () =>
    createFarRuns({
      dir: join(home, "runs-here"),
      folder: () => ({
        id: F,
        computer: "campus",
        path: study,
        name: "joint",
        modules: [],
        before: "",
      }),
      has: () => list.has,
      head: async (_, path) => readFileSync(join(study, path), "latin1"),
      place: () => ({ runs: place, folder: join(home, "scratch", "kq"), before }),
      now: () => new Date(),
      changed: () => undefined,
      lineEveryMs: 100,
      queueEveryMs: 100,
    });
  const runs = make();
  t.after(() => {
    runs.close();
    rmSync(home, { recursive: true, force: true });
  });
  const write = (path: string, text: string) => writeFileSync(join(study, path), text);
  const state = (id: string) => runs.runs({ id: F }).runs.find((run) => run.id === id);
  const until = async (id: string, wanted: RegExp) => {
    for (let tries = 0; tries < 150; tries++) {
      const now = state(id);
      if (now !== undefined && wanted.test(now.state)) return now;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return assert.fail(`${id} is ${JSON.stringify(state(id))}`);
  };
  return { runs, list, make, home, study, write, until, state };
}
const BATCH = `#!/bin/bash
#SBATCH -J joint-mesh
#SBATCH -p cpu
#SBATCH -t 00:20:00
#SBATCH -o logs/%x-%j.out
echo "level \${LEVEL:-1} in $(basename "$PWD")"
`;

describe("what is run in a folder of another computer", {
  skip: process.platform !== "linux",
}, () => {
  it("offers the line of each kind of file, and then the last one of the person", async (t) => {
    const { runs, write } = rig(t);
    write("scripts/mesh.slurm", BATCH);
    write("scripts/joint.sh", "echo joint\n");
    write("scripts/batch.sh", BATCH);
    write("fit it.py", "print(1)\n");
    write("README.md", "# joint\n");
    const line = async (path: string) => (await runs.line({ id: F, path })).line;
    assert.equal(await line("scripts/mesh.slurm"), "sbatch scripts/mesh.slurm");
    assert.equal(await line("scripts/batch.sh"), "sbatch scripts/batch.sh");
    assert.equal(await line("scripts/joint.sh"), "bash scripts/joint.sh");
    assert.equal(await line("fit it.py"), "python3 'fit it.py'");
    assert.equal(await line("README.md"), undefined);
    await runs.run({ id: F, path: "scripts/joint.sh", line: "LEVEL=3 bash scripts/joint.sh" });
    assert.equal(await line("scripts/joint.sh"), "LEVEL=3 bash scripts/joint.sh");
  });

  it("gives a batch script to the queue as it is, from the folder, and says what it printed", async (t) => {
    const { runs, write, until, study } = rig(t);
    write("scripts/mesh.slurm", BATCH);
    const made = await runs.run({
      id: F,
      path: "scripts/mesh.slurm",
      line: "LEVEL=2 sbatch scripts/mesh.slurm",
    });
    assert.equal(made.runs.length, 1);
    const id = made.runs[0] ?? "";
    const run = await until(id, /finished/);
    assert.match(run.number ?? "", /^\d+$/);
    assert.deepEqual(validateResult("folders.runs", runs.runs({ id: F })), []);
    assert.equal(runs.printed({ run: id }).printed, "level 2 in joint\n");
    // Nothing is left in the folder of the person but what the script writes.
    assert.deepEqual(readdirSync(study).sort(), ["logs", "scripts"]);
    assert.equal(readFileSync(join(study, "scripts", "mesh.slurm"), "utf8"), BATCH);
  });

  it("follows each of the jobs that a line gives to the queue", async (t) => {
    const { runs, write, until } = rig(t);
    write("scripts/mesh.slurm", BATCH);
    const { runs: ids } = await runs.run({
      id: F,
      path: "scripts/mesh.slurm",
      line: "for l in 1 2 3; do LEVEL=$l sbatch scripts/mesh.slurm; done",
    });
    assert.equal(ids.length, 3);
    for (const id of ids) await until(id, /finished/);
    assert.deepEqual(ids.map((run) => runs.printed({ run }).printed).sort(), [
      "level 1 in joint\n",
      "level 2 in joint\n",
      "level 3 in joint\n",
    ]);
  });

  it("says what was run before a file only when it was one", async (t) => {
    const { runs, write, until } = rig(t);
    write("scripts/mesh.slurm", BATCH);
    const send = async (line: string) => {
      const made = await runs.run({ id: F, path: "scripts/mesh.slurm", line });
      for (const id of made.runs) await until(id, /finished/);
      return await Promise.all(made.runs.map((id) => runs.fresh(id)));
    };
    const whole = (time: number) => Math.floor(time / 1000) * 1000;
    const wait = () => new Promise((resolve) => setTimeout(resolve, 1100));
    const [one] = await send("LEVEL=1 sbatch scripts/mesh.slurm");
    await wait();
    const began = Date.now();
    await send("LEVEL=2 sbatch scripts/mesh.slurm");
    // Its file has the second in which it was sent, with no parts of it.
    assert.partialDeepStrictEqual(runs.before(F, whole(began), "a.csv"), {
      line: "LEVEL=2 sbatch scripts/mesh.slurm",
    });
    await wait();
    // All had ended: the last one.
    assert.partialDeepStrictEqual(runs.before(F, Date.now(), "a.csv"), {
      line: "LEVEL=2 sbatch scripts/mesh.slurm",
    });
    const together = Date.now();
    await send("for l in 3 4; do LEVEL=$l sbatch scripts/mesh.slurm; done");
    assert.deepEqual(runs.before(F, whole(together), "a.csv"), {});
    const number = one?.number ?? "";
    assert.partialDeepStrictEqual(runs.before(F, whole(together), `logs/mesh-${number}.out`), {
      number: number,
    });
  });

  it("shows what the queue said of one that it did not take", async (t) => {
    const { runs, write, until } = rig(t);
    write("scripts/mesh.slurm", BATCH);
    const { runs: ids } = await runs.run({
      id: F,
      path: "scripts/mesh.slurm",
      line: "sbatch -p closed scripts/mesh.slurm",
    });
    const run = await until(ids[0] ?? "", /failed/);
    assert.equal(run.exitCode, 1);
    assert.equal(run.number, undefined);
    assert.match(runs.printed({ run: run.id }).printed, /Invalid account or account\/partition/);
  });

  it("ends only the job it is asked about, and not one that has its number now", async (t) => {
    const { runs, write, until, home } = rig(t);
    write("scripts/mesh.slurm", `${BATCH}sleep 30\n`);
    writeFileSync(join(home, "hold"), "");
    const { runs: ids } = await runs.run({
      id: F,
      path: "scripts/mesh.slurm",
      line: "sbatch scripts/mesh.slurm",
    });
    const id = ids[0] ?? "";
    const waiting = await until(id, /waiting/);
    assert.equal(waiting.reason, "Priority");
    const job = join(home, "jobs", waiting.number ?? "");
    // The number is of another job now: it is not touched.
    writeFileSync(join(job, "name"), "of-another\n");
    await runs.stop({ run: id });
    assert.ok(!existsSync(join(home, "cancelled")));
    writeFileSync(join(job, "name"), "joint-mesh\n");
    await runs.ask({ id: F });
    await runs.stop({ run: id });
    assert.equal(readFileSync(join(home, "cancelled"), "utf8"), `${waiting.number}\n`);
    assert.equal((await until(id, /stopped/)).why, "cancelled");
    runs.forget({ run: id });
    assert.deepEqual(runs.runs({ id: F }).runs, []);
  });

  it("runs a program there after the lines before, and ends all that it started", async (t) => {
    const { runs, write, until, home } = rig(t, { kind: 1, before: "export JOINT=scarf" });
    write("scripts/joint.sh", 'echo "$JOINT"; sleep 60 & echo $! > child; wait\n');
    const { runs: ids } = await runs.run({
      id: F,
      path: "scripts/joint.sh",
      line: "bash scripts/joint.sh",
    });
    const id = ids[0] ?? "";
    assert.equal((await until(id, /running/)).number, undefined);
    await runs.ask({ id: F });
    assert.equal(runs.printed({ run: id }).printed, "scarf\n");
    const child = readFileSync(join(home, "home", "joint", "child"), "utf8").trim();
    assert.ok(existsSync(`/proc/${child}`));
    await assert.rejects(async () => runs.forget({ run: id }), /Stop it first/);
    await runs.stop({ run: id });
    await until(id, /stopped/);
    assert.ok(!existsSync(`/proc/${child}`));
  });

  it("says that the lines before failed, and what a script ended with", async (t) => {
    const { runs, write, until } = rig(t, { kind: 1, before: "module load nothing" });
    write("scripts/joint.sh", "exit 3\n");
    const ran = async (line: string) =>
      until((await runs.run({ id: F, path: "scripts/joint.sh", line })).runs[0] ?? "", /failed/);
    assert.equal((await ran("bash scripts/joint.sh")).why, "before");
    const other = rig(t, { kind: 1 });
    other.write("scripts/joint.sh", "exit 3\n");
    const { runs: ids } = await other.runs.run({
      id: F,
      path: "scripts/joint.sh",
      line: "bash scripts/joint.sh",
    });
    const run = await other.until(ids[0] ?? "", /failed/);
    assert.deepEqual([run.why, run.exitCode], ["script", 3]);
  });

  it("goes on when the computer does not answer and when the application is closed", async (t) => {
    const { runs, make, write, home, until } = rig(t, { kind: 1 });
    write("scripts/joint.sh", "sleep 3; echo done\n");
    const { runs: ids } = await runs.run({
      id: F,
      path: "scripts/joint.sh",
      line: "bash scripts/joint.sh",
    });
    writeFileSync(join(home, "down"), "");
    await runs.ask({ id: F });
    assert.match(JSON.stringify(runs.runs({ id: F }).silent), /timed out/);
    assert.equal(runs.runs({ id: F }).runs[0]?.state, "running");
    runs.close();
    rmSync(join(home, "down"));
    const later = make();
    t.after(() => later.close());
    later.resume();
    void until;
    for (let tries = 0; tries < 100; tries++) {
      if (later.runs({ id: F }).runs[0]?.state === "finished") break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(later.runs({ id: F }).runs[0]?.state, "finished");
    assert.equal(later.printed({ run: ids[0] ?? "" }).printed, "done\n");
  });

  it("is forgotten, and not asked about for ever, when its computer or its folder is taken out of the list", async (t) => {
    const { runs, list, write, until, state } = rig(t, { kind: 1 });
    write("scripts/long.sh", "sleep 30\n");
    const [first = ""] = (
      await runs.run({ id: F, path: "scripts/long.sh", line: "bash scripts/long.sh" })
    ).runs;
    const [second = ""] = (
      await runs.run({ id: F, path: "scripts/long.sh", line: "bash scripts/long.sh" })
    ).runs;
    await until(first, /running/);
    assert.throws(() => runs.forget({ run: first }), /Stop it first/);
    await runs.stop({ run: first });
    list.has = false;
    runs.forget({ run: first });
    assert.equal(state(first), undefined);
    list.has = true;
    await runs.stop({ run: second });
    runs.leave(F);
    assert.deepEqual(runs.runs({ id: F }).runs, []);
  });
});
