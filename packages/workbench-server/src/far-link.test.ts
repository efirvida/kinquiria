import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { installFakeCluster } from "../test-fixtures/install-fake-cluster.mjs";
import { refusal } from "./errors.js";
import { createFarLink } from "./far-link.js";
import { startFarSession } from "./far-sessions.js";
import type { NbOutput } from "./ipynb.js";
import { createPythonKernel, kernelHostPath, kernelWorkerPath } from "./kernel.js";
import { sshShell, startProgram } from "./remote-shell.js";
import { slurmPlace } from "./slurm-place.js";
import { sshPlace } from "./ssh-place.js";

const python = process.env.KINQUIRIA_PYTHON ?? "python3";
const able =
  process.platform !== "win32" &&
  spawnSync(python, ["-c", "import ipykernel, jupyter_client"]).status === 0;
const env = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" };

/** A kernel with its host in a folder of here, in the place of another computer, and a connection that can be cut. */
async function rig(
  work: (it: {
    kernel: ReturnType<typeof createPythonKernel>;
    cut(): void;
    down(isDown: boolean): void;
    joins(): number;
  }) => Promise<void>,
) {
  const folder = mkdtempSync(join(tmpdir(), "kq-far-"));
  let host: ChildProcess | undefined;
  let last = new AbortController();
  let isDown = false;
  let joins = 0;
  const kernel = createPythonKernel({
    cwd: folder,
    link: () =>
      createFarLink({
        pausesMs: [50, 200],
        async start() {
          host = spawn(
            python,
            [
              kernelHostPath(),
              "host",
              join(folder, "host"),
              "60",
              folder,
              join(folder, "opened"),
              "--",
              "-I",
              "-B",
              "-u",
              kernelWorkerPath(),
            ],
            { cwd: folder, stdio: "ignore", detached: true, env },
          );
        },
        async attach(signal) {
          joins += 1;
          last = new AbortController();
          return startProgram(
            isDown ? "false" : python,
            isDown ? [] : [kernelHostPath(), "attach", join(folder, "host")],
            {
              env,
              keep: false,
              signal: AbortSignal.any([signal, last.signal]),
            },
          );
        },
        async stop() {
          if (host?.pid !== undefined && host.exitCode === null) process.kill(-host.pid, "SIGKILL");
        },
      }),
  });
  try {
    await work({
      kernel,
      cut: () => last.abort(new Error("cut")),
      down: (value) => {
        isDown = value;
      },
      joins: () => joins,
    });
  } finally {
    kernel.dispose();
    await new Promise((resolve) => setTimeout(resolve, 200));
    rmSync(folder, { recursive: true, force: true });
  }
}
const text = (outputs: readonly NbOutput[]) =>
  outputs
    .map((output) => ("text" in output ? String(output.text) : JSON.stringify(output)))
    .join("");
async function all(run: AsyncIterable<NbOutput>, each?: (output: NbOutput) => void) {
  const outputs: NbOutput[] = [];
  for await (const output of run) {
    outputs.push(output);
    each?.(output);
  }
  return outputs;
}
const never = () => new AbortController().signal;

