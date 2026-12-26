import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createEndedWork, ENDED_WORK_KEPT } from "./ended-work.js";
import type { Task } from "./methods.js";
import type { WorkbenchEvent } from "./protocol.js";

function world() {
  const dir = mkdtempSync(join(tmpdir(), "kq-ended-"));
  const file = join(dir, "ended-work.json");
  let clock = 1_000;
  let step: "under-way" | "finished" | "other" = "other";
  let told = 0;
  const open = () =>
    createEndedWork({
      file,
      now: () => new Date(clock),
      changed: () => told++,
      stepOf: () => step,
    });
  return {
    file,
    open,
    at: (time: number) => {
      clock = time;
    },
    review: (next: typeof step): WorkbenchEvent => {
      step = next;
      return { event: "review.changed", data: { id: "RV-1" } };
    },
    told: () => told,
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}
const task = (id: string, state: Task["state"]): WorkbenchEvent => ({
  event: "task.updated",
  data: { task: { id, kind: "managed_tool", owner: "app", tool: "pixi", state } as Task },
});
const session = (state: "idle" | "working" | "needs_you" | "error"): WorkbenchEvent => ({
  event: "agent.state",
  data: { sessionId: "S1", state, ...(state === "error" ? { message: "No answer." } : {}) },
});

test("work is told since it began and once it ended, and another window reads the same", () => {
  const w = world();
  try {
    const work = w.open();
    work.observe(task("P-1", "running"));
    work.observe(session("working"));
    w.at(2_000);
    work.observe(task("P-1", "running"));
    assert.deepEqual(work.list(), { ended: [], began: { "P-1": 1_000, S1: 1_000 } });
    // One that asks has not ended.
    work.observe(session("needs_you"));
    work.observe(session("working"));
    assert.equal(work.list().began.S1, 1_000);
    const before = w.told();
    work.observe(task("P-1", "failed"));
    w.at(3_000);
    work.observe(session("error"));
    assert.equal(w.told(), before + 2);
    const { ended, began } = w.open().list();
    assert.deepEqual(began, {}, "what ran in a program that was closed no longer runs");
    assert.deepEqual(
      ended.map((one) => [one.kind, one.at]),
      [
        ["session", 3_000],
        ["task", 2_000],
      ],
    );
    assert.equal(ended[0]?.kind === "session" && ended[0].message, "No answer.");
  } finally {
    w.done();
  }
});

test("what was already over when it is heard of is no news", () => {
  const w = world();
  try {
    const work = w.open();
    work.observe(task("P-1", "done"));
    work.observe(session("idle"));
    work.observe(w.review("finished"));
    assert.deepEqual(work.list(), { ended: [], began: {} });
    assert.equal(w.told(), 0);
  } finally {
    w.done();
  }
});

test("a review that waits for the author has not ended; the one that finishes has", () => {
  const w = world();
  try {
    const work = w.open();
    work.observe(w.review("under-way"));
    work.observe(w.review("other"));
    assert.deepEqual(work.list(), { ended: [], began: {} });
    work.observe(w.review("finished"));
    work.observe(w.review("finished"));
    assert.deepEqual(
      work.list().ended.map((one) => one.kind),
      ["review"],
    );
  } finally {
    w.done();
  }
});

test("only the last ones are kept, and a file that cannot be read is begun again", () => {
  const w = world();
  try {
    const work = w.open();
    for (let i = 0; i < ENDED_WORK_KEPT + 5; i++) {
      work.observe(task(`P-${i}`, "running"));
      work.observe(task(`P-${i}`, "done"));
    }
    assert.equal(work.list().ended.length, ENDED_WORK_KEPT);
    assert.equal(JSON.parse(readFileSync(w.file, "utf8")).ended.length, ENDED_WORK_KEPT);
    writeFileSync(
      w.file,
      '{"ended":[{"kind":"task","key":"x"},{"kind":"session","key":"y","at":1,"id":"S1","failed":false}]}',
    );
    assert.deepEqual(
      w
        .open()
        .list()
        .ended.map((one) => one.key),
      ["y"],
    );
    writeFileSync(w.file, "not JSON");
    assert.deepEqual(w.open().list().ended, []);
  } finally {
    w.done();
  }
});
