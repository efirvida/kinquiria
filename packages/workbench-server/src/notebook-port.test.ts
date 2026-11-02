import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { InvalidParams } from "./errors.js";
import type { NbOutput } from "./ipynb.js";
import type { Kernel } from "./notebook.js";
import { createNotebookService } from "./notebook.js";
import { createNotebookPort } from "./notebook-port.js";

const PATH = "analysis/coupons.ipynb";

/** Two code cells (only the first carries an id) and a markdown cell, so both addresses are exercised. */
const notebookFile = () => ({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: {},
  cells: [
    {
      id: "load",
      cell_type: "code",
      execution_count: 3,
      metadata: {},
      outputs: [{ output_type: "stream", name: "stdout", text: "(48, 7)\n" }],
      source: ["coupons = read_csv('data/coupons.csv')\n"],
    },
    {
      cell_type: "code",
      execution_count: null,
      metadata: {},
      outputs: [],
      source: ["print(coupons.shape)\n"],
    },
    { cell_type: "markdown", metadata: {}, source: ["# Notes\n"] },
  ],
});

let dir: string;
let port: ReturnType<typeof createNotebookPort>;
let outputs: string[];
let done: string[];

before(() => {
  dir = mkdtempSync(join(tmpdir(), "nb-port-"));
  mkdirSync(join(dir, "analysis"), { recursive: true });
  writeFileSync(join(dir, PATH), JSON.stringify(notebookFile()));
  outputs = [];
  done = [];
  const kernel: Kernel = {
    language: "python",
    async *run(): AsyncIterable<NbOutput> {
      yield { output_type: "stream", name: "stdout", text: "ok\n" };
    },
  };
  port = createNotebookPort(
    createNotebookService({
      projectDir: dir,
      kernel,
      changed: () => undefined,
      output: (_runId, _cellId, output) => outputs.push(String(output.output_type)),
      done: (_runId, status) => done.push(status),
    }),
  );
});
after(() => rmSync(dir, { recursive: true, force: true }));

const code = (error: unknown): string | undefined => (error as { code?: string }).code;

describe("the notebook port", () => {
  it("lists the project's notebooks with their revision", async () => {
    const rows = await port.list();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.path, PATH);
    assert.equal(rows[0]?.cells, 3);
    assert.match(String(rows[0]?.revision), /^sha256:[a-f0-9]{64}$/);
  });

  it("reads cells with the address each one answers to", async () => {
    const read = await port.read(PATH);
    assert.equal(read.cells[0]?.id, "load");
    assert.equal(read.cells[0]?.index, 0);
    assert.equal(read.cells[1]?.id, undefined, "a cell without an nbformat id has none");
    assert.equal(read.cells[1]?.index, 1);
    assert.equal(read.cells[0]?.outputs, 1);
    assert.equal(read.cells[2]?.type, "markdown");
    assert.equal(read.kernel.available, true);
  });

  it("runs a cell by index, and the outputs arrive as events", async () => {
    const answer = await port.run({ path: PATH, cellIndex: 1 });
    assert.ok("runId" in answer);
    for (let attempt = 0; attempt < 200 && done.length === 0; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(done, ["ok"]);
    assert.deepEqual(outputs, ["stream"]);
  });

  it("replaces exactly one cell and changes nothing else", async () => {
    const before = await port.read(PATH);
    const saved = await port.save({
      path: PATH,
      baseRevision: before.revision,
      cells: [{ address: { cellId: "load" }, source: "coupons = read_csv('other.csv')" }],
    });
    assert.notEqual(saved.revision, before.revision);
    const after = await port.read(PATH);
    assert.equal(after.cells[0]?.source, "coupons = read_csv('other.csv')");
    assert.equal(after.cells[0]?.outputs, 1, "the cell keeps its outputs");
    assert.equal(after.cells[1]?.source, before.cells[1]?.source, "its neighbour is untouched");
    assert.equal(after.cells[2]?.type, "markdown", "and the markdown cell is still markdown");
  });

  it("refuses an edit whose revision is stale, naming the current one", async () => {
    const current = await port.read(PATH);
    await assert.rejects(
      port.save({
        path: PATH,
        baseRevision: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        cells: [{ address: { cellIndex: 1 }, source: "print('nope')" }],
      }),
      (error: unknown) => {
        assert.equal(code(error), "conflict");
        assert.match(
          String((error as { data?: { revision?: string } }).data?.revision),
          new RegExp(String(current.revision).slice(0, 16)),
        );
        return true;
      },
    );
  });

  it("refuses an address that names no cell", async () => {
    const current = await port.read(PATH);
    await assert.rejects(
      port.save({
        path: PATH,
        baseRevision: current.revision,
        cells: [{ address: { cellId: "missing" }, source: "x" }],
      }),
      (error: unknown) => code(error) === "not_found",
    );
    await assert.rejects(
      port.save({
        path: PATH,
        baseRevision: current.revision,
        cells: [{ address: { cellIndex: 9 }, source: "x" }],
      }),
      (error: unknown) => {
        assert.equal(code(error), "not_found");
        assert.match(String((error as Error).message), /the notebook has 3 cells/);
        return true;
      },
    );
  });

  it("refuses more than one cell in a call, so a save is one reviewable change", async () => {
    const current = await port.read(PATH);
    await assert.rejects(
      port.save({
        path: PATH,
        baseRevision: current.revision,
        cells: [
          { address: { cellIndex: 0 }, source: "a" },
          { address: { cellIndex: 1 }, source: "b" },
        ],
      }),
      (error: unknown) => {
        assert.ok(error instanceof InvalidParams, "a params refusal, not a domain refusal");
        assert.match(String((error as Error).message), /one cell per call/);
        return true;
      },
    );
  });
});