/** The same kernel over the `ssh` of a pretend computer: with a queue, and without. */
async function there(
  name: "campus-cluster" | "plain",
  work: (it: { kernel: ReturnType<typeof createPythonKernel>; cluster: string }) => Promise<void>,
  lines = "",
) {
  const cluster = mkdtempSync(join(tmpdir(), "kq-farc-"));
  const shell = sshShell({ env, ssh: installFakeCluster(cluster) });
  const kernel = createPythonKernel({
    cwd: cluster,
    link: () =>
      startFarSession(
        {
          computer: name,
          place: name === "plain" ? sshPlace(shell) : slurmPlace(shell),
          folder: `${cluster}/scratch/kq`,
          work: `${cluster}/scratch/kq/project`,
          queue: "cpu",
          maxSeconds: 600,
          cores: 1,
          memoryGb: 2,
          gpus: 0,
          before: `${lines}export PATH=${dirname(python)}:$PATH FROM_THE_LINES=yes`,
          idleSeconds: 60,
        },
        { ownDir: join(cluster, "own"), now: () => new Date(), pausesMs: [50, 200] },
      ),
  });
  try {
    await work({ kernel, cluster });
  } finally {
    const mine = readdirSync(`${cluster}/scratch/kq`).filter((one) => one.startsWith("J-"));
    kernel.dispose();
    const end = Date.now() + 15_000;
    // It gives back what it took: its folder is not there any more.
    while (
      readdirSync(`${cluster}/scratch/kq`).some((one) => one.startsWith("J-")) &&
      Date.now() < end
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
    const left = readdirSync(`${cluster}/scratch/kq`).filter((one) => one.startsWith("J-"));
    const sockets = readdirSync("/tmp").filter((one) => mine.some((id) => one === `kq-${id}`));
    rmSync(cluster, { recursive: true, force: true });
    assert.deepEqual([...left, ...sockets], []);
  }
}

describe("an environment of another computer", {
  skip: !able || process.platform !== "linux",
}, () => {
  for (const name of ["campus-cluster", "plain"] as const)
    it(`runs cells on ${name === "plain" ? "a computer with no queue" : "a node of a cluster"}, after its lines, in the folder of the work`, () =>
      there(name, async ({ kernel, cluster }) => {
        const first = await all(
          kernel.run("import os\nprint(os.environ['FROM_THE_LINES'], os.getcwd())", never()),
        );
        assert.equal(text(first), `yes ${cluster}/scratch/kq/project\n`);
        assert.equal(text(await all(kernel.run("z = 3\nprint(z)", never()))), "3\n");
        assert.equal(kernel.process?.().running, true);
      }));

  it("says what the lines said when they fail", () =>
    there(
      "campus-cluster",
      async ({ kernel }) =>
        assert.match(text(await all(kernel.run("1", never()))), /no module called python/),
      "echo 'no module called python' >&2; exit 1\n",
    ));

  it("waits its turn in the queue, and ends only its own number", () =>
    there("campus-cluster", async ({ kernel, cluster }) => {
      writeFileSync(join(cluster, "hold"), "");
      setTimeout(() => rmSync(join(cluster, "hold")), 1500);
      assert.equal(text(await all(kernel.run("print('at last')", never()))), "at last\n");
      kernel.dispose();
      const cancelled = join(cluster, "cancelled");
      const end = Date.now() + 10_000;
      while (!existsSync(cancelled) && Date.now() < end)
        await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(readFileSync(cancelled, "utf8"), "11482901\n");
    }));
});

describe("a kernel on another computer", { skip: !able }, () => {
  it("runs cells that share their names, and answers about them", () =>
    rig(async ({ kernel }) => {
      assert.equal(text(await all(kernel.run("x = 20\nprint(x + 1)", never()))), "21\n");
      assert.equal(text(await all(kernel.run("print(x * 2)", never()))), "40\n");
      const { variables } = (await kernel.variables?.()) ?? { variables: [] };
      assert.deepEqual(
        variables.map(({ name }) => name),
        ["x"],
      );
    }));

  it("goes on while the connection is cut, and nothing that it printed is lost or said twice", () =>
    rig(async ({ kernel, cut, down, joins }) => {
      let isCut = false;
      const outputs = await all(
        kernel.run(
          "import time\nfor i in range(40):\n    print(i, flush=True)\n    time.sleep(0.05)",
          never(),
        ),
        () => {
          if (isCut) return;
          isCut = true;
          down(true);
          cut();
          setTimeout(() => down(false), 700);
        },
      );
      assert.deepEqual(text(outputs).trim().split("\n").map(Number), [...Array(40).keys()]);
      assert.ok(joins() > 2);
      assert.equal(text(await all(kernel.run("print(i)", never()))), "39\n");
    }));

  it("ends when its computer is not there any more, and tries again when it only does not answer", async () => {
    let tries = 0;
    let stopped = 0;
    const link = createFarLink({
      start: async () => undefined,
      attach: async () => {
        tries += 1;
        throw tries < 3 ? new Error("silent") : refusal("machine_ended", "It ended.");
      },
      stop: async () => {
        stopped += 1;
      },
      pausesMs: [5],
    });
    await new Promise<void>((done) => link.once("exit", () => done()));
    assert.deepEqual([tries, stopped], [3, 1]);
  });

  it("gets what was asked for while there was no connection, once", () =>
    rig(async ({ kernel, cut, down }) => {
      assert.deepEqual(await all(kernel.run("n = 0", never())), []);
      down(true);
      cut();
      const later = all(kernel.run("n += 1\nprint(n)", never()));
      setTimeout(() => down(false), 500);
      assert.equal(text(await later), "1\n");
      assert.equal(text(await all(kernel.run("print(n)", never()))), "1\n");
    }));

  it("stops a cell and keeps its names, and says when the kernel died", () =>
    rig(async ({ kernel }) => {
      const stop = new AbortController();
      await all(
        kernel.run("y = 7\nprint('on', flush=True)\nimport time; time.sleep(30)", stop.signal),
        () => stop.abort(),
      );
      assert.equal(text(await all(kernel.run("print(y)", never()))), "7\n");
      assert.match(text(await all(kernel.run("import os; os._exit(9)", never()))), /KernelError/);
    }));
});
