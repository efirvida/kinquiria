/** Analyses run again for a review, with a stand-in for the kernel that says what each gives (ADR-0079 decision 5). */
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { comparesByItself } from "./compares-itself.js";
import type { NbOutput } from "./ipynb.js";
import type { KernelSessions } from "./kernel-sessions.js";
import type { RunFile, RunStatus } from "./notebook.js";
import { type AskedAgain, createResultsCheck } from "./results-check.js";
import { withRuns } from "./review-again.js";

const HOUR = 3_600_000;
interface Running {
  readonly folder: string;
  readonly path: string;
  readonly source: string;
  output(output: NbOutput): void;
}
type Kernel = (running: Running) => RunStatus | undefined | Promise<RunStatus | undefined>;

/** A project with these files; what an analysis writes is what `opened` says of it. */
async function withProject(
  files: Readonly<Record<string, string>>,
  opened: Readonly<Record<string, readonly RunFile[]>>,
  kernel: Kernel,
  use: (project: {
    readonly dir: string;
    readonly copies: string;
    again(
      asked?: Partial<AskedAgain>,
      limitMs?: number,
      stop?: AbortSignal,
    ): Promise<readonly (readonly [string, string, string])[]>;
  }) => Promise<void>,
  noKernel?: string,
): Promise<void> {
  const base = mkdtempSync(join(tmpdir(), "kq-again-"));
  const [dir, copies] = [join(base, "project"), join(base, "checks")];
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const kernelsIn = (folder: string) =>
    ({
      info: (session?: string) =>
        session !== undefined && noKernel !== undefined
          ? { available: false, reason: noKernel }
          : { available: true },
      close() {},
      want() {},
      shutdown: () => ({ stopped: true }),
      input() {},
      start(session, source, on, options) {
        options?.limit?.over.addEventListener("abort", () => on.done("cancelled", undefined));
        const path = session.replace("check:", "");
        void Promise.resolve(
          kernel({ folder, path, source, output: (output) => on.output(output) }),
        ).then((status) => on.done(status ?? "ok", undefined));
        return "run";
      },
    }) as Partial<KernelSessions> as KernelSessions;
  const service = createResultsCheck({
    projectDir: dir,
    copies,
    kernelsIn,
    code: async (path, bytes) => {
      const text = bytes.toString("utf8");
      if (!path.endsWith(".ipynb")) return { parts: [{ source: text }] };
      const cells: { id: string; source: string }[] = JSON.parse(text).cells;
      return {
        parts: cells.map(({ id, source }, index) => ({
          source,
          cell: { id, index, mayFail: false },
        })),
      };
    },
    analyses: async () => Object.keys(files).filter((path) => /\.(py|ipynb)$/.test(path)),
    files: async (path) => opened[path] ?? [],
    wasWhole: () => true,
    isOriginal: () => false,
    now: () => new Date(),
    changed() {},
  });
  try {
    await use({
      dir,
      copies,
      async again(asked = {}, limitMs = HOUR, stop = new AbortController().signal) {
        const what = { analyses: [], kept: [], ...asked };
        const ran = await service.again(what, stop, limitMs);
        const evidence = withRuns([], what, { ...ran, minutes: 30, frozen: new Map() });
        return evidence.map(({ kind, outcome, how }) => [kind, outcome, how] as const);
      },
    });
  } finally {
    await service.close();
    rmSync(base, { recursive: true, force: true });
  }
}
const wrote = (...paths: string[]): RunFile[] => paths.map((path) => ({ path, role: "written" }));
const notebook = (outputs: readonly object[]): string =>
  JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {},
    cells: [{ cell_type: "code", id: "a", metadata: {}, source: "x", execution_count: 1, outputs }],
  });
const stream = (name: "stdout" | "stderr", text: string) =>
  ({ output_type: "stream", name, text }) as const;
const picture = {
  output_type: "display_data",
  metadata: {},
  data: { "image/png": "iVBORw0KGgo=" },
} as const;

test("what runs is the code of the copy, though the person writes in the project meanwhile", async () => {
  const ran: string[] = [];
  let dir = "";
  await withProject(
    { "a.py": "first", "b.py": "as it was read" },
    {},
    ({ path, source }) => {
      ran.push(source);
      if (path === "a.py") writeFileSync(join(dir, "b.py"), "written meanwhile");
      return "ok";
    },
    async (project) => {
      dir = project.dir;
      await project.again({ analyses: ["a.py", "b.py"] });
    },
  );
  assert.deepEqual(ran, ["first", "as it was read"]);
});

test("a run in the copy writes on nothing that a link of the project leads to", () =>
  withProject(
    { "a.py": "a", "data/own.csv": "1" },
    {},
    ({ folder }) => {
      assert.equal(readFileSync(join(folder, "results/out.csv"), "utf8"), "original");
      assert.equal(readFileSync(join(folder, "same/own.csv"), "utf8"), "1");
      writeFileSync(join(folder, "results/out.csv"), "another");
      writeFileSync(join(folder, "same/own.csv"), "2");
      return "ok";
    },
    async ({ dir, again }) => {
      const scratch = join(dirname(dir), "scratch");
      mkdirSync(scratch);
      writeFileSync(join(scratch, "out.csv"), "original");
      symlinkSync(scratch, join(scratch, "itself"), "junction");
      symlinkSync(scratch, join(dir, "results"), "junction");
      symlinkSync(join(dir, "data"), join(dir, "same"), "junction");
      const [first] = await again({ analyses: ["a.py"] });
      assert.match(first?.[2] ?? "", /was run again/);
      assert.equal(readFileSync(join(scratch, "out.csv"), "utf8"), "original");
      assert.equal(readFileSync(join(dir, "data/own.csv"), "utf8"), "1");
      // One that leads to where the project is would copy it for ever.
      symlinkSync(dirname(dir), join(dir, "up"), "junction");
      const [refused] = await again({ analyses: ["a.py"] });
      assert.equal(refused?.[1], "not_checked");
      assert.match(refused?.[2] ?? "", /up is a link to a folder that has the project inside/);
    },
  ));

