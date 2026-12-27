import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { layoutPath } from "@kinquiria/core";
import { dataRead } from "./data-read.js";
import type { RunFile } from "./notebook.js";
import { keepFile, type Provenance } from "./notebook-notes.js";
import { oldData } from "./own-results.js";
import { withHarness } from "./test-support.js";

const DATA = "data/coupons.csv";
function project() {
  const dir = mkdtempSync(join(tmpdir(), "kq-data-"));
  mkdirSync(join(dir, "data"));
  let day = 0;
  return {
    dir,
    /** Each writing is a day after the one before, so that the time of the file says it. */
    write(text: string, path = DATA) {
      writeFileSync(join(dir, path), text);
      const at = new Date(Date.UTC(2026, 0, ++day));
      utimesSync(join(dir, path), at, at);
    },
    /** What the worker says of a file when a run ends. */
    opened(path = DATA, role: RunFile["role"] = "read"): RunFile {
      const { size, mtime } = statSync(join(dir, path));
      return { path, role, bytes: size, mtime: `${mtime.toISOString().slice(0, 19)}Z` };
    },
    async keep(text: string, entries: readonly RunFile[], source: Provenance = CELL) {
      const { file } = await keepFile(dir, {
        kept: { extension: "csv", mime: "text/csv", kind: "table", bytes: Buffer.from(text) },
        source,
        data: await dataRead(dir, entries, "fit.py"),
        now: new Date(Date.UTC(2026, 1, ++day)),
      });
      return file;
    },
    paths: (file: string) => oldData(dir, file)?.paths,
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}
const CELL = { notebook: "fit.ipynb", cellIndex: 1, output: 0 };

test("a result says that its data changed only when they are others, and no more once it is kept again", async () => {
  const p = project();
  try {
    p.write("1");
    const file = await p.keep("a\n1\n", [p.opened()]);
    assert.equal(p.paths(file), undefined);
    // The same text written again, as a copy of the project does: its time is another and it is not.
    p.write("1");
    assert.equal(p.paths(file), undefined);
    p.write("2");
    assert.deepEqual(p.paths(file), [DATA]);
    p.write("1");
    assert.equal(p.paths(file), undefined);
    p.write("22");
    assert.deepEqual(p.paths(file), [DATA]);
    // It is not in the project any more: nobody can say that it is another.
    rmSync(join(p.dir, DATA));
    assert.equal(p.paths(file), undefined);
    // The analysis ran with the data of now and gave the same: what was kept before stands.
    p.write("22");
    await p.keep("a\n1\n", [p.opened()]);
    assert.equal(p.paths(file), undefined);
    // It gave another: that there is a newer one is what is said.
    p.write("3");
    await p.keep("a\n9\n", [p.opened()]);
    assert.equal(p.paths(file), undefined);
  } finally {
    p.done();
  }
});

test("data that changed between the run and the keeping are old from the first day", async () => {
  const p = project();
  try {
    p.write("1");
    const before = p.opened();
    p.write("2");
    assert.deepEqual(p.paths(await p.keep("a\n1\n", [before])), [DATA]);
  } finally {
    p.done();
  }
});

test("what the analysis writes, its own text and what is out of the project are not its data", async () => {
  const p = project();
  try {
    p.write("1");
    p.write("x", "fit.py");
    p.write("y", "data/out.csv");
    const read = await dataRead(
      p.dir,
      [
        p.opened(),
        p.opened("fit.py"),
        p.opened("data/out.csv", "written"),
        p.opened("data/out.csv"),
        { path: "../other.csv", role: "read", bytes: 1, mtime: "2026-01-01T00:00:00Z" },
        { path: ".kinquiria/project.yaml", role: "read", bytes: 1, mtime: "2026-01-01T00:00:00Z" },
        { path: "gone.csv", role: "read" },
      ],
      "fit.py",
    );
    assert.deepEqual(
      read.filter(({ hash }) => hash !== undefined).map(({ path }) => path),
      [DATA],
    );
  } finally {
    p.done();
  }
});

test("a result that came out the same when it all ran again is what the data of now give", async () => {
  const p = project();
  try {
    p.write("1");
    const file = await p.keep("a\n1\n", [p.opened()], { script: "fit.py", run: 1, output: 0 });
    p.write("2");
    assert.deepEqual(p.paths(file), [DATA]);
    const check = (outcome: string, at: string) => {
      mkdirSync(layoutPath(p.dir, "resultsCheck"), { recursive: true });
      writeFileSync(
        layoutPath(p.dir, "resultsCheck", "check.json"),
        JSON.stringify({
          at,
          state: "done",
          analyses: [{ path: "fit.py", results: [{ path: file, outcome }] }],
        }),
      );
    };
    check("same", "2020-01-01T00:00:00.000Z");
    assert.deepEqual(p.paths(file), [DATA]);
    check("different", "2026-06-01T00:00:00.000Z");
    assert.deepEqual(p.paths(file), [DATA]);
    check("same", "2026-06-01T00:00:00.000Z");
    assert.equal(p.paths(file), undefined);
  } finally {
    p.done();
  }
});

test("a figure drawn in one cell keeps the data that another read, as they were when that one ran", async () => {
  await withHarness(async ({ fixture, call }) => {
    const { projectDir } = fixture;
    mkdirSync(join(projectDir, "data"), { recursive: true });
    writeFileSync(join(projectDir, DATA), "id\nA\n");
    writeFileSync(join(projectDir, "data/later.csv"), "id\nB\n");
    const opened = (path: string) => {
      const { size, mtime } = statSync(join(projectDir, path));
      return { path, role: "read", bytes: size, mtime: `${mtime.toISOString().slice(0, 19)}Z` };
    };
    const code = (at: number, entries: object[], outputs: object[] = []) => ({
      cell_type: "code",
      execution_count: at,
      metadata: { kinquiria: { run: { files: { via: "python-audit-hook", entries } } } },
      outputs,
      source: "1",
    });
    writeFileSync(
      join(projectDir, "two.ipynb"),
      JSON.stringify({
        nbformat: 4,
        nbformat_minor: 4,
        metadata: {},
        cells: [
          code(1, [opened(DATA)]),
          code(
            2,
            [],
            [
              {
                output_type: "display_data",
                metadata: {},
                data: { "text/html": "<table><tr><th>n</th></tr><tr><td>1</td></tr></table>" },
              },
            ],
          ),
          code(3, [opened("data/later.csv")]),
        ],
      }),
    );
    const { artifact } = await call("notebook.keepOutput", {
      path: "two.ipynb",
      cellIndex: 1,
      output: 0,
    });
    assert.equal(oldData(projectDir, artifact.file), undefined);
    writeFileSync(join(projectDir, "data/later.csv"), "id\nBB\n");
    assert.equal(oldData(projectDir, artifact.file), undefined);
    writeFileSync(join(projectDir, DATA), "id\nAA\n");
    assert.deepEqual(oldData(projectDir, artifact.file)?.paths, [DATA]);
  });
});
