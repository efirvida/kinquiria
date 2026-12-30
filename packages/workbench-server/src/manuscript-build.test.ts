import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { layoutRelative } from "@kinquiria/core";
import { slashed } from "@kinquiria/core/slashes";
import { MethodError } from "./errors.js";
import { createManuscriptService } from "./manuscript.js";
import {
  type BuildJob,
  type BuildRun,
  buildArgs,
  chooseTool,
  errorLines,
  findOnPath,
  lackedTexFiles,
  MAX_ENGINE_PASSES,
  magicEngine,
  runBuild,
  type Toolchain,
} from "./manuscript-build.js";
import type { SystemName } from "./system-install.js";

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
  extra: { timeoutMs?: number; maxLogBytes?: number; system?: SystemName } = {},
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

const NO_COMMANDS = process.platform === "win32" ? "-no-shell-escape" : "-shell-restricted";

test("the tool is latexmk before tectonic, tectonic alone, or neither", () => {
  const both = (n: string) => `/bin/${n}`;
  assert.deepEqual(chooseTool(both), {
    tool: "latexmk",
    command: "/bin/latexmk",
    engine: "pdflatex",
  });
  assert.deepEqual(
    chooseTool((n) => (n === "tectonic" ? "/t" : undefined)),
    { tool: "tectonic", command: "/t", engine: "pdflatex" },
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
      assert.ok(job.args.includes(NO_COMMANDS));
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
      assert.ok(slashed(outDir).includes(layoutRelative("build")));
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
    "error: failed to open",
  ]);
  assert.deepEqual(errorLines("main.tex:12: Emergency stop.\n"), ["main.tex:12: Emergency stop."]);
  assert.deepEqual(errorLines("all good\n"), []);
});

test("one missing file is one error, with its line, whatever the tool says after it", () => {
  // Read from pdfTeX of TeX Live 2025 and from Tectonic 0.17.0.
  const file = "LaTeX Error: File `sections/none.tex' not found.";
  assert.deepEqual(
    errorLines(
      `! ${file}\n./main.tex:7: Emergency stop.\n<read *>\n./main.tex:7:  ==> Fatal error occurred, no output PDF file produced!`,
    ),
    [`./main.tex:7: ${file}`],
  );
  assert.deepEqual(
    errorLines(
      `error: main.tex:7: ! ${file}\nerror: something bad happened inside XeTeX; its output follows:\n! ! ${file}.\nl.7 \\input{sections/none}\nerror: the XeTeX engine had an unrecoverable error`,
    ),
    [`main.tex:7: ${file}`],
  );
  // The same mistake on two lines is two errors.
  const twice = [
    "./a.tex:3: Undefined control sequence.",
    "./a.tex:9: Undefined control sequence.",
  ];
  assert.deepEqual(errorLines(twice.join("\n")), twice);
});

test("the argv is fixed: no shell metacharacter in a name changes it", () => {
  assert.deepEqual(buildArgs("tectonic", "/o", "a b;rm.tex"), [
    "--outdir",
    "/o",
    "--untrusted",
    "--synctex",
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
      // What was used of it before it began is taken off.
      const { timeoutMs = 0 } = jobs[0] ?? {};
      assert.ok(timeoutMs > 1000 && timeoutMs <= 1234, String(timeoutMs));
      assert.equal(jobs[0]?.maxLogBytes, 99);
      if (result.status === "built") assert.equal(result.logTruncated, true);
    },
    { timeoutMs: 1234, maxLogBytes: 99 },
  );
});

/** A real process, on every system: Node with a program in one argument. */
const job = (program: string, over: Partial<BuildJob> = {}): BuildJob => ({
  command: process.execPath,
  args: ["-e", program, "a b", "$(echo hi)"],
  cwd: tmpdir(),
  env: {},
  timeoutMs: 10_000,
  maxLogBytes: 1_000_000,
  ...over,
});
const WAITS = "setTimeout(() => {}, 30000);";

