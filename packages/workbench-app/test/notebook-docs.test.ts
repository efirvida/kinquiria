import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Docs } from "../src/renderer/views/notebook/docs.ts";
import type { DocIO } from "../src/renderer/views/notebook/document.ts";
import { begin, dropPath, entryOf, newTable } from "../src/renderer/views/notebook/runTable.ts";
import type { NbOutput, Notebook } from "../src/renderer/views/notebook/types.ts";

const A = "analysis/a.ipynb";
const B = "analysis/b.ipynb";
const C = "analysis/c.ipynb";

const notebookOf = (name: string): Notebook =>
  ({
    cells: [
      {
        cell_type: "code",
        id: `${name}1`,
        metadata: {},
        execution_count: null,
        outputs: [],
        source: ["x = 1"],
      },
    ],
    metadata: {},
    nbformat: 4,
    nbformat_minor: 5,
  }) as unknown as Notebook;

/** A server holding three notebooks; every save is recorded. */
function server() {
  const files = new Map<string, { revision: string; notebook: Notebook }>(
    [A, B, C].map((path) => [path, { revision: "r1", notebook: notebookOf(path.slice(9, 10)) }]),
  );
  const saves: { path: string; notebook: Notebook; base: string }[] = [];
  let reads = 0;
  const io: DocIO = {
    read: async (path) => {
      reads++;
      const file = files.get(path);
      if (!file) throw new Error("not_found: no such notebook");
      return { ...file, kernel: { available: false } as never };
    },
    save: async (path, notebook, base) => {
      saves.push({ path, notebook, base });
      const revision = `r${saves.length + 1}`;
      files.set(path, { revision, notebook });
      return { revision };
    },
  };
  return { io, saves, files, reads: () => reads };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
const out = { output_type: "stream", name: "stdout", text: ["hi\n"] } as unknown as NbOutput;

describe("tabs", () => {
  it("opening a notebook adds a tab and shows it; opening it again shows the same tab", async () => {
    const { io } = server();
    const docs = new Docs(io);
    docs.open(A);
    docs.open(B);
    assert.deepEqual(docs.snapshot().tabs, [A, B]);
    assert.equal(docs.snapshot().active, B);
    docs.open(A);
    assert.deepEqual(docs.snapshot().tabs, [A, B]);
    assert.equal(docs.snapshot().active, A);
    docs.select("analysis/none.ipynb");
    assert.equal(docs.snapshot().active, A);
  });

  it("closing the shown tab shows the one that followed it, else the one before, and the last leaves none", () => {
    const docs = new Docs(server().io);
    for (const path of [A, B, C]) docs.open(path);
    docs.select(B);
    docs.close(B);
    assert.equal(docs.snapshot().active, C);
    docs.close(C);
    assert.equal(docs.snapshot().active, A);
    docs.close(A);
    assert.equal(docs.snapshot().active, undefined);
    assert.deepEqual(docs.snapshot().tabs, []);
  });

  it("closing a tab that is not shown keeps the shown one", () => {
    const docs = new Docs(server().io);
    for (const path of [A, B, C]) docs.open(path);
    docs.close(A);
    assert.equal(docs.snapshot().active, C);
    assert.deepEqual(docs.snapshot().tabs, [B, C]);
  });

  it("the snapshot changes object whenever a tab or a document changes", async () => {
    const docs = new Docs(server().io);
    const seen: unknown[] = [docs.snapshot()];
    docs.subscribe(() => seen.push(docs.snapshot()));
    docs.open(A);
    await settle();
    assert.ok(seen.length >= 3);
    assert.equal(new Set(seen).size, seen.length);
  });
});

describe("one document per open notebook", () => {
  it("an edit is unsaved in its own notebook only, and survives showing another tab", async () => {
    const docs = new Docs(server().io);
    docs.open(A);
    docs.open(B);
    await settle();
    const a = docs.get(A);
    const first = a?.state.rows[0]?.key as string;
    a?.setText(first, "x = 2");
    assert.equal(docs.get(A)?.state.dirty, true);
    assert.equal(docs.get(B)?.state.dirty, false);
    docs.select(B);
    docs.select(A);
    assert.equal(docs.get(A)?.state.dirty, true);
    assert.equal(docs.get(A)?.state.rows[0]?.cell.source.join(""), "x = 2");
  });

  it("closing a tab drops its document and what it held", async () => {
    const docs = new Docs(server().io);
    docs.open(A);
    await settle();
    docs.close(A);
    assert.equal(docs.get(A), undefined);
    docs.open(A);
    await settle();
    assert.equal(docs.get(A)?.state.dirty, false);
  });

  it("an outside change reloads a notebook with nothing unsaved and is a conflict for one with edits, whichever is shown", async () => {
    const s = server();
    const docs = new Docs(s.io);
    docs.open(A);
    docs.open(B);
    await settle();
    docs.get(A)?.setText(docs.get(A)?.state.rows[0]?.key as string, "x = 3");
    const before = s.reads();
    docs.fileChanged(A, "r9");
    docs.fileChanged(B, "r9");
    await settle();
    assert.deepEqual(docs.get(A)?.state.conflict, { revision: "r9" });
    assert.equal(docs.get(B)?.state.conflict, undefined);
    assert.equal(s.reads(), before + 1);
    // The announcement of a save of its own is not an outside change.
    docs.fileChanged(B, "r1");
    await settle();
    assert.equal(s.reads(), before + 1);
  });
});

describe("a run writes into its own notebook", () => {
  it("outputs arrive in the notebook of the run while another tab is shown, and are saved there at its end", async () => {
    const s = server();
    const docs = new Docs(s.io);
    docs.open(A);
    docs.open(B);
    await settle();
    // B is shown; A's run streams and ends.
    const a = docs.get(A);
    a?.appendOutput({ id: "a1" }, out, true);
    assert.equal(docs.get(B)?.state.dirty, false);
    a?.saveOutputs();
    await settle();
    assert.deepEqual(
      s.saves.map((save) => save.path),
      [A],
    );
    const written = s.saves[0]?.notebook.cells[0] as { outputs: unknown[] };
    assert.equal(written.outputs.length, 1);
    assert.equal(docs.get(A)?.state.dirty, false);
    assert.equal(docs.snapshot().active, B);
  });

  it("the save at a run's end keeps an unsaved edit of that notebook and writes the outputs with it", async () => {
    const s = server();
    const docs = new Docs(s.io);
    docs.open(A);
    await settle();
    const a = docs.get(A);
    const key = a?.state.rows[0]?.key as string;
    a?.setText(key, "x = 5");
    const saved = await a?.saveForRun(key);
    assert.deepEqual(saved, { index: 0, id: "a1", text: "x = 5" });
    assert.equal(s.saves.length, 1);
    a?.appendOutput({ id: "a1" }, out, true);
    a?.saveOutputs();
    await settle();
    assert.equal(s.saves.length, 2);
    const second = s.saves[1]?.notebook.cells[0] as { source: string[] } | undefined;
    assert.equal(second?.source.join(""), "x = 5");
    // A run with nothing unsaved writes nothing before it runs.
    assert.deepEqual(await a?.saveForRun(key), { index: 0, id: "a1", text: "x = 5" });
    assert.equal(s.saves.length, 2);
  });

  it("a conflict in one notebook stops its save and not another's", async () => {
    const s = server();
    const docs = new Docs(s.io);
    docs.open(A);
    docs.open(B);
    await settle();
    docs.get(A)?.setText(docs.get(A)?.state.rows[0]?.key as string, "x = 7");
    docs.fileChanged(A, "r9");
    docs.get(B)?.appendOutput({ id: "b1" }, out, true);
    docs.get(A)?.saveOutputs();
    docs.get(B)?.saveOutputs();
    await settle();
    assert.deepEqual(
      s.saves.map((save) => save.path),
      [B],
    );
  });
});

describe("the runs of a closed tab", () => {
  it("leave the table with it and the running ones are handed back to be cancelled", () => {
    const table = newTable();
    const mine = begin(table, A, { id: "a1" }, "a1");
    const other = begin(table, B, { id: "b1" }, "b1");
    assert.ok(mine && other);
    assert.deepEqual(dropPath(table, A), [mine]);
    assert.equal(entryOf(table, A, { id: "a1" }), undefined);
    assert.equal(entryOf(table, B, { id: "b1" }), other);
  });
});
