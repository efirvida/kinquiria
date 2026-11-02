import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  begin,
  changePath,
  endsEmpty,
  entryOf,
  forget,
  isLive,
  newTable,
  outputArrived,
  runAnswered,
  runDone,
} from "../src/renderer/views/notebook/runTable.ts";

const NB = "analysis/a.ipynb";
const OTHER = "analysis/b.ipynb";
const load = { id: "load" } as const;

describe("a run's events", () => {
  it("events that arrive before the answer are matched by cell, then by run id", () => {
    const table = newTable();
    const entry = begin(table, NB, load, "load");
    assert.ok(entry);
    const first = outputArrived(table, "r1", "load");
    assert.equal(first?.first, true);
    assert.equal(entry.runId, "r1");
    assert.equal(outputArrived(table, "r1", "load")?.first, false);
    assert.equal(entry.received, 2);
    // Another run's events for the same cell are not this run's.
    assert.equal(outputArrived(table, "r2", "load"), undefined);
  });

  it("a cell with no id is found by the decimal index its events carry", () => {
    const table = newTable();
    const ref = { key: "c3" };
    const entry = begin(table, NB, ref, "2");
    assert.ok(entry);
    assert.equal(outputArrived(table, "r1", "2")?.entry, entry);
    assert.equal(outputArrived(table, "r2", "1"), undefined);
  });

  it("a run already running is not started again; a finished one is replaced", () => {
    const table = newTable();
    const first = begin(table, NB, load, "load");
    assert.equal(begin(table, NB, load, "load"), undefined);
    assert.ok(first);
    first.phase = "ok";
    const second = begin(table, NB, load, "load");
    assert.ok(second);
    assert.notEqual(second, first);
    assert.equal(isLive(table, first), false);
  });
});

describe("a run that ends", () => {
  it("settles the entry that has the run id", () => {
    const table = newTable();
    const entry = begin(table, NB, load, "load");
    assert.ok(entry);
    runAnswered(table, entry, "r1");
    assert.equal(runDone(table, "r1", "ok"), entry);
    assert.equal(entry.phase, "ok");
  });

  it("before its answer is remembered and applied when the answer names it", () => {
    const table = newTable();
    const entry = begin(table, NB, load, "load");
    assert.ok(entry);
    assert.equal(runDone(table, "r1", "error"), undefined);
    assert.equal(entry.phase, "running");
    assert.equal(runAnswered(table, entry, "r1"), "error");
    assert.equal(entry.phase, "error");
    assert.equal(table.early.size, 0);
  });

  it("a run that printed nothing leaves its cell empty, unless it was cancelled", () => {
    const table = newTable();
    const entry = begin(table, NB, load, "load");
    assert.ok(entry);
    assert.equal(endsEmpty(entry, "ok"), true);
    assert.equal(endsEmpty(entry, "cancelled"), false);
    entry.received = 1;
    assert.equal(endsEmpty(entry, "ok"), false);
  });
});

describe("another notebook", () => {
  it("ignores the events and the answer of a run of the previous one", () => {
    const table = newTable();
    const old = begin(table, NB, load, "load");
    assert.ok(old);
    changePath(table);
    const mine = begin(table, OTHER, load, "load");
    assert.ok(mine);
    mine.runId = "mine";
    // The old run's output and end, whatever order they come in, touch nothing of the new notebook.
    assert.equal(outputArrived(table, "old", "load"), undefined);
    assert.equal(mine.received, 0);
    assert.equal(runDone(table, "old", "ok"), undefined);
    assert.equal(mine.phase, "running");
    assert.equal(isLive(table, old), false);
    assert.equal(entryOf(table, NB, load), undefined);
  });

  it("forgets what ended before an answer", () => {
    const table = newTable();
    runDone(table, "r1", "ok");
    changePath(table);
    assert.equal(table.early.size, 0);
  });

  it("the same cell id in two notebooks is two runs", () => {
    const table = newTable();
    const a = begin(table, NB, load, "load");
    const b = begin(table, OTHER, load, "load");
    assert.ok(a && b);
    assert.notEqual(a, b);
    assert.equal(entryOf(table, OTHER, load), b);
  });
});

describe("a deleted row", () => {
  it("is forgotten, and its later events find nothing", () => {
    const table = newTable();
    const entry = begin(table, NB, load, "load");
    assert.ok(entry);
    entry.runId = "r1";
    forget(table, entry);
    assert.equal(isLive(table, entry), false);
    assert.equal(outputArrived(table, "r1", "load"), undefined);
    assert.equal(runDone(table, "r1", "cancelled"), undefined);
  });
});
