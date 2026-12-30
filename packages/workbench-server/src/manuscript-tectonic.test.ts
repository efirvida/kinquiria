/**
 * The managed Tectonic as a route of the build (ADR-0066 second amendment of 2026-12-07): an environment found on the
 * computer is used; the managed Tectonic is the route when none is found; a request that names the tool takes it
 * anyway. Its package cache is the application's own folder, set by `TECTONIC_CACHE_DIR`. The tools are stand-ins.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createToolchainReport } from "./latex-environment.js";
import { createManuscriptService } from "./manuscript.js";
import type { BuildJob, BuildRun, Toolchain } from "./manuscript-build.js";
import type { TectonicStatus } from "./tectonic-tool.js";

const NOW = new Date("2026-12-08T12:00:00.000Z");
const MANAGED = "/app/tools/tectonic/bin/tectonic";
const CACHE = "/app/tools/tectonic/cache";

const ok = (over: Partial<BuildRun> = {}): BuildRun => ({
  exit: 0,
  timedOut: false,
  cancelled: false,
  log: "",
  logTruncated: false,
  ...over,
});

/** A managed tool that is, or is not, in place. */
const managed = (installed: boolean) => ({
  cacheDir: CACHE,
  binary: async () => (installed ? MANAGED : undefined),
  status: async (): Promise<TectonicStatus> => ({
    installed,
    keptIn: "/app/tools/tectonic",
    cacheDir: CACHE,
    release: { version: "0.17.0", host: "github.com", bytes: 10151914 },
    ...(installed
      ? { path: MANAGED, version: "0.17.0", programBytes: 26401904, cacheBytes: 1234 }
      : {}),
  }),
});

