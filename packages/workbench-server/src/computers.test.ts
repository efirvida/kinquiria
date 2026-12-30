import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { installFakeCluster } from "../test-fixtures/install-fake-cluster.mjs";
import { installFakeColab } from "../test-fixtures/install-fake-colab.mjs";
import { secondsOf } from "./batch-time.js";
import { saidByColab } from "./colab-place.js";
import { createComputers } from "./computers.js";
import type { FarJob } from "./computers-methods.js";
import type { Exec } from "./environments.js";
import { discardScript, partsOf } from "./far-script.js";
import { isHost, sshShell, sshWords, wrongIn } from "./remote-shell.js";
import { remoteServices } from "./services/registry.js";
import { endedOf, jobScript, queuesOf, stopScript } from "./slurm.js";
import { sshPlace } from "./ssh-place.js";
import { errorOf, withHarness } from "./test-support.js";

type Harness = Parameters<Parameters<typeof withHarness>[0]>[0];
const NAME = "campus-cluster";
const SCRIPT = "analysis/sweep.py";

/** An application with the stand-in cluster, already added; its settings and its cluster are of the test. */
async function withCluster(
  work: (h: Harness, cluster: string) => Promise<void>,
  added = true,
  environments: Parameters<typeof withHarness>[1] = {},
): Promise<void> {
  const own = await mkdtemp(join(tmpdir(), "kq-cluster-"));
  const cluster = join(own, "cluster");
  const env = {
    PATH: process.env.PATH,
    HOME: join(own, "home"),
    KINQUIRIA_HOME: join(own, "settings"),
    KINQUIRIA_SSH: installFakeCluster(cluster),
    KINQUIRIA_COLAB: installFakeColab(join(own, "colab")),
  };
  try {
    await withHarness(
      async (h) => {
        const project = h.fixture.projectDir;
        await mkdir(join(project, "analysis"), { recursive: true });
        await mkdir(join(project, "data"), { recursive: true });
        await writeFile(join(project, "data/coupons.csv"), "a,b\n1,2\n");
        if (added)
          await h.call("computers.add", {
            service: "ssh",
            name: NAME,
            folder: `${cluster}/scratch/kq`,
            before: "",
          });
        await work(h, cluster);
      },
      { env, now: () => new Date(), ...environments },
    );
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
}
const script = (h: Harness, text: string, path = SCRIPT) =>
  writeFile(join(h.fixture.projectDir, path), text);
const send = async (h: Harness, more: object = {}): Promise<string> => {
  const { id } = await h.call("computers.send", {
    computer: NAME,
    path: SCRIPT,
    name: "Fatigue sweep",
    queue: "cpu",
    maxSeconds: 3600,
    cores: 2,
    memoryGb: 4,
    gpus: 0,
    before: "",
    files: ["data/coupons.csv"],
    ...more,
  });
  return id;
};
/** Asks until the job says so. */
async function until(h: Harness, id: string, ready: (job: FarJob) => boolean, name = NAME) {
  const end = Date.now() + 20_000;
  for (;;) {
    await h.call("computers.ask", { name });
    const found = await h.call("computers.job", { id });
    if (ready(found.job)) return found;
    if (Date.now() > end) throw new Error(`it did not get there: ${JSON.stringify(found)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
const over = (job: FarJob) => !["sending", "waiting", "running"].includes(job.state);

describe("what is said to a cluster", () => {
  it("ends a job only by its number, and only while it has our name", () => {
    const text = stopScript("J-0123abcd", "123");
    assert.deepEqual(text.match(/scancel .*?(?= &&)/g), ["scancel 123"]);
    assert.match(text, /squeue -h -j 123 -o %j[^\n]*= 'kq-J-0123abcd'/);
    for (const wrong of ["", "123 456", "-u me", "12*", "1;ls"])
      assert.throws(() => stopScript("J-0123abcd", wrong));
  });
  it("takes only the name of a computer, never an option of ssh", () => {
    assert.ok(isHost("campus-cluster") && isHost("me@login.example.org"));
    for (const wrong of ["-oProxyCommand=x", "a b", "a;b", "me@-x", "", "$(x)"])
      assert.equal(isHost(wrong), false, wrong);
  });
  it("gives ssh each part of a connection as its own option", () => {
    const all = { host: "h.org", user: "me", port: 22, key: "/k/100%", through: "g@gate:2200" };
    assert.equal(wrongIn(all), undefined);
    assert.deepEqual(
      sshWords(all).join(" "),
      ["-p 22 -l me -i /k/100%% -o IdentitiesOnly=yes -J g@gate:2200 h.org"].join(""),
    );
    assert.deepEqual(sshWords({ host: "alias" }), ["alias"]);
  });
  it("writes a job that the queue never sends again on its own", () => {
    const text = jobScript({
      id: "J-0123abcd",
      folder: "/scratch/it's/J-0123abcd",
      queue: "cpu",
      maxSeconds: 90_000,
      cores: 4,
      memoryGb: 8,
      gpus: 1,
      before: "module load python",
      file: "analysis/a b.py",
      args: ["--x", "it's"],
      runsIn: "",
    });
    assert.match(text, /#SBATCH --time=1-01:00:00\n/);
    assert.match(text, /#SBATCH --no-requeue\n/);
    assert.match(text, /#SBATCH --gres=gpu:1\n/);
    assert.match(text, /'analysis\/a b\.py' '--x' 'it'\\''s'/);
  });
  it("reads the times of Slurm, and which queues the person has", () => {
    assert.deepEqual(
      ["20:00", "1:02:03", "4-00:00:00", "2-03", "infinite", "00:01.5"].map(secondsOf),
      [1200, 3723, 345_600, 183_600, undefined, 1],
    );
    const parts = partsOf(
      "hello\n@@kinquiria\n@@queues\na|up|infinite|gpu:v100:4|1/2/0/3|48|384000\nb|up|20:00|(null)|0/1/0/1|8|16000\n@@limits\na|4|24|4-00:00:00\n",
    );
    assert.ok(parts);
    assert.deepEqual(queuesOf(parts), [
      {
        name: "a",
        maxSeconds: 345_600,
        freeNodes: 2,
        cores: 48,
        memoryGb: 384,
        gpus: 4,
        mostRunning: 4,
        mostInAll: 24,
      },
    ]);
  });
  it("says that the memory was not enough when only the step says it", () => {
    const parts = partsOf(
      "@@kinquiria\n@@ended\n7|FAILED|1:0|41|00:40||x|y|n1|kq-J-0123abcd\n7.batch|OUT_OF_MEMORY|0:125|41|00:40|2097152K|||n1|batch\n",
    );
    assert.ok(parts);
    const seven = endedOf(parts).byNumber.get("7");
    assert.deepEqual([seven?.why, seven?.peakRssKb], ["memory", 2_097_152]);
  });
});

const linux = process.platform === "linux" ? false : "the stand-in cluster is of Linux";
const PLAIN = "plain";
/** The same stand-in, reached by a name that has no Slurm: its jobs are processes of here. */
const withPlain = (work: (h: Harness, folder: string) => Promise<void>) =>
  withCluster(async (h, cluster) => {
    const folder = `${cluster}/scratch/kq`;
    await h.call("computers.add", { service: "ssh", name: PLAIN, folder, before: "" });
    await work(h, folder);
  }, false);
const sendPlain = (h: Harness, more: object = {}) =>
  send(h, { computer: PLAIN, queue: "no-queue", cores: 1, ...more });
/** As somebody there would: nothing of it is left. */
const endSession = (pid = "") => execFileSync("pkill", ["-KILL", "-s", String(Number(pid))]);
const processOf = (folder: string, id: string) =>
  readFileSync(join(folder, id, "process"), "utf8").split(" ");

/** A pixi that makes environments, and packs that unpack themselves as those of `pixi-pack` do: Python is the one of here. */
function packingPixi() {
  const packed: string[] = [];
  const state = { breaks: false };
  const exec: Exec = async (_program, args, how) => {
    const done = { code: 0, stdout: "", stderr: "" };
    if (args[0] === "--version") return { ...done, stdout: "pixi 0.84.0" };
    if (args[0] === "init") {
      await mkdir(String(args.at(-1)), { recursive: true });
      await writeFile(join(String(args.at(-1)), "pixi.toml"), "[workspace]\n");
    } else if (args[0] === "add") {
      const root = dirname(String(args[args.indexOf("--manifest-path") + 1]));
      const bin = join(root, ".pixi", "envs", "default", "bin");
      await mkdir(bin, { recursive: true });
      await writeFile(join(bin, "python"), "");
      const address = "https://conda.anaconda.org/conda-forge/linux-64/numpy-2.5.5-py312_0.conda";
      await writeFile(
        join(root, "pixi.lock"),
        `version: 7\nenvironments:\n  default:\n    packages:\n      linux-64:\n      - conda: ${address}\npackages:\n- conda: ${address}\n  size: 3000\n- conda: ${address}x\n  size: 7\n`,
      );
    } else if (args[0] === "exec") {
      if (state.breaks) return { ...done, code: 1, stderr: "no wheel of mypackage" };
      packed.push(String(args[args.indexOf("--platform") + 1]));
      assert.ok(existsSync(join(String(how?.cwd), "pixi.lock")));
      await writeFile(
        String(args[args.indexOf("--output-file") + 1]),
        `at="\${@: -1}"; mkdir -p "$at/env/bin"; [ -d "$TMPDIR" ] || exit 1
printf '#!/bin/sh\nKQ_SENT=yes exec python3 "$@"\n' > "$at/env/bin/python"; chmod +x "$at/env/bin/python"
echo 'export CONDA_PREFIX=here' > "$at/activate.sh"\n`,
      );
    }
    return done;
  };
  return { packed, state, exec };
}

describe("the environment of the project, on another computer", { skip: linux }, () => {
  const withEnvironment = (
    work: (h: Harness, folder: string, pixi: ReturnType<typeof packingPixi>) => Promise<void>,
  ) => {
    const pixi = packingPixi();
    return withCluster(
      async (h, cluster) => {
        const folder = `${cluster}/scratch/kq`;
        await h.call("computers.add", { service: "ssh", name: PLAIN, folder, before: "" });
        await h.call("environments.create", {
          name: "fatigue-fe",
          packages: ["numpy"],
          makeDefault: true,
        });
        await script(
          h,
          "import os\nprint(os.environ.get('KQ_SENT'), os.environ.get('CONDA_PREFIX'))\n",
        );
        await work(h, folder, pixi);
      },
      false,
      {
        environments: {
          exec: pixi.exec,
          env: { KINQUIRIA_PIXI: process.execPath },
          home: tmpdir(),
          fetchJson: async () => ({}),
        },
      },
    );
  };
  const ended = ({ state }: FarJob) => ["finished", "failed", "unsent"].includes(state);

  it("goes there once, and every job after runs with it", () =>
    withEnvironment(async (h, folder, { packed }) => {
      const { environment } = await h.call("computers.inputs", { path: SCRIPT });
      assert.equal(environment?.name, "fatigue-fe");
      assert.equal(environment?.bytes, 12_003_000);
      const first = [
        await sendPlain(h, { environment: true }),
        await sendPlain(h, { environment: true }),
      ];
      for (const id of first) {
        const { job, printed } = await until(h, id, ended, PLAIN);
        assert.equal(job.state, "finished", printed);
        assert.match(printed, /^yes here$/m);
        assert.deepEqual(job.environment, { name: "fatigue-fe", lock: environment?.lock });
        assert.equal(job.step, undefined);
      }
      const later = await until(h, await sendPlain(h, { environment: true }), ended, PLAIN);
      assert.match(later.printed, /^yes here$/m);
      assert.equal(packed.length, 1);
      // One is left, made by one of the first two, and neither the pack nor what the other began.
      const [at = ""] = readdirSync(join(folder, "environments"));
      assert.deepEqual(readdirSync(join(folder, "environments", at)).length, 2);
      // Without it, a job runs with the Python of there.
      const without = await until(h, await sendPlain(h), ended, PLAIN);
      assert.match(without.printed, /^None None$/m);
    }));

  it("is deleted there when no job uses it, and is sent again when one needs it", () =>
    withEnvironment(async (h, folder, { packed }) => {
      await until(h, await sendPlain(h, { environment: true }), ended, PLAIN);
      const known = await h.call("computers.ask", { name: PLAIN });
      assert.ok((known.computer.environmentBytes ?? 0) > 0);
      await script(h, "import time\ntime.sleep(300)\n");
      const id = await sendPlain(h, { environment: true });
      await until(h, id, ({ state }) => state === "running", PLAIN);
      await assert.rejects(h.call("computers.drop", { name: PLAIN }), /uses one of them/);
      await h.call("computers.stop", { id });
      await until(h, id, ({ state }) => state === "stopped", PLAIN);
      await h.call("computers.drop", { name: PLAIN });
      assert.equal(existsSync(join(folder, "environments")), false);
      assert.ok(existsSync(join(folder, id)));
      assert.equal((await h.call("computers.read", { name: PLAIN })).computer.environmentBytes, 0);
      await script(h, "print('again')\n");
      const { job } = await until(h, await sendPlain(h, { environment: true }), ended, PLAIN);
      assert.equal(job.state, "finished");
      assert.equal(packed.length, 2);
    }));

  it("says why when it cannot be packed here, or made there", () =>
    withEnvironment(async (h, folder, { state }) => {
      state.breaks = true;
      const { job } = await until(h, await sendPlain(h, { environment: true }), ended, PLAIN);
      assert.deepEqual(
        [job.state, job.why, job.said],
        ["unsent", "environment", "no wheel of mypackage"],
      );
      state.breaks = false;
      await until(h, await sendPlain(h, { environment: true }), ended, PLAIN);
      const [at = ""] = readdirSync(join(folder, "environments"));
      rmSync(join(folder, "environments", at), { recursive: true });
      await mkdir(join(folder, "environments", at));
      await writeFile(join(folder, "environments", at, "pack.sh"), "echo no room; exit 1\n");
      const broken = await until(h, await sendPlain(h, { environment: true }), ended, PLAIN);
      assert.deepEqual([broken.job.state, broken.job.why], ["failed", "environment"]);
      assert.match(broken.printed, /no room/);
    }));
});

it("deletes there only what is named as the folder of a job", () => {
  assert.match(discardScript("J-0000000a", "/w/J-0000000a"), /rm -rf -- '\/w\/J-0000000a' /);
  for (const [id, folder] of [
    ["J-0000000a", "/w"],
    ["J-0000000a", "J-0000000a"],
    ["", "/w/"],
    ["../..", "/w/../.."],
  ] as const)
    assert.throws(() => discardScript(id, folder));
});

describe("a computer with no queue", { skip: linux }, () => {
  it("says what it has, and runs a script at once, measured and with the cores that were asked for", () =>
    withPlain(async (h, folder) => {
      const { found } = await h.call("computers.look", {
        service: "ssh",
        name: "The same",
        settings: { host: PLAIN },
      });
      assert.equal(found?.traits.runsOn, "machine");
      assert.ok((found?.cores ?? 0) > 0 && (found?.memoryGb ?? 0) > 0);
      await script(
        h,
        "import os\nprint(os.environ['OMP_NUM_THREADS'], open('data/coupons.csv').read())\nx = bytearray(60_000_000)\nopen('out.txt', 'w').write('made')\n",
      );
      const id = await sendPlain(h);
      const { job, printed } = await until(h, id, ({ state }) => state === "finished", PLAIN);
      assert.match(printed, /^1 a,b/);
      assert.ok((job.peakRssKb ?? 0) > 50_000, String(job.peakRssKb));
      assert.deepEqual(job.files, [{ path: "out.txt", bytes: 4 }]);
      await h.call("computers.bring", { id, paths: ["out.txt"] });
      assert.equal(await readFile(join(h.fixture.projectDir, "out.txt"), "utf8"), "made");
      assert.ok(existsSync(join(folder, id)));
      const kept = await sendPlain(h);
      await until(h, kept, ({ state }) => state === "finished", PLAIN);
      await h.call("computers.forget", { id, there: true });
      await h.call("computers.forget", { id: kept });
      assert.deepEqual(
        [existsSync(join(folder, id)), existsSync(join(folder, kept))],
        [false, true],
      );
      const about = await h.call("computers.ask", { name: PLAIN });
      assert.deepEqual(about.others, []);
      assert.equal(about.queues[0]?.name, "no-queue");
      assert.equal(typeof about.queues[0]?.freeMemoryGb, "number");
    }));

  it("ends all that a job started, and only that", () =>
    withPlain(async (h, folder) => {
      await script(
        h,
        "import subprocess, time\nsubprocess.Popen(['sleep', '300'])\nprint('up', flush=True)\ntime.sleep(300)\n",
      );
      const [id, other] = [await sendPlain(h), await sendPlain(h)];
      for (const one of [id, other]) await until(h, one, ({ state }) => state === "running", PLAIN);
      const [pid = "", began = ""] = processOf(folder, id);
      await h.call("computers.stop", { id });
      const { job } = await until(h, id, ({ state }) => state === "stopped", PLAIN);
      assert.equal(job.why, undefined);
      const left = readdirSync("/proc").filter((one) => {
        if (!/^\d+$/.test(one)) return false;
        try {
          return (
            readFileSync(`/proc/${one}/stat`, "utf8")
              .replace(/^.*\) /s, "")
              .split(" ")[3] === pid
          );
        } catch {
          return false;
        }
      });
      assert.deepEqual(left, []);
      assert.match(began, /^\d+$/);
      assert.equal((await h.call("computers.job", { id: other })).job.state, "running");
      await h.call("computers.stop", { id: other });
    }));

  it("does not take for running one that ended and that its parent has not taken yet", async () => {
    const own = await mkdtemp(join(tmpdir(), "kq-ended-"));
    // What `exec` puts in the place of the shell, before its child ends, never asks how it ended.
    const parent = spawn("sh", ["-c", "sleep 0.5 & echo $!; exec sleep 60"]);
    try {
      const [said] = (await once(parent.stdout, "data")) as [Buffer];
      const number = String(said).trim();
      const stat = () =>
        readFileSync(`/proc/${number}/stat`, "utf8")
          .replace(/^.*\) /s, "")
          .split(" ");
      while (stat()[0] !== "Z") await new Promise((done) => setTimeout(done, 10));
      const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
      await writeFile(join(own, "process"), `${number} ${stat()[19]} ${boot} 1\n`);
      const place = sshPlace(
        sshShell({
          env: { PATH: process.env.PATH ?? "", HOME: own },
          ssh: installFakeCluster(join(own, "cluster")),
        }),
      );
      const job = { id: "J-0000000a", number, maxSeconds: 60 } as FarJob;
      const none = new AbortController().signal;
      const answer = await place.ask(PLAIN, [{ job, folder: own }], new Date(), undefined, none);
      assert.deepEqual(answer.jobs, []);
    } finally {
      parent.kill();
      await rm(own, { recursive: true, force: true });
    }
  });

  it("does not end a process that has the number of ours and is another", () =>
    withPlain(async (h, folder) => {
      await script(h, "import time\ntime.sleep(300)\n");
      const id = await sendPlain(h);
      await until(h, id, ({ state }) => state === "running", PLAIN);
      const file = join(folder, id, "process");
      const was = readFileSync(file, "utf8");
      const [pid = "", began = "", ...rest] = was.split(" ");
      writeFileSync(file, [pid, `${began}1`, ...rest].join(" "));
      await h.call("computers.stop", { id });
      assert.ok(existsSync(`/proc/${pid}`));
      const { job } = await until(h, id, ({ state }) => state === "failed", PLAIN);
      assert.equal(job.why, "cancelled");
      endSession(pid);
    }));

  it("says why one failed: its script, the lines before, somebody there, or the computer that began again", () =>
    withPlain(async (h, folder) => {
      await script(h, "import sys\nsys.exit(3)\n");
      const bad = await sendPlain(h);
      const before = await sendPlain(h, { before: "false" });
      const { job } = await until(h, bad, ({ state }) => state === "failed", PLAIN);
      assert.deepEqual([job.why, job.exitCode], ["script", 3]);
      assert.equal(
        (await until(h, before, ({ state }) => state === "failed", PLAIN)).job.why,
        "before",
      );
      // What `timeout` ends with when the time is over.
      await script(h, "import sys\nsys.exit(124)\n");
      const late = await sendPlain(h);
      assert.equal(
        (await until(h, late, ({ state }) => state === "failed", PLAIN)).job.why,
        "time",
      );
      await script(h, "import time\ntime.sleep(300)\n");
      const [killed, restarted] = [await sendPlain(h), await sendPlain(h)];
      for (const one of [killed, restarted])
        await until(h, one, ({ state }) => state === "running", PLAIN);
      const again = join(folder, restarted, "process");
      const was = processOf(folder, restarted);
      writeFileSync(again, [was[0], was[1], "another-boot", was[3]].join(" "));
      endSession(processOf(folder, killed)[0]);
      endSession(was[0]);
      assert.equal(
        (await until(h, killed, ({ state }) => state === "failed", PLAIN)).job.why,
        "cancelled",
      );
      assert.equal(
        (await until(h, restarted, ({ state }) => state === "failed", PLAIN)).job.why,
        "node",
      );
    }));
});

describe("a cluster", { skip: linux }, () => {
  it("is added after it says what it has, and a refusal of ssh is said in its words", () =>
    withCluster(async (h, cluster) => {
      assert.deepEqual(await h.call("computers.look", { service: "ssh", name: NAME }), {
        needs: [],
        found: {
          traits: {
            runsOn: "queues",
            program: "Slurm",
            voice: "ssh",
            holder: "",
            takesEnvironment: true,
            about: "",
          },
          version: "23.11.1",
          folder: `${cluster}/scratch/kinquiria`,
          queues: 4,
        },
      });
      await assert.rejects(
        h.call("computers.look", { service: "ssh", name: "nokey" }),
        /ssh says: .*publickey/,
      );
      await assert.rejects(
        h.call("computers.look", { service: "ssh", name: "-oProxyCommand=touch x" }),
        /address of the server/,
      );
      await assert.rejects(
        h.call("computers.add", { service: "ssh", name: NAME, folder: "relative", before: "" }),
        /whole path/,
      );
      assert.deepEqual((await h.call("computers.list", {})).computers, []);
      // With its fields: the name is only what it is called here, and what is wrong is said of its field.
      const at = { host: NAME, user: "me", port: "2222" };
      const called = "The cluster of the centre";
      assert.equal(
        (await h.call("computers.look", { service: "ssh", name: called, settings: at })).found
          ?.queues,
        4,
      );
      for (const [settings, said] of [
        [{ host: "a b" }, /address of the server/],
        [{ host: NAME, user: "-l" }, /name of a user/],
        [{ host: NAME, port: "0" }, /from 1 to 65535/],
        [{ host: NAME, key: "~/not/there" }, /key ~\/not\/there is not there/],
        [{ host: NAME, through: "-x" }, /server to go through/],
      ] as const)
        await assert.rejects(
          h.call("computers.look", { service: "ssh", name: called, settings }),
          said,
        );
      const kept = { name: called, folder: `${cluster}/scratch/kq`, before: "" };
      await h.call("computers.add", { service: "ssh", ...kept, settings: at });
      assert.deepEqual((await h.call("computers.ask", { name: called })).computer.settings, at);
      await assert.rejects(
        h.call("computers.add", { service: "ssh", ...kept, settings: at }),
        /already/,
      );
      // Another way that does not connect is not kept.
      await assert.rejects(
        h.call("computers.change", { ...kept, settings: { host: "nokey" } }),
        /publickey/,
      );
      assert.deepEqual((await h.call("computers.ask", { name: called })).computer.settings, at);
      await h.call("computers.remove", { name: called });
      await h.call("computers.add", {
        service: "ssh",
        name: NAME,
        folder: `${cluster}/scratch/kq/`,
        before: "",
      });
      const about = await h.call("computers.ask", { name: NAME });
      assert.equal(about.computer.folder, `${cluster}/scratch/kq`);
      assert.deepEqual(
        about.others.map(({ name, state }) => [name, state]),
        [
          ["wake_fine_03", "running"],
          ["wake_fine_04", "waiting"],
        ],
      );
      const long = about.queues.find(({ name }) => name === "long");
      assert.deepEqual([long?.running, long?.inAll, long?.mostRunning], [1, 2, 3]);
      assert.equal(
        about.queues.some(({ name }) => name === "closed" || name === "old"),
        false,
      );
    }, false));

  it("runs a script with the files that were sent, and brings what it made", () =>
    withCluster(async (h, cluster) => {
      const project = h.fixture.projectDir;
      await script(
        h,
        `import os
rows = open("data/coupons.csv").read()
os.makedirs("results", exist_ok=True)
open("results/out.csv", "w").write(rows * 2)
open("data/coupons.csv", "a").write("3,4\\n")
print("sent:", sorted(os.listdir(".")))
`,
      );
      writeFileSync(join(cluster, "hold"), "");
      const id = await send(h);
      const waiting = await until(h, id, ({ state }) => state === "waiting");
      assert.equal(waiting.job.reason, "Priority");
      const tasks = (await h.call("tasks.list", {})).tasks;
      assert.ok(tasks.some((task) => task.id === id && task.kind === "job" && task.far === true));
      rmSync(join(cluster, "hold"));
      const { job, printed } = await until(h, id, over);
      assert.equal(job.state, "finished", printed);
      assert.match(printed, /sent: \['analysis', 'data', 'results'\]/);
      assert.deepEqual(job.files.map(({ path }) => path).sort(), [
        "data/coupons.csv",
        "results/out.csv",
      ]);
      assert.equal(job.peakRssKb, 3_145_728);
      assert.match(job.python ?? "", /^3\./);
      // Nothing comes back by itself.
      assert.equal(existsSync(join(project, "results/out.csv")), false);
      await writeFile(join(project, "data/coupons.csv"), "mine\n");
      const { files } = await h.call("computers.files", { id });
      assert.deepEqual(Object.fromEntries(files.map(({ path, here }) => [path, here])), {
        "data/coupons.csv": "changed",
        "results/out.csv": "none",
      });
      const { brought } = await h.call("computers.bring", {
        id,
        paths: ["results/out.csv", "../../etc/passwd", "jobs.txt"],
      });
      assert.deepEqual(brought, ["results/out.csv"]);
      assert.equal(
        await readFile(join(project, "results/out.csv"), "utf8"),
        "a,b\n1,2\na,b\n1,2\n",
      );
      assert.equal(await readFile(join(project, "data/coupons.csv"), "utf8"), "mine\n");
      const { runs } = await h.call("scripts.runs", { path: SCRIPT });
      assert.equal(runs[0]?.status, "ok");
      // What it read the last time is what is offered to send.
      const inputs = await h.call("computers.inputs", { path: SCRIPT });
      assert.deepEqual(
        inputs.files.map(({ path }) => path),
        [SCRIPT, "data/coupons.csv"],
      );
      await h.call("computers.forget", { id });
      assert.deepEqual(await h.call("computers.jobs", { path: SCRIPT }), { jobs: [] });
      const { computer } = await h.call("computers.ask", { name: NAME });
      assert.ok((computer.bytes ?? 0) > 0);
      assert.equal(existsSync(join(cluster, "cancelled")), false);
    }));

  it("stops only the job that was sent from here", () =>
    withCluster(async (h, cluster) => {
      await script(h, "import time\nprint('begun')\ntime.sleep(60)\n");
      const id = await send(h, { files: [] });
      const { job } = await until(h, id, ({ state }) => state === "running");
      await assert.rejects(h.call("computers.forget", { id }), /Stop it first/);
      await assert.rejects(h.call("computers.stop", { id: "11400001" }), /no such job/);
      await h.call("computers.stop", { id });
      assert.equal((await until(h, id, over)).job.state, "stopped");
      assert.equal(readFileSync(join(cluster, "cancelled"), "utf8"), `${job.number}\n`);
      const { others } = await h.call("computers.read", { name: NAME });
      assert.equal(others.length, 2);
      // Changed and taken out, nothing changes there.
      const folder = `${cluster}/scratch/other`;
      await h.call("computers.change", { name: NAME, folder, before: "module load x" });
      const { computer } = await h.call("computers.read", { name: NAME });
      assert.deepEqual([computer.folder, computer.before], [folder, "module load x"]);
      await h.call("computers.remove", { name: NAME });
      assert.deepEqual((await h.call("computers.list", {})).computers, []);
      assert.equal(readFileSync(join(cluster, "cancelled"), "utf8"), `${job.number}\n`);
    }));

  it("does not stop a number that the centre gave to another job", () =>
    withCluster(async (h, cluster) => {
      await script(h, "import time\ntime.sleep(60)\n");
      const id = await send(h, { files: [] });
      const { job } = await until(h, id, ({ state }) => state === "running");
      writeFileSync(join(cluster, "jobs", job.number ?? "", "name"), "wake_fine_05\n");
      await h.call("computers.stop", { id });
      assert.equal(existsSync(join(cluster, "cancelled")), false);
      const pid = Number(readFileSync(join(cluster, "jobs", job.number ?? "", "pid"), "utf8"));
      process.kill(-pid, "SIGKILL");
    }));

  it("says why it failed: the memory, the time, the lines before, the script, the queue", () =>
    withCluster(async (h) => {
      await script(h, "import sys\nsys.exit(int(sys.argv[1]) if len(sys.argv) > 1 else 3)\n");
      await script(h, "raise SystemExit(137)\n", "analysis/m.py");
      await script(h, "raise SystemExit(124)\n", "analysis/t.py");
      const ids = await Promise.all([
        send(h, { files: [] }),
        send(h, { files: [], path: "analysis/m.py" }),
        send(h, { files: [], path: "analysis/t.py" }),
        send(h, { files: [], before: "module load nothing" }),
        send(h, { files: [], queue: "closed" }),
      ]);
      const jobs: FarJob[] = [];
      for (const id of ids) jobs.push((await until(h, id, over)).job);
      assert.deepEqual(
        jobs.map(({ state, why, exitCode }) => [state, why, exitCode]),
        [
          ["failed", "script", 3],
          ["failed", "memory", 137],
          ["failed", "time", 124],
          ["failed", "before", 127],
          ["unsent", "refused", undefined],
        ],
      );
      assert.match(jobs[4]?.said ?? "", /Invalid account/);
    }));

  it("does not know what its jobs do while it does not answer, and finds them again", () =>
    withCluster(async (h, cluster) => {
      await script(h, "print(1)\n");
      writeFileSync(join(cluster, "hold"), "");
      const id = await send(h, { files: [] });
      await until(h, id, ({ state }) => state === "waiting");
      writeFileSync(join(cluster, "down"), "");
      const about = await h.call("computers.ask", { name: NAME });
      assert.match(about.computer.silent?.said ?? "", /Connection timed out/);
      assert.equal(about.jobs[0]?.state, "waiting");
      rmSync(join(cluster, "down"));
      rmSync(join(cluster, "hold"));
      assert.equal((await until(h, id, over)).job.state, "finished");
      assert.equal((await h.call("computers.read", { name: NAME })).computer.silent, undefined);
    }));

  it("can be taken out of the list while it is asked, and the rest goes on", () =>
    withCluster(async (h, cluster) => {
      writeFileSync(join(cluster, "down"), "");
      const asked = h.call("computers.ask", { name: NAME });
      await Promise.all([
        assert.rejects(asked, /not in the list/),
        h.call("computers.remove", { name: NAME }),
      ]);
      assert.deepEqual((await h.call("computers.list", {})).computers, []);
    }));

  it("runs the cells of a notebook, and refuses its commands", () =>
    withCluster(async (h) => {
      const cell = (source: string) => ({
        cell_type: "code",
        source,
        metadata: {},
        outputs: [],
        execution_count: null,
      });
      const book = (...sources: string[]) =>
        script(
          h,
          JSON.stringify({
            nbformat: 4,
            nbformat_minor: 5,
            metadata: {},
            cells: sources.map(cell),
          }),
          "analysis/fit.ipynb",
        );
      await book("x = 2", "print(open('../data/coupons.csv').readline().strip(), x)", "1 / 0");
      const id = await send(h, { path: "analysis/fit.ipynb", cells: 2 });
      const { job, printed } = await until(h, id, over);
      assert.deepEqual([job.state, printed.trim()], ["finished", "a,b 2"], printed);
      assert.deepEqual(job.files, []);
      await book("%matplotlib inline");
      await assert.rejects(send(h, { path: "analysis/fit.ipynb" }), /Cell 1 has a command/);
    }));

  it("sends nothing from a project that stays on this computer, and says so to the agent", () =>
    withCluster(async (h) => {
      await script(h, "print(1)\n");
      await h.call("settings.set", { scope: "project", key: "computers.stay", value: true });
      await assert.rejects(send(h), /no job is sent to another computer/);
      assert.equal((await h.call("computers.list", {})).stays, true);
      await h.call("settings.set", { scope: "project", key: "computers.stay", reset: true });
      const id = await send(h);
      await until(h, id, ({ state }) => state === "finished");
    }));

  it("lets nothing of a project that stays reach a folder of there, and what is there can still be read", () =>
    withCluster(async (h, cluster) => {
      const there = join(cluster, "home", "joint");
      await mkdir(there, { recursive: true });
      await writeFile(join(there, "fit.py"), "print(1)\n");
      const { folder } = await h.call("folders.add", { computer: NAME, path: there });
      const { id } = folder;
      const read = await h.call("folders.read", { id, path: "fit.py" });
      await h.call("settings.set", { scope: "project", key: "computers.stay", value: true });
      assert.equal((await h.call("folders.list", {})).stays, true);

      const save = { id, path: "fit.py", text: "print(2)\n", baseRevision: read.revision };
      const python = (method: string, params: object) =>
        h.raw("folders.python", { id, method, params } as never);
      const cells = { path: "a.ipynb", cells: [], baseRevision: null };
      const refused = [
        h.raw("folders.add", { computer: NAME, path: cluster }),
        h.raw("folders.write", save as never),
        h.raw("folders.create", { id, path: "new.py" } as never),
        h.raw("folders.send", { copy: "c", id, path: "data/coupons.csv", to: "data" } as never),
        h.raw("folders.run", { id, path: "fit.py", line: "python3 fit.py" }),
        h.raw("folders.terminal", { id, cols: 80, rows: 24 }),
        python("notebook.save", cells),
        python("console.run", { console: "main", source: "1" }),
      ];
      for (const [at, answer] of (await Promise.all(refused)).entries())
        assert.match(errorOf(answer).message, /nothing of it goes to another computer/, String(at));
      assert.equal(readFileSync(join(there, "fit.py"), "utf8"), "print(1)\n");
      assert.deepEqual(readdirSync(there), ["fit.py"]);

      assert.equal((await h.call("folders.read", { id, path: "fit.py" })).revision, read.revision);
      await h.call("folders.bring", { copy: "b", id, path: "fit.py", to: "data" });
      assert.ok(existsSync(join(h.fixture.projectDir, "data/fit.py")));
    }));

  it("is offered to the agent only when there is one, with what would be sent and none of the person's other jobs", async () => {
    const own = await mkdtemp(join(tmpdir(), "kq-port-"));
    const cluster = join(own, "cluster");
    const projectDir = join(own, "project");
    await mkdir(join(projectDir, "analysis"), { recursive: true });
    await writeFile(join(projectDir, SCRIPT), "print(1)\n");
    await writeFile(join(projectDir, "analysis/more.txt"), "1");
    const computers = createComputers({
      projectDir,
      configDir: join(own, "settings"),
      services: remoteServices({
        ssh: {
          env: { PATH: process.env.PATH ?? "", HOME: own },
          home: own,
          program: installFakeCluster(cluster),
        },
        colab: { env: {}, configDir: own, keepDir: own },
      }),
      now: () => new Date(),
      code: async (path) =>
        ({
          name: path,
          parts: [{ source: await readFile(join(projectDir, path), "utf8") }],
        }) as never,
      files: async () => [],
      waiting: (path) =>
        path === "analysis/new.py" && !existsSync(join(projectDir, path))
          ? { text: "print(2)\n", accept: () => writeFile(join(projectDir, path), "print(2)\n") }
          : undefined,
      changed: () => undefined,
      emit: () => undefined,
    });
    try {
      assert.equal(computers.port(), undefined);
      await computers.add({
        service: "ssh",
        name: NAME,
        folder: `${cluster}/scratch/kq`,
        before: "true",
      });
      const port = computers.port();
      assert.ok(port !== undefined);
      const read = JSON.stringify(await port.read(undefined));
      assert.match(read, /"otherJobsOfThePerson":2/);
      assert.doesNotMatch(read, /wake_fine|1140000/);
      const asks = {
        computer: NAME,
        path: SCRIPT,
        queue: "cpu",
        maxSeconds: 60,
        cores: 1,
        memoryGb: 1,
        gpus: 0,
      };
      const plan = await port.plan({ ...asks, files: ["analysis/more.txt"] });
      assert.deepEqual(
        [plan.before, plan.code, plan.files.map(({ path }) => path)],
        ["true", "print(1)\n", [SCRIPT, "analysis/more.txt"]],
      );
      await assert.rejects(
        port.plan({ ...asks, files: ["analysis/gone.txt"] }),
        /not there any more/,
      );
      await assert.rejects(port.plan({ ...asks, queue: "none", files: [] }), /no queue none/);
      await writeFile(join(projectDir, "analysis/more.txt"), "2");
      assert.notEqual(
        (await port.plan({ ...asks, files: ["analysis/more.txt"] })).version,
        plan.version,
      );
      const { id } = await port.send(plan);
      for (let state = ""; state !== "finished"; ) {
        // The agent's own question is enough: it asks the computer when what is known is old.
        await new Promise((done) => setTimeout(done, 1000));
        const found = await port.job(id);
        assert.ok(found !== undefined);
        state = (found.job as { state: string }).state;
        assert.ok(
          ["sending", "waiting", "running", "finished"].includes(state),
          JSON.stringify(found),
        );
        if (state === "finished") assert.equal(found.printed.trim(), "1");
      }
      // One that the agent suggested is added to the project when it is sent, and not before.
      const suggested = await port.plan({ ...asks, path: "analysis/new.py", files: [] });
      assert.deepEqual([suggested.fresh, suggested.code], [true, "print(2)\n"]);
      assert.equal(existsSync(join(projectDir, "analysis/new.py")), false);
      await port.send(suggested);
      assert.equal(existsSync(join(projectDir, "analysis/new.py")), true);
    } finally {
      computers.close();
      rmSync(own, { recursive: true, force: true });
    }
  });
});

describe("Google Colab", { skip: linux }, () => {
  const COLAB = "Google Colab";
  const add = async (h: Harness) => {
    const { needs, found } = await h.call("computers.look", { service: "colab", name: COLAB });
    assert.deepEqual(
      needs.map(({ done }) => done),
      [true, true],
    );
    assert.deepEqual(
      [found?.traits.runsOn, found?.version, found?.folder, found?.queues],
      ["own-machines", "0.8.1", "/content/kq", 4],
    );
    await h.call("computers.add", {
      service: "colab",
      name: COLAB,
      folder: "/content/kq",
      before: "",
    });
  };
  const toColab = { computer: COLAB, queue: "CPU", cores: 0, memoryGb: 0 };
  const machines = (cluster: string) =>
    readdirSync(join(cluster, "../colab/machines")).filter((one) => one !== "mine");

  it("never shows the address of a machine, which carries its key", () => {
    const err =
      "[colab] Upload failed: 500 Server Error: Internal Server Error for url: https://m.colab.dev/api/x?authuser=0&colab-runtime-proxy-token=abc.def";
    assert.equal(
      saidByColab({ code: 1, out: "", err }),
      "Upload failed: 500 Server Error: Internal Server Error",
    );
  });

  it("gives each job a machine, copies what it made when it ends and gives the machine back", () =>
    withCluster(async (h, cluster) => {
      await add(h);
      await script(
        h,
        "import os, sys\nos.makedirs('results', exist_ok=True)\nopen('results/out.txt','w').write(open('data/coupons.csv').read().upper())\nprint('done', len(sys.argv), os.environ['OMP_NUM_THREADS'] == str(os.cpu_count()))\n",
      );
      const id = await send(h, toColab);
      const { job, printed } = await until(h, id, ({ state }) => state === "finished", COLAB);
      assert.equal(printed, "done 1 True");
      assert.deepEqual([job.cores, job.memoryGb, job.gpus, job.number], [2, 12, 0, `kq-${id}`]);
      assert.deepEqual(job.files, [{ path: "results/out.txt", bytes: 8 }]);
      // Its machine is given back, and what it made is here, but not in the project until the person says so.
      assert.deepEqual(machines(cluster), []);
      const made = join(h.fixture.projectDir, "results/out.txt");
      assert.equal(existsSync(made), false);
      await h.call("computers.bring", { id, paths: ["results/out.txt"] });
      assert.equal(await readFile(made, "utf8"), "A,B\n1,2\n");
      await h.call("computers.forget", { id });
      assert.equal(
        readFileSync(join(cluster, "../colab/stopped"), "utf8"),
        `kq-${id}\n`,
        "only ours is ended",
      );
      const { others } = await h.call("computers.read", { name: COLAB });
      assert.deepEqual(
        others.map(({ name }) => name),
        ["m-mine"],
      );
    }));

  it("says that nobody is signed in, also when it was added before", () =>
    withCluster(async (h, cluster) => {
      await add(h);
      const out = join(cluster, "../colab/out");
      writeFileSync(out, "");
      const { needs, found } = await h.call("computers.look", { service: "colab", name: COLAB });
      assert.equal(found, undefined);
      assert.deepEqual(
        needs.map(({ done, lines, signIn }) => [done, lines, signIn]),
        [
          [true, [], undefined],
          [false, [], true],
        ],
      );
      await script(h, "print(1)\n");
      const id = await send(h, toColab);
      const { job } = await until(h, id, ({ state }) => state === "unsent", COLAB);
      assert.match(job.said ?? "", /nobody is signed in/);
      const { computer } = await h.call("computers.read", { name: COLAB });
      assert.match(computer.silent?.said ?? "", /nobody is signed in/);
      assert.equal(computer.silent?.signIn, true);
    }));

  it("signs in to Google with the code that its page shows", () =>
    withCluster(async (h, cluster) => {
      const google = { service: "colab" };
      const code = (it: string) => h.call("computers.signInCode", { ...google, code: it });
      // Who is signed in already has no page to open.
      assert.deepEqual(await h.call("computers.signIn", google), {});
      const out = join(cluster, "../colab/out");
      writeFileSync(out, "");
      await assert.rejects(code("4/right"), /not waiting any more/);
      const { url } = await h.call("computers.signIn", google);
      assert.match(url ?? "", /^https:\/\/accounts\.google\.com\/\S+token_usage=remote$/);
      await assert.rejects(code("4/wrong"), /Each code is good once/);
      // A code is only of the page that was opened last.
      await h.call("computers.signIn", google);
      await h.call("computers.signIn", google);
      assert.deepEqual(await code(" 4/right "), {});
      assert.equal(existsSync(out), false);
      const { found } = await h.call("computers.look", { ...google, name: COLAB });
      assert.equal(found?.version, "0.8.1");

      writeFileSync(out, "");
      writeFileSync(join(cluster, "../colab/locked"), "");
      await h.call("computers.signIn", google);
      await assert.rejects(code("4/right"), /keyring of this computer did not keep it/);
      writeFileSync(out, "");
      await h.call("computers.signIn", google);
      await h.call("computers.signInCancel", google);
      await assert.rejects(code("4/right"), /not waiting any more/);
      await assert.rejects(h.call("computers.signIn", { service: "ssh" }), /nobody signs in/);
    }));

  it("says what Colab refuses, how a script failed, and that a machine was ended", () =>
    withCluster(async (h, cluster) => {
      await add(h);
      await script(h, "print('x')\nraise SystemExit(3)\n");
      const refused = await send(h, { ...toColab, queue: "A100" });
      const no = await until(h, refused, ({ state }) => state === "unsent", COLAB);
      assert.match(no.job.said ?? "", /^Creating session .* Backend rejected accelerator 'A100'/);
      const failed = await until(
        h,
        await send(h, toColab),
        ({ state }) => state === "failed",
        COLAB,
      );
      assert.deepEqual([failed.job.why, failed.job.exitCode, failed.printed], ["script", 3, "x"]);
      await script(h, "import time\nprint('begun', flush=True)\ntime.sleep(60)\n");
      const long = await send(h, toColab);
      await until(h, long, ({ state }) => state === "running", COLAB);
      writeFileSync(join(cluster, "../colab/gone"), "");
      const gone = await until(h, long, ({ state }) => state === "failed", COLAB);
      assert.equal(gone.job.why, "node");
    }));

  it("ends only the machine of a job, and it is said as stopped", () =>
    withCluster(async (h, cluster) => {
      await add(h);
      await script(h, "import time\ntime.sleep(60)\n");
      const id = await send(h, toColab);
      await until(h, id, ({ state }) => state === "running", COLAB);
      await h.call("computers.stop", { id });
      await until(h, id, ({ state }) => state === "stopped", COLAB);
      assert.equal(readFileSync(join(cluster, "../colab/stopped"), "utf8"), `kq-${id}\n`);
    }));
});
