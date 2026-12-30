import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, it, test } from "node:test";
import { deflateSync } from "node:zlib";
import { pythonKernelAvailability } from "./kernel.js";
import type { RunFile } from "./notebook.js";
import { inOrder, madeAgain } from "./results-check.js";
import type { ResultsCheck } from "./results-check-methods.js";
import { compareKept } from "./results-compare.js";
import { withHarness } from "./test-support.js";

type Harness = Parameters<Parameters<typeof withHarness>[0]>[0];
const file = (path: string, role: RunFile["role"]): RunFile => ({ path, role });

test("an analysis runs after the ones that write what it reads, and what they write is made again", () => {
  const files = new Map([
    ["b.py", [file("clean.csv", "read"), file("fit.csv", "written")]],
    ["a.ipynb", [file("fit.csv", "read")]],
    [
      "z.py",
      [
        file("raw.csv", "read"),
        file("clean.csv", "written"),
        file("log.txt", "read"),
        file("log.txt", "written"),
      ],
    ],
    ["alone.py", [file("else.csv", "written")]],
  ]);
  const order = inOrder(["a.ipynb"], files);
  assert.deepEqual(order, ["z.py", "b.py", "a.ipynb"]);
  // What one reads and writes itself stays: it can be where it begins.
  assert.deepEqual(madeAgain(order, files), ["clean.csv", "fit.csv"]);
  // Two that need each other have no order: each runs once.
  const round = new Map([
    ["a.py", [file("1", "read"), file("2", "written")]],
    ["b.py", [file("2", "read"), file("1", "written")]],
  ]);
  assert.deepEqual(inOrder(["a.py"], round).sort(), ["a.py", "b.py"]);
});

const chunk = (kind: string, data: Buffer): Buffer => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, Buffer.from(kind, "latin1"), data, Buffer.alloc(4)]);
};
const png = (pixels: string, words: string, level = 6): Buffer =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.from("shape")),
    chunk("tEXt", Buffer.from(words)),
    chunk("IDAT", deflateSync(Buffer.from(pixels), { level })),
    chunk("IEND", Buffer.alloc(0)),
  ]);

test("a picture is its pixels, and a number is its value", () => {
  const picture = (bytes: Buffer) => ({
    extension: "png",
    mime: "image/png",
    kind: "figure" as const,
    bytes,
  });
  const kept = png("0000111100001111", "made on Monday");
  assert.deepEqual(
    compareKept("image/png", kept, picture(png("0000111100001111", "made on Friday", 1))),
    { same: true },
  );
  assert.deepEqual(
    compareKept("image/png", kept, picture(png("0000111100001110", "made on Monday"))),
    { same: false },
  );

  const svg = (id: string, x: number) =>
    Buffer.from(
      `<svg><metadata>${id}</metadata><path id="${id}"/><use href="#${id}" x="${x}"/></svg>`,
    );
  const drawing = (bytes: Buffer) => ({
    extension: "svg",
    mime: "image/svg+xml",
    kind: "figure" as const,
    bytes,
  });
  assert.deepEqual(compareKept("image/svg+xml", svg("m1", 1), drawing(svg("m2", 1))), {
    same: true,
  });
  assert.deepEqual(compareKept("image/svg+xml", svg("m1", 1), drawing(svg("m1", 2))), {
    same: false,
  });

  const table = (text: string) => ({
    extension: "csv",
    mime: "text/csv",
    kind: "table" as const,
    bytes: Buffer.from(text),
  });
  const was = Buffer.from("name,value\na,0.3\nb,2\n");
  assert.deepEqual(
    compareKept("text/csv", was, table("name,value\na,0.30000000000000004\nb,2.0\n")),
    { same: true },
  );
  assert.deepEqual(compareKept("text/csv", was, table("name,value\na,0.3\nb,2.5\n")), {
    same: false,
    values: 2,
    changed: 1,
    most: 0.2,
  });
  assert.deepEqual(compareKept("text/csv", was, table("name,value\na,0.3\nb,none\n")), {
    same: false,
    values: 2,
    changed: 1,
  });
  // What adding in another order leaves is no change; a small number of its own is one.
  const near = (other: string) =>
    compareKept("text/csv", Buffer.from("v\n1\n0\n"), table(`v\n1\n${other}\n`)).same;
  assert.deepEqual(["5.5e-17", "-1e-16", "1e-9"].map(near), [true, true, false]);
  assert.deepEqual(compareKept("text/csv", was, table("name,other\na,0.3\nb,2\n")), {
    same: false,
  });
});

