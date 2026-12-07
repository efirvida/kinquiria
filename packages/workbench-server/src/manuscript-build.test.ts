import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MethodError } from "./errors.js";
import { createManuscriptService } from "./manuscript.js";
import {
  type BuildJob,
  type BuildRun,
  buildArgs,
  chooseTool,
  errorLines,
  findOnPath,
  runBuild,
  type Toolchain,
} from "./manuscript-build.js";

const NOW = new Date("2026-12-07T12:00:00.000Z");
const ok = (over: Partial<BuildRun> = {}): BuildRun => ({
  exit: 0,
  timedOut: false,
  cancelled: false,
  log: "Output written\n",
  logTruncated: false,
  ...over,
});

async function withService(
  toolchain: Toolchain,
  run: (ctx: {
    root: string;
    service: ReturnType<typeof createManuscriptService>;
  }) => Promise<void>,
  extra: { timeoutMs?: number; maxLogBytes?: number } = {},
) {
  const root = await mkdtemp(join(tmpdir(), "wb-build-"));
  await mkdir(join(root, "paper"), { recursive: true });
  await writeFile(
    join(root, "paper", "main.tex"),
    "\\documentclass{article}\\begin{document}x\\end{document}\n",
  );
  await writeFile(join(root, "notes.txt"), "x");
  const service = createManuscriptService({
    projectDir: root,
    now: () => NOW,
    changed: () => {},
    toolchain,
    ...extra,
  });
  try {
    await run({ root, service });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** A fake that writes the PDF where the arguments say, as the real tools do. */
const writingRunner =
  (jobs: BuildJob[], over: Partial<BuildRun> = {}): Toolchain["run"] =>
  async (job) => {
    jobs.push(job);
    const dir =
      job.args.find((a) => a.startsWith("-outdir="))?.slice(8) ??
      (job.args[job.args.indexOf("--outdir") + 1] as string);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "main.pdf"), "%PDF-1.5\n");
    return ok(over);
  };

test("the tool is latexmk before tectonic, tectonic alone, or neither", () => {
  const both = (n: string) => `/bin/${n}`;
  assert.deepEqual(chooseTool(both), { tool: "latexmk", command: "/bin/latexmk" });
  assert.deepEqual(
    chooseTool((n) => (n === "tectonic" ? "/t" : undefined)),
    {
      tool: "tectonic",
      command: "/t",
    },
  );
  assert.equal(
    chooseTool(() => undefined),
    undefined,
  );
});

test("neither tool: toolchain_unavailable, in words that name both", () =>
  withService(
    { find: () => undefined, run: async () => assert.fail("no process") },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "toolchain_unavailable");
      if (result.status !== "toolchain_unavailable") return;
      assert.match(result.reason, /latexmk/);
      assert.match(result.reason, /Tectonic/i);
    },
  ));

test("latexmk: fixed argv, shell escape off, cwd is the manuscript's folder, PDF returned and present", () => {
  const jobs: BuildJob[] = [];
  return withService(
    { find: (n) => `/usr/bin/${n}`, run: writingRunner(jobs) },
    async ({ root, service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      assert.equal(jobs.length, 1);
      const job = jobs[0] as BuildJob;
      assert.equal(job.command, "/usr/bin/latexmk");
      assert.ok(job.args.includes("-no-shell-escape"));
      assert.ok(job.args.includes("-interaction=nonstopmode"));
      assert.ok(job.args.includes("-halt-on-error"));
      assert.equal(job.args.at(-1), "main.tex");
      assert.equal(
        job.cwd,
        join(await import("node:fs").then((f) => f.realpathSync(root)), "paper"),
      );
      assert.equal(result.pdf, "paper/main.pdf");
      assert.ok(existsSync(join(root, result.pdf)));
      assert.equal(result.tool, "latexmk");
      assert.ok(result.durationMs >= 0);
      assert.equal(result.logTruncated, false);
      assert.match(result.log, /Output written/);
    },
  );
});

test("the PDF is beside the .tex, the auxiliary files stay in the build folder, no temporary file is left", () => {
  const jobs: BuildJob[] = [];
  return withService(
    { find: (n) => `/usr/bin/${n}`, run: writingRunner(jobs) },
    async ({ root, service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "built");
      assert.equal((await readFile(join(root, "paper", "main.pdf"), "latin1")).slice(0, 4), "%PDF");
      assert.deepEqual((await readdir(join(root, "paper"))).sort(), ["main.pdf", "main.tex"]);
      // The tool was told to keep its own files, PDF included, in the hidden build folder.
      const outDir = (
        (jobs[0] as BuildJob).args.find((a) => a.startsWith("-outdir=")) as string
      ).slice(8);
      assert.ok(outDir.includes(`${join(".workbench", "build")}`));
      assert.ok(existsSync(join(outDir, "main.pdf")));
    },
  );
});

test("a failed build leaves an older PDF beside the .tex untouched", () =>
  withService(
    { find: (n) => `/usr/bin/${n}`, run: async () => ok({ exit: 1, log: "! boom\n" }) },
    async ({ root, service }) => {
      await writeFile(join(root, "paper", "main.pdf"), "OLD");
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      assert.equal(await readFile(join(root, "paper", "main.pdf"), "utf8"), "OLD");
    },
  ));

test("a successful build replaces an older PDF beside the .tex", () =>
  withService(
    { find: (n) => `/usr/bin/${n}`, run: writingRunner([]) },
    async ({ root, service }) => {
      await writeFile(join(root, "paper", "main.pdf"), "OLD");
      assert.equal((await service.build({ path: "paper/main.tex" })).status, "built");
      assert.match(await readFile(join(root, "paper", "main.pdf"), "utf8"), /^%PDF/);
    },
  ));

test("if the copy beside the .tex fails the result is failed with cause copy_failed, and the older PDF survives", () =>
  withService(
    { find: (n) => `/usr/bin/${n}`, run: writingRunner([]) },
    async ({ root, service }) => {
      // A directory where the PDF should go: the rename cannot replace it.
      await mkdir(join(root, "paper", "main.pdf"));
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status !== "failed") return;
      assert.equal(result.cause, "copy_failed");
      assert.equal(result.tool, "latexmk");
      assert.equal(result.exit, 0);
      assert.deepEqual((await readdir(join(root, "paper"))).sort(), ["main.pdf", "main.tex"]);
    },
  ));