test("findOnPath finds the executable in PATH order, and nothing otherwise", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-bin-"));
  const bin = join(dir, process.platform === "win32" ? "latexmk.exe" : "latexmk");
  await writeFile(bin, "");
  await chmod(bin, 0o755);
  try {
    assert.equal(findOnPath("latexmk", ["/nonexistent", dir].join(delimiter)), bin);
    assert.equal(findOnPath("tectonic", dir), undefined);
    assert.equal(findOnPath("latexmk", undefined), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runBuild: no shell (arguments arrive verbatim), cwd honoured, exit status and output captured", async () => {
  const dir = realpathSync.native(await mkdtemp(join(tmpdir(), "wb-run-")));
  try {
    const run = await runBuild(
      job(
        'console.log(process.cwd()); for (const a of process.argv.slice(1)) console.log("arg:" + a); console.error("oops"); process.exitCode = 3;',
        { cwd: dir },
      ),
    );
    assert.equal(run.exit, 3);
    assert.match(run.log, /arg:a b\narg:\$\(echo hi\)/);
    assert.match(run.log, /oops/);
    assert.ok(run.log.includes(`${dir}\n`));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("runBuild: the log keeps the last bytes and says it was cut", async () => {
  const run = await runBuild(
    job('for (let i = 0; i < 200; i += 1) console.log("line-" + i); console.log("THE-END");', {
      maxLogBytes: 100,
    }),
  );
  assert.equal(run.logTruncated, true);
  assert.ok(Buffer.byteLength(run.log) <= 100);
  assert.match(run.log, /THE-END/);
  assert.doesNotMatch(run.log, /line-0\n/);
});

test("runBuild: the time limit kills the process and its children", async () => {
  const started = Date.now();
  // The child holds the output open: the run ends only when both have ended.
  const run = await runBuild(
    job(
      `require("node:child_process").spawn(process.execPath, ["-e", "${WAITS}"], { stdio: "inherit" }); ${WAITS}`,
      { timeoutMs: 1000 },
    ),
  );
  assert.equal(run.timedOut, true);
  // Windows has no signals: what was ended there has a number.
  if (process.platform !== "win32") assert.equal(run.exit, null);
  assert.ok(Date.now() - started < 10_000);
});

test("runBuild: the signal cancels", async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 100);
  const run = await runBuild(job(WAITS, { signal: controller.signal }));
  assert.equal(run.cancelled, true);
});

test("runBuild: a command that cannot start is reported, not thrown", async () => {
  const run = await runBuild(job("", { command: "/nonexistent/latexmk" }));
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

// The plain engine route: the steps, with fakes that leave the files the real tools leave.
const only =
  (...names: string[]) =>
  (n: string) =>
    names.includes(n) ? `/usr/bin/${n}` : undefined;
const outOf = (job: BuildJob) =>
  (job.args.find((a) => a.startsWith("-output-directory=")) as string).slice(18);

/** Engine passes write `main.aux` (and `.bcf` when told); everything else is recorded in `jobs`. */
function plainRunner(
  jobs: BuildJob[],
  how: {
    aux?: (pass: number) => string;
    log?: (pass: number) => string;
    bcf?: boolean;
    bibExit?: number;
    engineExit?: (pass: number) => number;
  } = {},
): Toolchain["run"] {
  let pass = 0;
  return async (job) => {
    jobs.push(job);
    if (job.command.endsWith("bibtex") || job.command.endsWith("biber"))
      return ok({ exit: how.bibExit ?? 0, log: "bib output\n" });
    pass++;
    const dir = outOf(job);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "main.aux"), how.aux?.(pass) ?? "\\relax\n");
    if (how.bcf === true) await writeFile(join(dir, "main.bcf"), "<bcf/>");
    const exit = how.engineExit?.(pass) ?? 0;
    if (exit === 0) await writeFile(join(dir, "main.pdf"), "%PDF-1.5\n");
    return ok({ exit, log: how.log?.(pass) ?? "engine says nothing\n" });
  };
}

test("engine choice: pdflatex by default, the magic comment, an explicit engine, a named tool", () => {
  const all = only("pdflatex", "xelatex", "lualatex");
  assert.equal(chooseTool(all)?.tool, "pdflatex");
  assert.equal(chooseTool(all, { engine: "xelatex", explicit: true })?.tool, "xelatex");
  assert.equal(chooseTool(all, { tool: "lualatex" })?.tool, "lualatex");
  // The default engine missing: the first other one; an explicit one missing: nothing.
  assert.equal(chooseTool(only("xelatex"))?.tool, "xelatex");
  assert.equal(chooseTool(only("xelatex"), { engine: "pdflatex", explicit: true }), undefined);
  // latexmk is told the engine; Tectonic is passed over for a plain engine of the name asked for.
  const withMk = chooseTool(only("latexmk", "pdflatex"), { engine: "xelatex", explicit: true });
  assert.deepEqual(withMk, { tool: "latexmk", command: "/usr/bin/latexmk", engine: "xelatex" });
  assert.equal(
    chooseTool(only("tectonic", "lualatex"), { engine: "lualatex", explicit: true })?.tool,
    "lualatex",
  );
  assert.equal(
    chooseTool(only("tectonic"), { engine: "lualatex", explicit: true })?.tool,
    "tectonic",
  );
  assert.equal(chooseTool(only("tectonic", "pdflatex"))?.tool, "tectonic");
  assert.equal(chooseTool(only(), { tool: "latexmk" }), undefined);
});

test("magic comment: program = engine in the first lines, any case, other values ignored", () => {
  assert.equal(magicEngine("% !TEX program = xelatex\n\\documentclass{article}"), "xelatex");
  assert.equal(magicEngine("%!TeX TS-program = LuaLaTeX \n"), "lualatex");
  assert.equal(magicEngine("% !TEX program = latex\n"), undefined);
  assert.equal(magicEngine(`${"\n".repeat(30)}% !TEX program = xelatex\n`), undefined);
  assert.equal(magicEngine("\\documentclass{article}\n"), undefined);
});

test("plain engine argv: fixed, shell escape off, output folder, the base name last", () => {
  assert.deepEqual(buildArgs("xelatex", "/o", "a b;rm.tex"), [
    "-interaction=nonstopmode",
    "-halt-on-error",
    "-file-line-error",
    NO_COMMANDS,
    "-synctex=1",
    "-output-directory=/o",
    "a b;rm.tex",
  ]);
  assert.ok(buildArgs("latexmk", "/o", "m.tex", "xelatex").includes("-pdfxe"));
  assert.ok(buildArgs("latexmk", "/o", "m.tex", "lualatex").includes("-pdflua"));
  assert.ok(buildArgs("latexmk", "/o", "m.tex").includes("-pdf"));
});

test("a document with no bibliography and nothing to settle takes one engine pass", () => {
  const jobs: BuildJob[] = [];
  return withService(
    { find: only("pdflatex", "bibtex"), run: plainRunner(jobs) },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      assert.equal(result.tool, "pdflatex");
      assert.deepEqual(
        result.steps?.map((s) => s.tool),
        ["pdflatex"],
      );
      assert.ok(jobs[0]?.args.includes(NO_COMMANDS));
      assert.equal(jobs[0]?.args.at(-1), "main.tex");
      assert.match(result.log, /==> pdflatex, pass 1/);
    },
  );
});

test("bibtex when the aux asks for data and a style; it runs in the build folder with BIBINPUTS on the manuscript's folder", () => {
  const jobs: BuildJob[] = [];
  return withService(
    {
      find: only("pdflatex", "bibtex"),
      run: plainRunner(jobs, {
        aux: (pass) =>
          pass === 1 ? "\\citation{a}\n\\bibstyle{plain}\n\\bibdata{refs}\n" : "\\bibcite{a}{1}\n",
      }),
    },
    async ({ service, root }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      // Engine, bibtex, then passes until the aux stops changing: pass 3 leaves it as pass 2 did.
      assert.deepEqual(
        jobs.map((j) => j.command.split("/").at(-1)),
        ["pdflatex", "bibtex", "pdflatex", "pdflatex"],
      );
      const bib = jobs[1] as BuildJob;
      assert.deepEqual(bib.args, ["main"]);
      assert.equal(bib.cwd, outOf(jobs[0] as BuildJob));
      const folder = join(await import("node:fs").then((f) => f.realpathSync(root)), "paper");
      assert.equal(bib.env.BIBINPUTS, `${folder}${delimiter}`);
      assert.equal(bib.env.BSTINPUTS, `${folder}${delimiter}`);
    },
  );
});

test("biber when the pass made a .bcf; a missing bibtex or biber fails, naming it", async () => {
  await withService(
    { find: only("pdflatex", "biber"), run: plainRunner([], { bcf: true }) },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "built");
      if (result.status === "built")
        assert.deepEqual(
          result.steps?.map((s) => s.tool),
          // The fake leaves the aux as it was, so the one pass after biber settles it.
          ["pdflatex", "biber", "pdflatex"],
        );
    },
  );
  await withService(
    { find: only("pdflatex"), run: plainRunner([], { bcf: true }) },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status !== "failed") return;
      assert.match(result.reason, /biber is needed .* not found/);
      assert.equal(result.cause, "not_started");
    },
  );
  await withService(
    {
      find: only("pdflatex"),
      run: plainRunner([], { aux: () => "\\bibstyle{plain}\n\\bibdata{refs}\n" }),
    },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status === "failed") assert.match(result.reason, /^bibtex is needed/);
    },
  );
});