const availability = pythonKernelAvailability();
const python = { pythonKernel: { python: process.env.KINQUIRIA_PYTHON ?? "python3" } };

const put = async (h: Harness, path: string, text: string): Promise<void> => {
  const full = join(h.fixture.projectDir, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, text);
};
const show = (rows: string) =>
  `from IPython.display import HTML, display\ndisplay(HTML("<table><tr><th>n</th><th>v</th></tr>" + ${rows} + "</table>"))\n`;

async function until<T>(ask: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const answer = await ask();
    if (answer !== undefined) return answer;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("it did not get there");
}
/** Runs a script in the console and keeps the last thing it drew. */
async function keepFrom(h: Harness, path: string): Promise<string> {
  const run = await h.call("scripts.run", { path });
  assert.ok("runId" in run);
  const entry = await until(async () => {
    const { entries } = await h.call("console.read", { console: run.console });
    const mine = entries.find((one) => one.id === run.id);
    return mine?.status === "running" ? undefined : mine;
  });
  assert.equal(entry.status, "ok");
  const { artifact } = await h.call("console.keepOutput", {
    console: run.console,
    id: run.id,
    output: entry.outputs.length - 1,
  });
  return artifact.file;
}
const ended = (h: Harness): Promise<ResultsCheck> =>
  until(async () => {
    const { last } = await h.call("results.check.read", {});
    return last === undefined || last.state === "running" ? undefined : last;
  });
async function check(h: Harness): Promise<ResultsCheck> {
  assert.deepEqual(await h.call("results.check.start", {}), { started: true });
  return ended(h);
}