test("failed results say which tool ran and for how long; not_started names no tool and no duration", async () => {
  await withService(
    {
      find: (n) => (n === "tectonic" ? "/opt/tectonic" : undefined),
      run: async () => {
        await new Promise((r) => setTimeout(r, 30));
        return ok({ exit: 2 });
      },
    },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status !== "failed") return;
      assert.equal(result.tool, "tectonic");
      assert.ok((result.durationMs ?? 0) >= 20);
    },
  );
  await withService(
    {
      find: (n) => `/usr/bin/${n}`,
      run: async () => ok({ exit: null, startError: "spawn ENOENT" }),
    },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status !== "failed") return;
      assert.equal(result.cause, "not_started");
      assert.equal(result.tool, undefined);
      assert.equal(result.durationMs, undefined);
    },
  );
});

test("tectonic: used when latexmk is absent, untrusted mode, its own argv", () => {
  const jobs: BuildJob[] = [];
  return withService(
    { find: (n) => (n === "tectonic" ? "/opt/tectonic" : undefined), run: writingRunner(jobs) },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "built");
      if (result.status === "built") assert.equal(result.tool, "tectonic");
      const job = jobs[0] as BuildJob;
      assert.equal(job.command, "/opt/tectonic");
      assert.ok(job.args.includes("--untrusted"));
      assert.equal(job.args.at(-1), "main.tex");
      assert.ok(job.args.includes("--outdir"));
    },
  );
});

test("a failed build returns the exit status, the log and the error lines", () =>
  withService(
    {
      find: (n) => `/usr/bin/${n}`,
      run: async () =>
        ok({ exit: 1, log: "This is pdfTeX\n! Undefined control sequence.\nl.3 \\foo\n\nmore\n" }),
    },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status !== "failed") return;
      assert.equal(result.exit, 1);
      assert.equal(result.cause, "exit");
      assert.match(result.log, /Undefined control sequence/);
      assert.deepEqual(result.errors, ["! Undefined control sequence. l.3 \\foo"]);
    },
  ));

test("exit 0 without a PDF is a failure, not a success", () =>
  withService({ find: (n) => `/usr/bin/${n}`, run: async () => ok() }, async ({ service }) => {
    const result = await service.build({ path: "paper/main.tex" });
    assert.equal(result.status, "failed");
    if (result.status === "failed") assert.equal(result.cause, "no_output");
  }));

test("error lines: bang lines with their line, file:line: messages, tectonic errors", () => {
  assert.deepEqual(errorLines("fine\nmain.tex:12: Emergency stop.\nerror: failed to open"), [
    "main.tex:12: Emergency stop.",
    "error: failed to open",
  ]);
  assert.deepEqual(errorLines("all good\n"), []);
});

test("the argv is fixed: no shell metacharacter in a name changes it", () => {
  assert.deepEqual(buildArgs("tectonic", "/o", "a b;rm.tex"), [
    "--outdir",
    "/o",
    "--untrusted",
    "a b;rm.tex",
  ]);
});

test("a path outside the project, or not .tex, is refused as before", () =>
  withService(
    { find: (n) => `/usr/bin/${n}`, run: async () => assert.fail("no process") },
    async ({ service }) => {
      for (const path of ["../x.tex", "/etc/passwd.tex", "notes.txt"]) {
        await assert.rejects(
          service.build({ path }),
          (e) => e instanceof MethodError || e instanceof Error,
        );
      }
    },
  ));