test("bibtex warnings (exit 1) go on; an error (exit 2) stops the build at bibtex", async () => {
  const aux = () => "\\bibstyle{plain}\n\\bibdata{refs}\n";
  await withService(
    { find: only("pdflatex", "bibtex"), run: plainRunner([], { aux, bibExit: 1 }) },
    async ({ service }) =>
      assert.equal((await service.build({ path: "paper/main.tex" })).status, "built"),
  );
  await withService(
    { find: only("pdflatex", "bibtex"), run: plainRunner([], { aux, bibExit: 2 }) },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status === "failed")
        assert.match(result.reason, /^bibtex stopped with exit status 2/);
    },
  );
});

test("reruns stop at the limit and the log says so; a rerun message is read from the log", () => {
  const jobs: BuildJob[] = [];
  return withService(
    {
      find: only("pdflatex"),
      run: plainRunner(jobs, {
        log: () =>
          "LaTeX Warning: Label(s) may have changed. Rerun to get cross-references right.\n",
      }),
    },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      assert.equal(jobs.length, MAX_ENGINE_PASSES);
      assert.match(result.log, new RegExp(`stopped after ${MAX_ENGINE_PASSES} engine passes`));
    },
  );
});

test("a changed aux asks for a pass, an unchanged one does not; undefined references on a first pass ask for one", async () => {
  const jobs: BuildJob[] = [];
  await withService(
    {
      find: only("pdflatex"),
      run: plainRunner(jobs, { aux: (pass) => `\\newlabel{a}{{${Math.min(pass, 2)}}}\n` }),
    },
    async ({ service }) => {
      await service.build({ path: "paper/main.tex" });
      // Pass 1 (no rerun asked), so one pass.
      assert.equal(jobs.length, 1);
    },
  );
  const jobs2: BuildJob[] = [];
  await withService(
    {
      find: only("pdflatex"),
      run: plainRunner(jobs2, {
        aux: () => "\\newlabel{a}{{1}}\n",
        log: (pass) =>
          pass === 1 ? "LaTeX Warning: There were undefined references.\n" : "fine\n",
      }),
    },
    async ({ service }) => {
      await service.build({ path: "paper/main.tex" });
      assert.equal(jobs2.length, 2);
    },
  );
});