async function withService(
  onPath: readonly string[],
  tool: ReturnType<typeof managed>,
  jobs: BuildJob[],
  run: (
    service: ReturnType<typeof createManuscriptService> & {
      toolchain: ReturnType<typeof createToolchainReport>;
    },
  ) => Promise<void>,
  extra: {
    stored?: "pdflatex" | "xelatex";
    prefers?: boolean;
    answer?: Partial<BuildRun>;
    main?: string;
  } = {},
) {
  const root = await mkdtemp(join(tmpdir(), "wb-tectonic-route-"));
  await mkdir(join(root, "paper"), { recursive: true });
  await writeFile(
    join(root, "paper", "main.tex"),
    extra.main ?? "\\documentclass{article}\\begin{document}x\\end{document}\n",
  );
  const toolchain: Toolchain = {
    find: (name) => (onPath.includes(name) ? `/usr/bin/${name}` : undefined),
    run: async (job) => {
      jobs.push(job);
      const dir =
        job.args.find((a) => a.startsWith("-output-directory="))?.slice(18) ??
        (job.args[job.args.indexOf("--outdir") + 1] as string);
      await mkdir(dir, { recursive: true });
      if (extra.answer?.exit === undefined) await writeFile(join(dir, "main.pdf"), "%PDF-1.5\n");
      return ok(extra.answer);
    },
    version: async (path) => (path === MANAGED ? "Tectonic 0.17.0\n" : `${path} 1.0\n`),
  };
  const service = createManuscriptService({
    projectDir: root,
    now: () => NOW,
    changed: () => {},
    toolchain,
    env: { PATH: "/usr/bin" },
    managed: tool,
    prefersManaged: () => extra.prefers === true,
    ...(extra.stored === undefined ? {} : { storedEngine: () => extra.stored }),
  });
  try {
    await run({
      ...service,
      toolchain: createToolchainReport({
        toolchain,
        managed: tool,
        prefersManaged: () => extra.prefers === true,
      }),
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("toolchain: with nothing on PATH the installed managed Tectonic is the route and the report says what is kept", async () => {
  await withService([], managed(true), [], async (service) => {
    const report = await service.toolchain({});
    assert.deepEqual(report.route, { tool: "tectonic", path: MANAGED });
    assert.deepEqual(report.distribution, { name: "Tectonic" });
    assert.deepEqual(report.drivers, []);
    assert.deepEqual(report.managed, {
      installed: true,
      inUse: true,
      keptIn: "/app/tools/tectonic",
      cacheDir: CACHE,
      path: MANAGED,
      version: "0.17.0",
      programBytes: 26401904,
      cacheBytes: 1234,
      release: { version: "0.17.0", host: "github.com", bytes: 10151914 },
    });
  });
});

test("toolchain: with nothing on PATH and nothing installed there is no route, and the release is said", async () => {
  await withService([], managed(false), [], async (service) => {
    const report = await service.toolchain({});
    assert.equal(report.route, undefined);
    assert.equal(report.managed?.installed, false);
    assert.equal(report.managed?.inUse, false);
    assert.equal(report.managed?.release?.bytes, 10151914);
  });
});

test("toolchain: an environment found on the computer wins over the managed Tectonic, which is then not in use", async () => {
  await withService(["pdflatex", "bibtex"], managed(true), [], async (service) => {
    const report = await service.toolchain({ refresh: true });
    assert.equal(report.route?.tool, "pdflatex");
    assert.equal(report.managed?.installed, true);
    assert.equal(report.managed?.inUse, false);
  });
});

test("toolchain: the report follows an install without a refresh of PATH", async () => {
  let installed = false;
  const tool = {
    ...managed(false),
    binary: async () => (installed ? MANAGED : undefined),
    status: async () => managed(installed).status(),
  };
  await withService([], tool, [], async (service) => {
    assert.equal((await service.toolchain({})).route, undefined);
    installed = true;
    assert.equal((await service.toolchain({})).route?.tool, "tectonic");
  });
});

test("build: the managed Tectonic is the route when nothing is found, with its own cache folder and untrusted mode", async () => {
  const jobs: BuildJob[] = [];
  await withService([], managed(true), jobs, async (service) => {
    const result = await service.build({ path: "paper/main.tex" });
    assert.equal(result.status, "built", JSON.stringify(result));
    if (result.status === "built") assert.equal(result.tool, "tectonic");
    const job = jobs[0] as BuildJob;
    assert.equal(job.command, MANAGED);
    assert.equal(job.env.TECTONIC_CACHE_DIR, CACHE);
    assert.ok(job.args.includes("--untrusted"));
  });
});

test("build: an environment on the computer is used even when the managed Tectonic is installed", async () => {
  const jobs: BuildJob[] = [];
  await withService(["pdflatex"], managed(true), jobs, async (service) => {
    const result = await service.build({ path: "paper/main.tex" });
    assert.equal(result.status, "built");
    assert.equal(jobs[0]?.command, "/usr/bin/pdflatex");
    assert.equal(jobs[0]?.env.TECTONIC_CACHE_DIR, undefined);
  });
});

test("build: a request that names tectonic takes the managed one even when an environment is found", async () => {
  const jobs: BuildJob[] = [];
  await withService(["pdflatex", "latexmk"], managed(true), jobs, async (service) => {
    const result = await service.build({ path: "paper/main.tex", tool: "tectonic" });
    assert.equal(result.status, "built");
    assert.equal(jobs[0]?.command, MANAGED);
    assert.equal(jobs[0]?.env.TECTONIC_CACHE_DIR, CACHE);
  });
});

test("build: a Tectonic found on PATH keeps the person's own cache: the variable is not set", async () => {
  const jobs: BuildJob[] = [];
  await withService(["tectonic"], managed(true), jobs, async (service) => {
    await service.build({ path: "paper/main.tex" });
    assert.equal(jobs[0]?.command, "/usr/bin/tectonic");
    assert.equal(jobs[0]?.env.TECTONIC_CACHE_DIR, undefined);
  });
});

test("build: nothing found and nothing installed says to set LaTeX up, and runs nothing", async () => {
  const jobs: BuildJob[] = [];
  await withService([], managed(false), jobs, async (service) => {
    const result = await service.build({ path: "paper/main.tex" });
    assert.equal(result.status, "toolchain_unavailable");
    if (result.status === "toolchain_unavailable") assert.match(result.reason, /Settings, Writing/);
    assert.equal(jobs.length, 0);
  });
});

test("build: Tectonic compiles with XeTeX only, and the result says when the manuscript asked for another engine", async () => {
  const jobs: BuildJob[] = [];
  await withService(
    [],
    managed(true),
    jobs,
    async (service) => {
      const asked = await service.build({ path: "paper/main.tex", engine: "pdflatex" });
      assert.equal(asked.status, "built");
      if (asked.status === "built")
        assert.match((asked.bibliographyNotes ?? []).join(" "), /XeTeX.*pdflatex|pdflatex.*XeTeX/);
      const magic = await service.build({ path: "paper/main.tex" });
      if (magic.status === "built")
        assert.match((magic.bibliographyNotes ?? []).join(" "), /lualatex/);
    },
    {
      main: "% !TEX program = lualatex\n\\documentclass{article}\\begin{document}x\\end{document}\n",
    },
  );
});

test("build: the engine stored in the settings is not an engine the managed Tectonic ignores: no note, XeTeX is all it has", async () => {
  const jobs: BuildJob[] = [];
  await withService(
    [],
    managed(true),
    jobs,
    async (service) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "built");
      if (result.status === "built") assert.equal(result.bibliographyNotes, undefined);
      assert.equal(jobs[0]?.command, MANAGED);
    },
    { stored: "pdflatex" },
  );
});

test("build: Tectonic that cannot fetch a package says the network is the reason, in words", async () => {
  const jobs: BuildJob[] = [];
  await withService(
    [],
    managed(true),
    jobs,
    async (service) => {
      const result = await service.build({ path: "paper/main.tex" });
      assert.equal(result.status, "failed");
      if (result.status !== "failed") return;
      assert.match(result.reason, /network/i);
      assert.match(result.reason, /Tectonic/);
      assert.match(result.reason, /already (kept|in the cache)/);
      // The line Tectonic itself gave is among the errors.
      assert.ok(result.errors.some((line) => /couldn't get it from the internet/.test(line)));
    },
    {
      answer: {
        exit: 1,
        // What the managed Tectonic printed on this machine with an empty cache and an unreachable proxy (exit 101).
        log: "\nthread 'main' (1393582) panicked at src/config.rs:154:18:\ncalled `Result::unwrap()` on an `Err` value: this bundle isn't cached, and we couldn't get it from the internet. Error: error sending request for url (https://relay.fullyjustified.net/default_bundle_v33.tar.index.gz)\nnote: run with `RUST_BACKTRACE=1` environment variable to display a backtrace\n",
      },
    },
  );
});

test("the application's Tectonic builds beside a LaTeX of the person's own when they chose it, and only when it is there", async () => {
  const jobs: BuildJob[] = [];
  const main = { path: "paper/main.tex" };
  await withService(
    ["pdflatex", "latexmk"],
    managed(true),
    jobs,
    async (service) => {
      assert.equal((await service.build(main)).status, "built");
      assert.equal(jobs[0]?.command, MANAGED);
      const report = await service.toolchain({ refresh: true });
      assert.equal(report.managed?.inUse, true);
      assert.deepEqual(
        report.engines.map((tool) => tool.name),
        ["pdflatex"],
      );
    },
    { prefers: true },
  );
  jobs.length = 0;
  await withService(
    ["pdflatex"],
    managed(false),
    jobs,
    async (service) => {
      await service.build(main);
      assert.equal(jobs[0]?.command, "/usr/bin/pdflatex");
    },
    { prefers: true },
  );
});