test("a second build of the same manuscript at once is refused with conflict", () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  return withService(
    {
      find: (n) => `/usr/bin/${n}`,
      run: async () => {
        await gate;
        return ok({ exit: 1 });
      },
    },
    async ({ service }) => {
      const first = service.build({ path: "paper/main.tex" });
      await new Promise((r) => setTimeout(r, 20));
      await assert.rejects(
        service.build({ path: "paper/main.tex" }),
        (e) => e instanceof MethodError && e.code === "conflict",
      );
      release();
      assert.equal((await first).status, "failed");
      // Released: a new build is accepted.
      assert.equal((await service.build({ path: "paper/main.tex" })).status, "failed");
    },
  );
});

test("a run that timed out or was cancelled says so", () =>
  withService(
    { find: (n) => `/usr/bin/${n}`, run: async () => ok({ exit: null, timedOut: true }) },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status === "failed") {
        assert.equal(result.cause, "timeout");
        assert.equal(result.exit, null);
      }
    },
  ));

test("the service passes its time limit and log cap to the run", () => {
  const jobs: BuildJob[] = [];
  return withService(
    { find: (n) => `/usr/bin/${n}`, run: writingRunner(jobs, { logTruncated: true }) },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(jobs[0]?.timeoutMs, 1234);
      assert.equal(jobs[0]?.maxLogBytes, 99);
      if (result.status === "built") assert.equal(result.logTruncated, true);
    },
    { timeoutMs: 1234, maxLogBytes: 99 },
  );
});

// Real processes: fake executables on a temporary PATH.
async function fakeBin(script: string): Promise<{ dir: string; bin: string }> {
  const dir = await mkdtemp(join(tmpdir(), "wb-bin-"));
  const bin = join(dir, "latexmk");
  await writeFile(bin, `#!/bin/sh\n${script}\n`);
  await chmod(bin, 0o755);
  return { dir, bin };
}
const job = (command: string, over: Partial<BuildJob> = {}): BuildJob => ({
  command,
  args: ["a b", "$(echo hi)"],
  cwd: tmpdir(),
  env: {},
  timeoutMs: 10_000,
  maxLogBytes: 1_000_000,
  ...over,
});

test("findOnPath finds the executable in PATH order, and nothing otherwise", async () => {
  const a = await fakeBin("exit 0");
  try {
    assert.equal(findOnPath("latexmk", `/nonexistent:${a.dir}`), a.bin);
    assert.equal(findOnPath("tectonic", a.dir), undefined);
    assert.equal(findOnPath("latexmk", undefined), undefined);
  } finally {
    await rm(a.dir, { recursive: true, force: true });
  }
});

test("runBuild: no shell (arguments arrive verbatim), cwd honoured, exit status and output captured", async () => {
  const { dir, bin } = await fakeBin(
    'pwd; for a in "$@"; do echo "arg:$a"; done; echo oops >&2; exit 3',
  );
  try {
    const run = await runBuild(job(bin, { cwd: dir }));
    assert.equal(run.exit, 3);
    assert.match(run.log, /arg:a b\narg:\$\(echo hi\)/);
    assert.match(run.log, /oops/);
    assert.ok(run.log.startsWith((await import("node:fs")).realpathSync(dir)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runBuild: the log keeps the last bytes and says it was cut", async () => {
  const { dir, bin } = await fakeBin(
    'i=0; while [ $i -lt 200 ]; do echo "line-$i"; i=$((i+1)); done; echo THE-END',
  );
  try {
    const run = await runBuild(job(bin, { maxLogBytes: 100 }));
    assert.equal(run.logTruncated, true);
    assert.ok(Buffer.byteLength(run.log) <= 100);
    assert.match(run.log, /THE-END/);
    assert.doesNotMatch(run.log, /line-0\n/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runBuild: the time limit kills the process and its children", async () => {
  const { dir, bin } = await fakeBin("sleep 30 & sleep 30");
  try {
    const started = Date.now();
    const run = await runBuild(job(bin, { timeoutMs: 200 }));
    assert.equal(run.timedOut, true);
    assert.equal(run.exit, null);
    assert.ok(Date.now() - started < 5000);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runBuild: the signal cancels", async () => {
  const { dir, bin } = await fakeBin("sleep 30");
  try {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    const run = await runBuild(job(bin, { signal: controller.signal }));
    assert.equal(run.cancelled, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runBuild: a command that cannot start is reported, not thrown", async () => {
  const run = await runBuild(job("/nonexistent/latexmk"));
  assert.equal(run.exit, null);
  assert.ok(run.startError);
});

const real = findOnPath("latexmk", process.env.PATH) ?? findOnPath("tectonic", process.env.PATH);
test("a real three-line document builds", { skip: real === undefined }, async () => {
  const { systemToolchain } = await import("./manuscript-build.js");
  await withService(systemToolchain(process.env), async ({ root, service }) => {
    await writeFile(
      join(root, "paper", "main.tex"),
      "\\documentclass{article}\n\\begin{document}Hello\\end{document}\n",
    );
    const result = await service.build({ path: "paper/main.tex" });
    assert.equal(result.status, "built", JSON.stringify(result));
    if (result.status === "built")
      assert.match((await readFile(join(root, result.pdf))).toString("latin1"), /^%PDF/);
  });
});