const slowEngine =
  (jobs: BuildJob[], ms: number): Toolchain["run"] =>
  async (job) => {
    jobs.push(job);
    await new Promise((r) => setTimeout(r, ms));
    const dir = outOf(jobs[0] as BuildJob);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "main.aux"), "\\bibstyle{plain}\n\\bibdata{refs}\n");
    return ok();
  };

test("one time limit for the whole sequence: a later step gets what is left", () => {
  const jobs: BuildJob[] = [];
  return withService(
    { find: only("pdflatex", "bibtex"), run: slowEngine(jobs, 80) },
    async ({ service }) => {
      await service.build({ path: "paper/main.tex" });
      assert.ok(jobs.length >= 2);
      assert.equal((jobs[0] as BuildJob).timeoutMs <= 60_000, true);
      assert.ok((jobs[1] as BuildJob).timeoutMs <= (jobs[0] as BuildJob).timeoutMs - 70);
    },
    { timeoutMs: 60_000 },
  );
});

test("an exhausted limit stops the sequence before the next step: timeout, naming that step", () => {
  const jobs: BuildJob[] = [];
  return withService(
    { find: only("pdflatex", "bibtex"), run: slowEngine(jobs, 150) },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(jobs.length, 1);
      assert.equal(result.status, "failed");
      if (result.status !== "failed") return;
      assert.equal(result.cause, "timeout");
      assert.match(result.reason, /^bibtex was stopped after the time limit/);
    },
    { timeoutMs: 50 },
  );
});