describe("a check of the kept results", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  it("runs what made them in a copy, in order, and says what is the same, another, or gone", () =>
    withHarness(async (h) => {
      await put(h, "data/raw.csv", "1\n2\n");
      await put(
        h,
        "analysis/z_clean.py",
        'open("data/clean.csv", "w").write(open("data/raw.csv").read())\n',
      );
      const row = "f\"<tr><td>sum</td><td>{sum(map(int, open('data/clean.csv')))}</td></tr>\"";
      await put(h, "analysis/fit.py", show(row));
      await put(
        h,
        "analysis/count.py",
        `import os\nn = 3\n${show('f"<tr><td>n</td><td>{n}</td></tr>"')}`,
      );
      await h.call("scripts.run", { path: "analysis/z_clean.py" });
      const fit = await keepFrom(h, "analysis/fit.py");
      const count = await keepFrom(h, "analysis/count.py");

      const before = await h.call("results.check.read", {});
      assert.deepEqual(
        before.analyses.map(({ path }) => path),
        ["analysis/count.py", "analysis/z_clean.py", "analysis/fit.py"],
      );
      assert.equal(before.analyses.flatMap(({ results }) => results).length, 2);

      const first = await check(h);
      assert.equal(first.state, "done");
      assert.deepEqual(
        first.analyses.map(({ path, state }) => [path, state]),
        [
          ["analysis/count.py", "ok"],
          ["analysis/z_clean.py", "ok"],
          ["analysis/fit.py", "ok"],
        ],
      );
      const outcomes = (last: ResultsCheck) =>
        Object.fromEntries(
          last.analyses.flatMap(({ results }) =>
            results.map((one) => [one.path.replace(/^.*\//, ""), one.outcome]),
          ),
        );
      assert.deepEqual(outcomes(first), { [fit]: "same", [count]: "same" });

      // The data changes and nobody runs the middle one again; the other loses the line that made its table.
      await put(h, "data/raw.csv", "1\n5\n");
      await put(h, "analysis/count.py", "n = 3\n");
      const second = await check(h);
      assert.deepEqual(outcomes(second), { [fit]: "different", [count]: "absent" });
      const result = second.analyses
        .flatMap(({ results }) => results)
        .find((one) => one.path.endsWith(fit));
      assert.equal(result?.values, 1);
      assert.equal(result?.changed, 1);
      assert.equal(result?.most, 0.5);
      const other = await h.call("results.check.other", { path: result?.path ?? "" });
      assert.deepEqual(other.table?.rows, [{ cells: [{ text: "sum" }, { text: "6", was: "3" }] }]);
      // Nothing of the person changed.
      assert.equal(readFileSync(join(h.fixture.projectDir, "data/clean.csv"), "utf8"), "1\n2\n");
      const { entries } = await h.call("console.read", { console: "1" });
      assert.equal(entries.length, 3);
    }, python));

  it("finds a result that rested on what a console remembered, and says the error and the cell of a notebook", () =>
    withHarness(async (h) => {
      const cell = (id: string, source: string, outputs: object[] = [], tags?: string[]) => ({
        cell_type: "code",
        id,
        metadata: tags === undefined ? {} : { tags },
        source,
        execution_count: null,
        outputs,
      });
      const html = "<table><tr><th>n</th></tr><tr><td>7</td></tr></table>";
      const drew = [{ output_type: "display_data", data: { "text/html": html }, metadata: {} }];
      await put(
        h,
        "analysis/lost.ipynb",
        JSON.stringify({
          nbformat: 4,
          nbformat_minor: 5,
          metadata: {},
          cells: [
            cell("shows", "1/0", [], ["raises-exception"]),
            cell(
              "one",
              `from IPython.display import HTML, display\ndisplay(HTML(${JSON.stringify(html)}))`,
              drew,
            ),
            cell("two", "display(HTML(remembered))", drew),
          ],
        }),
      );
      for (const cellIndex of [1, 2])
        await h.call("notebook.keepOutput", { path: "analysis/lost.ipynb", cellIndex, output: 0 });
      const last = await check(h);
      const [analysis] = last.analyses;
      assert.equal(analysis?.state, "failed");
      assert.match(analysis?.error ?? "", /^NameError: .*remembered/);
      assert.equal(analysis?.cell, 3);
      assert.deepEqual(analysis?.results.map(({ outcome }) => outcome).sort(), ["absent", "same"]);
    }, python));

  it("is stopped, leaves no copy, and says it was stopped", () =>
    withHarness(async (h) => {
      await put(
        h,
        "analysis/slow.py",
        `import os, time\nif os.path.exists("slow"): time.sleep(60)\n${show('"<tr><td>a</td><td>1</td></tr>"')}`,
      );
      await keepFrom(h, "analysis/slow.py");
      await put(h, "slow", "");
      assert.deepEqual(await h.call("results.check.start", {}), { started: true });
      assert.deepEqual(await h.call("results.check.start", {}), { started: false });
      await until(async () => {
        const { last } = await h.call("results.check.read", {});
        return last?.analyses[0]?.state === "running" ? true : undefined;
      });
      const { tasks } = await h.call("tasks.list", {});
      assert.ok(tasks.some((task) => task.kind === "check" && task.state === "running"));
      await h.call("results.check.stop", {});
      const last = await ended(h);
      assert.equal(last.state, "stopped");
      assert.equal(last.analyses[0]?.state, "skipped");
      const kept = await readFile(
        join(h.fixture.projectDir, ".kinquiria/results-check/check.json"),
        "utf8",
      );
      assert.match(kept, /"stopped"/);
      const checks = join(dirname(h.fixture.registry), "checks");
      assert.deepEqual(existsSync(checks) ? await readdir(checks) : [], []);
    }, python));
});
