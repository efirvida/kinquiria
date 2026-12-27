import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { InvalidParams } from "./errors.js";
import type { NbOutput } from "./ipynb.js";
import type { Kernel } from "./notebook.js";
import { createNotebookService } from "./notebook.js";
import { createNotebookPort, textOfOutputs } from "./notebook-port.js";

const PATH = "analysis/coupons.ipynb";

const files = {
  via: "python-audit-hook" as const,
  entries: [{ path: "data/coupons.csv", role: "read" as const, bytes: 1200 }],
};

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
let service: ReturnType<typeof createNotebookService>;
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
    lastRun: () => ({ wallSeconds: 0.2, cpuSeconds: 0.1, peakRssKb: 4096, files }),
  };
  service = createNotebookService({
    projectDir: dir,
    kernel,
    changed: () => undefined,
    output: (_runId, _cellId, output) => outputs.push(String(output.output_type)),
    done: (_runId, status) => done.push(status),
  });
  port = createNotebookPort(service);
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
    assert.equal(
      typeof read.cells[0]?.result,
      "string",
      "what it printed is read, not only counted",
    );
    assert.equal(read.cells[1]?.result, undefined);
    assert.equal(read.cells[2]?.type, "markdown");
    assert.equal(read.kernel.available, true);
  });

  it("runs a cell by index, waits for it, keeps its outputs in the file and says what it printed", async () => {
    const answer = await port.run({ path: PATH, cellIndex: 1 });
    assert.ok("runId" in answer);
    assert.equal("status" in answer ? answer.status : undefined, "ok");
    assert.equal("outputs" in answer ? answer.outputs : undefined, "ok");
    // The events went out as for any run, and the cell holds what the run printed although no view was open.
    assert.deepEqual(done, ["ok"]);
    assert.deepEqual(outputs, ["stream"]);
    assert.equal((await port.read(PATH)).cells[1]?.outputs, 1);
    const file = JSON.parse(readFileSync(join(dir, PATH), "utf8")) as {
      cells: { outputs?: { text?: string }[] }[];
    };
    assert.equal(file.cells[1]?.outputs?.[0]?.text, "ok\n");
  });

  it("keeps the files the run read and wrote with the run's record in the cell", async () => {
    await port.run({ path: PATH, cellIndex: 1 });
    const file = JSON.parse(readFileSync(join(dir, PATH), "utf8")) as {
      cells: { metadata: { kinquiria?: { run?: { files?: unknown } } } }[];
    };
    assert.deepEqual(file.cells[1]?.metadata.kinquiria?.run?.files, files);
  });

  it("says in the cell which conversation wrote it, and after which message", async () => {
    const before = readFileSync(join(dir, PATH));
    const said = ["Load the data", "Now the interval"];
    const { revision } = await port.read(PATH);
    const { index } = await createNotebookPort(service, { id: "s9", said: () => said }).insertCell({
      path: PATH,
      type: "code",
      source: "1 + 1",
      baseRevision: revision,
    });
    const file = JSON.parse(readFileSync(join(dir, PATH), "utf8")) as {
      cells: { metadata: { kinquiria?: Record<string, unknown> } }[];
    };
    const { at, ...mark } = file.cells[index]?.metadata.kinquiria ?? {};
    assert.equal(typeof at, "string");
    assert.deepEqual(mark, { origin: "agent", session: "s9", turn: 2 });
    writeFileSync(join(dir, PATH), before);
  });

  it("names what a run printed, returned and raised as text, and a figure as a figure", () => {
    assert.equal(
      textOfOutputs([
        { output_type: "stream", name: "stdout", text: "a\n" },
        {
          output_type: "execute_result",
          execution_count: 1,
          metadata: {},
          data: { "text/plain": "2" },
        },
        { output_type: "display_data", metadata: {}, data: { "image/png": "AA==" } },
        { output_type: "error", ename: "ValueError", evalue: "boom", traceback: [] },
      ]),
      "a\n\n2\n[a figure was drawn]\nValueError: boom",
    );
    // A table or a text that only a page can draw is told by its cells, or its words.
    const shown = (html: string, plain?: string) =>
      textOfOutputs([
        {
          output_type: "display_data",
          metadata: {},
          data: { "text/html": html, ...(plain === undefined ? {} : { "text/plain": plain }) },
        },
      ]);
    const table =
      "<table><tr><th>term</th><th>low</th></tr><tr><td>b</td><td>0.68</td></tr></table>";
    assert.equal(shown(table, "<IPython.core.display.HTML object>"), "term,low\nb,0.68");
    assert.equal(shown(table), "term,low\nb,0.68");
    assert.equal(shown("<style>p{}</style><p>R = <b>2</b></p>"), "R = 2");
    assert.equal(shown(table, "  term  low\n0 b 0.68"), "term  low\n0 b 0.68");
    assert.match(
      textOfOutputs([{ output_type: "stream", name: "stdout", text: "x".repeat(50) }], 10),
      /cut at 10/,
    );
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

describe("adding a cell through the port", () => {
  it("puts the new cell after the one named, marked as the agent's and not run, and touches nothing else", async () => {
    const before = await port.read(PATH);
    const added = await port.insertCell({
      path: PATH,
      baseRevision: before.revision,
      source: "print('hola')",
      type: "code",
      after: { cellId: "load" },
    });
    assert.equal(added.index, 1);
    assert.match(String(added.cellId), /^[0-9a-f]{8}$/);
    const after = await port.read(PATH);
    assert.equal(after.cells.length, before.cells.length + 1);
    assert.equal(after.cells[1]?.source, "print('hola')");
    assert.equal(after.cells[1]?.executionCount, null);
    assert.equal(after.cells[1]?.outputs, 0);
    // The neighbours are the same cells, in the same order.
    assert.deepEqual(
      after.cells.filter((_cell, index) => index !== 1).map((cell) => cell.source),
      before.cells.map((cell) => cell.source),
    );
    const file = JSON.parse(readFileSync(join(dir, PATH), "utf8")) as {
      cells: { id?: string; metadata: unknown }[];
    };
    const mark = (
      file.cells[1]?.metadata as { kinquiria: { origin: string; at: string } } | undefined
    )?.kinquiria;
    assert.equal(mark?.origin, "agent");
    assert.ok(!Number.isNaN(Date.parse(mark?.at ?? "")));
    assert.equal(file.cells[1]?.id, added.cellId);
  });

  it("adds a Markdown cell at the end when no cell is named", async () => {
    const before = await port.read(PATH);
    const added = await port.insertCell({
      path: PATH,
      baseRevision: before.revision,
      source: "# Resultados",
      type: "markdown",
    });
    assert.equal(added.index, before.cells.length);
    assert.equal((await port.read(PATH)).cells.at(-1)?.type, "markdown");
  });

  it("refuses a stale revision and an address that does not exist, and writes nothing", async () => {
    const current = await port.read(PATH);
    await assert.rejects(
      () => port.insertCell({ path: PATH, baseRevision: "sha256:old", source: "x", type: "code" }),
      (error) => code(error) === "conflict",
    );
    await assert.rejects(
      () =>
        port.insertCell({
          path: PATH,
          baseRevision: current.revision,
          source: "x",
          type: "code",
          after: { cellId: "nope" },
        }),
      (error) => code(error) === "not_found",
    );
    assert.equal((await port.read(PATH)).revision, current.revision);
  });
});
