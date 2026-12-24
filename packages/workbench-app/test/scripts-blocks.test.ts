import assert from "node:assert/strict";
import { test } from "node:test";
import { inOrder, neighbour } from "../src/renderer/views/analysis/tabs.ts";
import {
  blockAt,
  blockStarts,
  hasCode,
  nextBlock,
  selectedLines,
} from "../src/renderer/views/scripts/blocks.ts";
import {
  ConsoleStore,
  type Entry,
  plotsIn,
  runningIn,
} from "../src/renderer/views/scripts/consoles.ts";
import { failingLine, fileLine } from "../src/renderer/views/scripts/failure.ts";

const TEXT = [
  "import numpy",
  "",
  "# %% Load",
  "x = 1",
  "y = 2",
  "",
  "",
  "#%%",
  "# only words",
  "",
].join("\n");

test("a block goes from its mark to the last line with something before the next", () => {
  assert.deepEqual(blockStarts(TEXT), [3, 8]);
  assert.deepEqual(blockAt(TEXT, 1), { from: 1, to: 1 });
  assert.deepEqual(blockAt(TEXT, 5), { from: 3, to: 5 });
  assert.deepEqual(blockAt(TEXT, 7), { from: 3, to: 5 });
  assert.deepEqual(blockAt(TEXT, 10), { from: 8, to: 9 });
  assert.equal(nextBlock(TEXT, 4), 8);
  assert.equal(nextBlock(TEXT, 9), undefined);
  assert.deepEqual(blockAt("a = 1\nb = 2\n", 2), { from: 1, to: 2 });
  assert.equal(hasCode(TEXT, { from: 8, to: 9 }), false);
  assert.equal(hasCode(TEXT, { from: 3, to: 5 }), true);
});

test("F9 runs a part of a line, whole lines, or the line of the caret", () => {
  const at = (line: number, column: number) => ({ line, column });
  assert.deepEqual(selectedLines({ from: at(4, 3), to: at(4, 3) }), {
    from: 4,
    to: 4,
    caret: true,
  });
  assert.deepEqual(selectedLines({ from: at(4, 1), to: at(4, 5) }), {
    from: 4,
    to: 4,
    columns: { from: 1, to: 5 },
    caret: false,
  });
  // Triple click takes the end of the line too: the next line is not in it.
  assert.deepEqual(selectedLines({ from: at(4, 1), to: at(6, 1) }), {
    from: 4,
    to: 5,
    caret: false,
  });
});

test("an error points at the line of the file", () => {
  const ipython = ["Cell In[3], line 2\n----> 2 x\n"];
  assert.equal(
    failingLine({ kind: "lines", path: "a/fit.py", from: 10 }, ipython, "a/fit.py")?.line,
    11,
  );
  const whole = [
    "File ~/p/a/fit.py:4\n  4 x",
    "File ~/p/lib/other.py:9",
    "File ~/p/a/fit.py:7, in f",
  ];
  assert.equal(fileLine(whole, "a/fit.py"), 7);
  assert.equal(fileLine(['  File "/p/a/fit.py", line 12, in <module>'], "a/fit.py"), 12);
  assert.equal(fileLine(["File ~/p/a/refit.py:4"], "a/fit.py"), undefined);
  assert.deepEqual(failingLine({ kind: "typed" }, whole, "lib/other.py"), {
    path: "lib/other.py",
    line: 9,
  });
  assert.equal(failingLine({ kind: "typed" }, ["ValueError"], "a/fit.py"), undefined);
});

const entry = (id: string, more: Partial<Entry> = {}): Entry => ({
  id,
  console: "1",
  kind: "file",
  at: "2026-12-23T10:00:00Z",
  status: "running",
  outputs: [],
  ...more,
});
const PNG = { output_type: "display_data", data: { "image/png": "AA==" }, metadata: {} } as const;

test("a console holds what is announced after it was read, and nothing before", async () => {
  const kernel = { available: true } as never;
  const store = new ConsoleStore({
    read: async () => ({ entries: [entry("a", { status: "ok" })], kernel }),
  });
  store.entry(entry("early"));
  assert.equal(store.state("1").entries.length, 0);
  await store.load("1");
  store.entry(entry("b", { question: { prompt: "?", password: false } }));
  store.output("1", "b", { output_type: "stream", name: "stdout", text: "one\n" });
  store.output("1", "b", { output_type: "stream", name: "stdout", text: "two\n" });
  const [, b] = store.state("1").entries;
  assert.equal(b?.question, undefined);
  assert.equal(b?.outputs.length, 1);
  assert.deepEqual(
    runningIn(store.state("1")).map((one) => one.id),
    ["b"],
  );
  // `clear_output(wait=True)`: the next output takes the place of the others.
  store.clear("1", "b", true);
  assert.equal(store.state("1").entries[1]?.outputs.length, 1);
  store.output("1", "b", PNG);
  assert.equal(store.state("1").entries[1]?.outputs.length, 1);
  assert.equal(plotsIn(store.state("1")).length, 1);
  store.entry(entry("b", { status: "ok", outputs: [PNG], hidden: true }));
  assert.equal(plotsIn(store.state("1")).length, 1);
  assert.equal(runningIn(store.state("1")).length, 0);
});

test("an answer that an announcement overtook does not undo it", async () => {
  const kernel = { available: true } as never;
  const answers: ((entries: Entry[]) => void)[] = [];
  const store = new ConsoleStore({
    read: () =>
      new Promise((resolve) => {
        answers.push((entries) => resolve({ entries, kernel }));
      }),
  });
  const next = () => new Promise((resolve) => setImmediate(resolve));
  const loaded = store.load("1");
  store.entry(entry("a", { status: "ok" }));
  answers[0]?.([entry("a")]);
  await next();
  answers[1]?.([entry("a", { status: "ok" })]);
  await loaded;
  assert.equal(store.state("1").entries[0]?.status, "ok");
  // The kernel started: only it is taken from the answer, which was written before the run ended.
  store.entry(entry("b"));
  const refreshed = store.refreshKernel("1");
  store.entry(entry("b", { status: "ok" }));
  answers[2]?.([entry("a"), entry("b")]);
  await refreshed;
  assert.deepEqual(
    store.state("1").entries.map((one) => one.status),
    ["ok", "ok"],
  );
});

test("the tabs of Analysis keep the order they were opened in", () => {
  assert.deepEqual(inOrder(["b.py", "gone.py", "a.ipynb"], ["a.ipynb", "b.py", "c.py"]), [
    "b.py",
    "a.ipynb",
    "c.py",
  ]);
  assert.equal(neighbour(["a", "b", "c"], "b"), "c");
  assert.equal(neighbour(["a", "b"], "b"), "a");
  assert.equal(neighbour(["a"], "a"), undefined);
});