test("an engine error stops the sequence at that pass and reports its error line", () =>
  withService(
    {
      find: only("pdflatex", "bibtex"),
      run: plainRunner([], {
        engineExit: () => 1,
        log: () => "./main.tex:3: Undefined control sequence.\n",
      }),
    },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status !== "failed") return;
      assert.deepEqual(result.errors, ["./main.tex:3: Undefined control sequence."]);
      assert.equal(result.tool, "pdflatex");
      assert.equal(result.steps?.length, 1);
    },
  ));

test("the log keeps the same byte cap over the steps together", () =>
  withService(
    {
      find: only("pdflatex"),
      run: plainRunner([], { log: () => `${"x".repeat(5000)}THE-END\n` }),
    },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "built");
      if (result.status !== "built") return;
      assert.ok(Buffer.byteLength(result.log) <= 1000);
      assert.equal(result.logTruncated, true);
      assert.match(result.log, /THE-END/);
    },
    { maxLogBytes: 1000 },
  ));

test("an unavailable toolchain names what was looked for, and a named tool that is absent says so", () =>
  withService(
    { find: () => undefined, run: async () => assert.fail("no process") },
    async ({ service }) => {
      const none = await service.build({ path: "paper/main.tex" });
      assert.equal(none.status, "toolchain_unavailable");
      if (none.status === "toolchain_unavailable")
        for (const name of ["latexmk", "Tectonic", "pdflatex", "xelatex", "lualatex"])
          assert.match(none.reason, new RegExp(name));
      const named = await service.build({ path: "paper/main.tex", tool: "latexmk" });
      if (named.status === "toolchain_unavailable")
        assert.match(named.reason, /asked to use latexmk/);
      else assert.fail("expected unavailable");
    },
  ));

test("the files a LaTeX does not have are read from its log, once each; a figure is not one of them", () => {
  assert.deepEqual(
    lackedTexFiles(
      "! LaTeX Error: File `biblatex.sty' not found.\nFile `biblatex.sty' not found\n" +
        "! LaTeX Error: File `figure.pdf' not found.\nI couldn't open style file plainnat.bst\n",
    ),
    ["biblatex.sty", "plainnat.bst"],
  );
  // What babel and TeX say of a language and of a font names no file.
  assert.deepEqual(
    lackedTexFiles(
      "/tex/babel.sty:4330: Package babel Error: Unknown option 'spanish'.\n" +
        "./two.tex:124: Font \\csname\\endcsname=DSSerifUni at 12.24pt not loadable: Metric (TFM) file not found.\n",
    ),
    ["spanish.ldf", "DSSerifUni.tfm"],
  );
});

test("a package the LaTeX does not have is said with the command that installs it", async () => {
  await withService(
    {
      find: (name) => (name === "pdflatex" ? "/usr/bin/pdflatex" : undefined),
      run: async () => ok({ exit: 1, log: "! LaTeX Error: File `biblatex.sty' not found.\n" }),
    },
    async ({ service }) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status !== "failed") return;
      assert.deepEqual(result.lacks, {
        files: ["biblatex.sty"],
        command: "sudo dnf install 'tex(biblatex.sty)'",
      });
    },
    { system: { family: "fedora", name: "Fedora Linux 44" } },
  );
});

test("Tectonic with no Biber, or with that of the system, is said as such, with no command that would not help", async () => {
  // What Tectonic 0.17.0 prints with none, and with the Biber 2.22 of Fedora 44.
  for (const said of [
    "error: No such file or directory (os error 2)\n",
    "error: the external tool exited with an error code; its stdout was:\nERROR - Error: Found biblatex control file version 3.8, expected version 3.11.\nThis means that your biber (2.22) and biblatex (3.17) versions are incompatible.\n",
  ])
    await withService(
      {
        find: (name) => (name === "tectonic" ? "/usr/bin/tectonic" : undefined),
        run: async () => ok({ exit: 1, log: `note: Running external tool biber ...\n${said}` }),
      },
      async ({ service }) => {
        const result = await service.build({ path: "paper/main.tex" });
        assert.equal(result.status, "failed");
        if (result.status !== "failed") return;
        assert.equal(result.cause, "not_started");
        assert.match(result.reason, /backend=bibtex/);
        assert.deepEqual(result.errors, []);
        assert.deepEqual(result.lacks, { files: [], program: "biber", tectonic: true });
      },
    );
});