test("a file that is not written again is a result that did not come out, whatever its kind", () =>
  withProject(
    { "a.py": "a", "n.csv": "k,v\na,1\n", "fit.json": '{"b": 0.75}' },
    { "a.py": wrote("n.csv", "fit.json") },
    ({ folder }) => {
      assert.equal(existsSync(join(folder, "n.csv")), false);
      writeFileSync(join(folder, "n.csv"), "k,v\na,1\n");
      return "ok";
    },
    async ({ again }) => {
      const [first] = await again({ analyses: ["a.py"] });
      assert.equal(first?.[1], "failed");
      assert.match(first?.[2] ?? "", /fit\.json did not come out\. The same: n\.csv\./);
    },
  ));

test("a warning said once moves no result, and a time that is another is no other result", async () => {
  const outcome = async (was: readonly object[], now: readonly NbOutput[]) => {
    let first: readonly [string, string, string] | undefined;
    await withProject(
      { "n.ipynb": notebook(was) },
      {},
      ({ output }) => {
        for (const one of now) output(one);
        return "ok";
      },
      async ({ again }) => {
        [first] = await again({ analyses: ["n.ipynb"] });
      },
    );
    return first?.[1];
  };
  const out = (text: string) => stream("stdout", text);
  assert.equal(await outcome([stream("stderr", "building fonts"), picture], [picture]), "passed");
  assert.equal(
    await outcome([out("a 1\n"), stream("stderr", "w"), out("b 2\n")], [out("a 1\nb 2\n")]),
    "passed",
  );
  assert.equal(await outcome([out("took 1.21 s")], [out("took 1.35 s")]), "not_checked");
  assert.equal(await outcome([out("2026-01-02 10:11")], [out("2026-03-04 09:00")]), "not_checked");
  assert.equal(
    await outcome([out("p = 0.03 in 2 s")], [out("p = 0.04 in 3 s")]),
    "failed",
    "the time does not hide the number",
  );
  assert.equal(await outcome([out("p = 0.03")], [out("p = nan")]), "failed");
  assert.equal(await outcome([out("p = nan")], [out("p = nan")]), "passed");
});

test("what cannot run here, or had no time, is not checked", async () => {
  const files = { "a.py": "a" };
  await withProject(
    files,
    {},
    () => "ok",
    async ({ again }) => {
      const found = await again({ analyses: ["a.py"] });
      assert.deepEqual(
        found.map(([kind, outcome]) => [kind, outcome]),
        [["reproduction", "not_checked"]],
      );
      assert.match(found[0]?.[2] ?? "", /could not be run here: there is no kernel for R/);
    },
    "there is no kernel for R",
  );
  await withProject(
    files,
    {},
    () => new Promise<never>(() => undefined),
    async ({ again, copies }) => {
      const [first] = await again({ analyses: ["a.py"] }, 30);
      assert.match(first?.[2] ?? "", /had not ended after 30 minutes/);
      assert.deepEqual(readdirSync(copies), []);
    },
  );
});

test("a kept result that nothing is laid beside is named", () =>
  withProject(
    { "a.py": "a" },
    {},
    () => "ok",
    async ({ again }) => {
      const [first] = await again({ kept: [".kinquiria/outputs/lost.csv"] });
      assert.equal(first?.[1], "not_checked");
      assert.match(first?.[2] ?? "", /no analysis of the project is known to give it: lost\.csv/);
    },
  ));

test("the copy of an application that ended before removing it goes, and that of one that lives stays", async () => {
  await withProject(
    { "a.py": "a" },
    {},
    () => "ok",
    async ({ copies, dir }) => {
      const name = (pid: number) => `0123456789abcdef-${pid}-abcdef`;
      for (const pid of [2 ** 30, process.pid])
        mkdirSync(join(copies, name(pid)), { recursive: true });
      const next = createResultsCheck({
        projectDir: dir,
        copies,
        kernelsIn: () => ({ info: () => ({ available: true }), close() {} }) as never,
        code: async () => ({ parts: [] }),
        analyses: async () => ["a.py"],
        files: async () => [],
        wasWhole: () => true,
        isOriginal: () => false,
        now: () => new Date(),
        changed() {},
      });
      await next.again({ analyses: ["a.py"], kept: [] }, new AbortController().signal, HOUR);
      assert.deepEqual(readdirSync(copies), [name(process.pid)]);
    },
  );
});

test("only an assertion that runs makes a known case say something", () => {
  for (const code of [
    "assert abs(x - 2) < 0.01",
    "np.testing.assert_allclose(a, b)",
    "def check():\n    assert a == b\n\ncheck()",
    "if abs(x - 2) > 0.01:\n    sys.exit(1)",
    "if abs(x - 2) > 0.01:\n    raise AssertionError('far')",
    "class T(TestCase):\n    def test_it(self):\n        self.assertEqual(a, b)\n\nunittest.main()",
    "stopifnot(abs(x - 2) < 0.01)",
  ])
    assert.equal(comparesByItself(code), true, code);
  for (const code of [
    "# assert nothing\nprint(1)",
    "def test_x():\n    assert a == b\n",
    'if n < 0:\n    raise ValueError("n")',
    '"""We assert that it holds."""\nprint(1)',
    "print('assert')\nsys.exit(0)",
  ])
    assert.equal(comparesByItself(code), false, code);
});
