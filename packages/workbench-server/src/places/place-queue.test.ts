import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { installFakeCluster } from "../../test-fixtures/install-fake-cluster.mjs";
import { spaceOf } from "../far-script.js";
import { withHarness } from "../test-support.js";
import { slurmDesk } from "./slurm-desk.js";

type Harness = Parameters<Parameters<typeof withHarness>[0]>[0];
const NAME = "campus-cluster";

async function withCluster(work: (h: Harness, cluster: string, study: string) => Promise<void>) {
  const own = await mkdtemp(join(tmpdir(), "kq-queue-"));
  const cluster = join(own, "cluster");
  const env = {
    PATH: process.env.PATH,
    HOME: join(own, "home"),
    KINQUIRIA_HOME: join(own, "settings"),
    KINQUIRIA_SSH: installFakeCluster(cluster),
  };
  const study = join(cluster, "scratch", "joint");
  await mkdir(join(study, "logs"), { recursive: true });
  writeFileSync(
    join(study, "mesh.slurm"),
    '#!/bin/bash\n#SBATCH -J joint-mesh\n#SBATCH -p cpu\n#SBATCH --time=02:00:00\n#SBATCH -o logs/%x-%j.out\necho "level ${LEVEL:-1}"\n',
  );
  try {
    await withHarness(
      async (h) => {
        await h.call("computers.add", {
          service: "ssh",
          name: NAME,
          folder: `${cluster}/scratch/kq`,
          before: "",
        });
        await work(h, cluster, study);
      },
      { env, now: () => new Date() },
    );
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
}
const again = async (h: Harness, folder: string, line = "sbatch mesh.slurm") =>
  (await h.call("computers.again", { name: NAME, folder, line })).numbers[0] as string;
const one = async (h: Harness, id: string) => {
  const { others, past } = await h.call("computers.ask", { name: NAME });
  return { waits: others.find((job) => job.id === id), ended: past.find((job) => job.id === id) };
};
async function ended(h: Harness, id: string) {
  for (let tries = 0; tries < 200; tries++) {
    const found = (await one(h, id)).ended;
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("it did not end");
}

// The stand-in cluster is of Linux, as the ones it stands for.
describe("the jobs of the account", { skip: process.platform !== "linux" }, () => {
  it("one that waits is held, changed, let go, and what it printed is read when it ends", async () => {
    await withCluster(async (h, cluster, study) => {
      writeFileSync(join(cluster, "hold"), "");
      const id = await again(h, study, "LEVEL=3 sbatch mesh.slurm");
      assert.equal((await one(h, id)).waits?.reason, "Priority");
      const manage = (does: "hold" | "release" | "change" | "stop", more: object = {}) =>
        h.call("computers.manage", { name: NAME, id, does, ...more });
      await manage("hold");
      assert.equal((await one(h, id)).waits?.reason, "JobHeldUser");
      await manage("change", { queue: "long", maxSeconds: 5400 });
      const changed = (await one(h, id)).waits;
      assert.deepEqual([changed?.queue, changed?.maxSeconds], ["long", 5400]);
      await assert.rejects(manage("change", { queue: "nowhere" }), /not a queue/);
      rmSync(join(cluster, "hold"));
      await manage("release");
      const done = await ended(h, id);
      assert.deepEqual([done.name, done.state], ["joint-mesh", "finished"]);
      const seen = await h.call("computers.queued", { name: NAME, id });
      assert.equal(seen.printed, "level 3\n");
      assert.deepEqual([seen.folder, seen.line, seen.cores], [study, "sbatch mesh.slurm", 2]);
      // When the queue has forgotten it, its script says where it printed.
      writeFileSync(join(cluster, "forgotten"), "");
      const later = await h.call("computers.queued", { name: NAME, id });
      assert.equal(later.printed, "level 3\n");
      assert.equal(later.script, join(study, "mesh.slurm"));
      assert.ok(!existsSync(join(cluster, "cancelled")));
    });
  });

  it("only the one that is named is ended, and one that is not there is refused", async () => {
    await withCluster(async (h, cluster) => {
      await h.call("computers.ask", { name: NAME });
      await h.call("computers.manage", { name: NAME, id: "11400002", does: "stop" });
      assert.equal(readFileSync(join(cluster, "cancelled"), "utf8"), "11400002\n");
      assert.equal((await one(h, "11400001")).waits?.state, "running");
      await assert.rejects(
        h.call("computers.manage", { name: NAME, id: "11400002", does: "stop" }),
        /not in the queue any more/,
      );
      // What the queue answers is said as it is.
      await assert.rejects(
        h.call("computers.manage", { name: NAME, id: "11400001", does: "hold" }),
        /not pending execution/,
      );
    });
  });

  it("a number that is another job now is not touched", async () => {
    await withCluster(async (h, cluster) => {
      await h.call("computers.ask", { name: NAME });
      writeFileSync(join(cluster, "jobs", "11400002", "name"), "another\n");
      await assert.rejects(
        h.call("computers.manage", { name: NAME, id: "11400002", does: "stop" }),
        /another one/,
      );
      assert.ok(!existsSync(join(cluster, "cancelled")));
    });
  });

  it("what the queue does not take is said, and the free space comes with the answer", async () => {
    await withCluster(async (h, _cluster, study) => {
      await assert.rejects(again(h, study, "sbatch -p closed mesh.slurm"), /Invalid account/);
      const { computer, manages } = await h.call("computers.ask", { name: NAME });
      assert.ok((computer.space?.free ?? 0) > 0);
      assert.equal(manages, true);
    });
  });
});

describe("what is written to Slurm of a job", () => {
  it("names one job or some tasks of a list, and nothing else", () => {
    for (const id of ["12", "12_3", "12_[4-9,11]"]) assert.ok(slurmDesk.isId(id), id);
    for (const id of ["", "-u me", "12;ls", "12_[1-3%2]", "12_[1-3]'", "all", "12_[1,...]"])
      assert.throws(() => slurmDesk.act({ id, mark: "x" }, { does: "stop" }), id);
    assert.throws(() => slurmDesk.act({ id: "12", mark: "x" }, { does: "change", queue: "a b" }));
    assert.match(
      slurmDesk.act({ id: "12_[4-9]", mark: "x|it's" }, { does: "stop" }),
      /-j 12 [^\n]*'12_\[4-9\]\|x\|it'\\''s'; then\n {2}if said=\$\(scancel '12_\[4-9\]' 2>&1\)/,
    );
  });

  it("the tasks of a list that ended are told apart, and what goes on is not of the past", () => {
    const line = (...cells: string[]) => cells.join("@|@");
    const past = slurmDesk.readPast(
      [
        line("12_1", "COMPLETED", "0:0", "41", "cpu", "2026-12-29T00:10:00", "sweep"),
        line("12_2", "FAILED", "3:0", "2", "cpu", "2026-12-29T00:11:00", "sweep"),
        line("13", "CANCELLED by 10", "0:0", "7", "cpu,long", "2026-12-29T00:12:00", "a|b"),
        line("14", "RUNNING", "0:0", "7", "cpu", "Unknown", "on"),
      ],
      (text) => text,
    );
    assert.deepEqual(
      past.map(({ id, state, exitCode, name }) => [id, state, exitCode, name]),
      [
        ["13", "stopped", undefined, "a|b"],
        ["12_2", "failed", 3, "sweep"],
        ["12_1", "finished", undefined, "sweep"],
      ],
    );
  });
});

describe("the free space", () => {
  it("is the least of the disk and of what the account may use", () => {
    assert.deepEqual(spaceOf(["disk 1000 400", "account 500 450"]), {
      free: 50 * 1024,
      total: 500 * 1024,
      own: true,
    });
    // With no limit of its own, or more than the disk has, it is what the disk has.
    for (const account of ["account 0 450", "account 5000 1"])
      assert.deepEqual(spaceOf(["disk 1000 400", account]), {
        free: 400 * 1024,
        total: 1000 * 1024,
        own: false,
      });
    assert.equal(spaceOf([]), undefined);
  });

  it("the words of its scripts are what this cluster has, and a script begins with them", async () => {
    await withCluster(async (h, cluster, study) => {
      const { folder } = await h.call("folders.add", { computer: NAME, path: study });
      const { id } = folder;
      // Until a folder of there asks, nothing is known, and the scripts of the project ask nobody.
      assert.deepEqual(await h.call("folders.known", {}), { computers: [] });
      const { at, words } = await h.call("folders.words", { id });
      assert.deepEqual(
        [words?.mark, words?.first, words?.accounts],
        ["#SBATCH", "cpu", ["blades"]],
      );
      assert.deepEqual(
        words?.queues.map(({ name, longest }) => [name, longest]),
        [
          ["short", "00:20:00"],
          ["cpu", "4-00:00:00"],
          ["long", "31-00:00:00"],
          ["gpu", "4-00:00:00"],
        ],
      );
      assert.deepEqual(words?.cards, [{ queue: "gpu", write: "gpu:v100:1", most: 4 }]);
      await h.call("folders.prepare", { id, modules: ["openmpi/4.1.4"], before: "source env.sh" });
      // It does not answer now: the last that was known is used.
      writeFileSync(join(cluster, "down"), "");
      assert.deepEqual(await h.call("folders.known", {}), {
        computers: [{ computer: NAME, at, words, loaded: ["openmpi/4.1.4"] }],
      });
      assert.equal((await h.call("folders.words", { id })).at, at);
      await assert.rejects(h.call("folders.words", { id, again: true }), /timed out/);
      rmSync(join(cluster, "down"));
      await h.call("folders.create", { id, path: "my mesh.slurm", batch: true });
      assert.equal(
        readFileSync(join(study, "my mesh.slurm"), "utf8"),
        "#!/bin/bash\n#SBATCH --job-name=my-mesh\n#SBATCH --partition=cpu\n#SBATCH --time=01:00:00\n#SBATCH --ntasks=1\n#SBATCH --cpus-per-task=1\n#SBATCH --output=%x-%j.out\n\nmodule load openmpi/4.1.4\nsource env.sh\n\nsrun ",
      );
    });
  });
});
