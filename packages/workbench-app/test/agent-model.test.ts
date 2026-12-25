import assert from "node:assert/strict";
import { test } from "node:test";
import { type AgentModel, agentModel, rowsWith } from "../src/renderer/ui/agent-model.ts";

const say = (why: string, reason: string) => `${why} ${reason}`.trim();
const run = () => undefined;
const NONE: AgentModel = { state: "none" };
const names = (rows: ReturnType<typeof rowsWith>) =>
  rows.map((row) => (row === "-" ? "-" : "note" in row ? `(${row.note})` : row.label));

test("nothing is said of the model until the status is known", () => {
  assert.deepEqual(agentModel(undefined, true, say), { state: "unknown" });
});

test("a model that was never set up is not one that cannot be used now", () => {
  assert.deepEqual(agentModel({ available: false, setUp: false, reason: "No model." }, true, say), {
    state: "none",
  });
  assert.deepEqual(
    agentModel({ available: false, setUp: true, cause: "loading", reason: "Loads." }, true, say),
    { state: "blocked", why: "loading Loads.", connected: false },
  );
  assert.deepEqual(
    agentModel({ available: false, setUp: true, reason: "The key was refused." }, true, say),
    { state: "blocked", why: "failed The key was refused.", connected: false },
  );
});

test("without a network a model of the computer goes on, and another one waits", () => {
  const status = { available: true, setUp: true } as const;
  assert.deepEqual(agentModel({ ...status, local: true }, false, say), { state: "ready" });
  assert.deepEqual(agentModel({ ...status, local: false }, false, say), {
    state: "blocked",
    why: "offline",
    connected: true,
  });
  assert.deepEqual(agentModel({ ...status, local: false }, true, say), { state: "ready" });
});

test("with no model the rows of the agent go, and leave no separator and no empty menu", () => {
  const rows = [
    { label: "Copy", run },
    "-",
    { label: "Ask the agent", agent: true, sub: [{ label: "Explain", run }] },
    "-",
    { label: "More", sub: [{ label: "Suggest", agent: true, run }] },
  ] as const;
  assert.deepEqual(names(rowsWith(NONE, rows)), ["Copy"]);
  assert.deepEqual(names(rowsWith({ state: "unknown" }, rows)), ["Copy"]);
  assert.equal(rowsWith({ state: "ready" }, rows), rows);
  assert.deepEqual(
    names(rowsWith(NONE, [{ label: "A", run }, "-", rows[2], "-", { label: "B", run }])),
    ["A", "-", "B"],
  );
});

test("with a model that cannot be used the rows stay, with the reason", () => {
  const [, asked] = rowsWith({ state: "blocked", why: "No network.", connected: true }, [
    { label: "Copy", run },
    { label: "Ask", agent: true, run },
  ]);
  assert.ok(asked !== "-" && asked !== undefined && "label" in asked);
  assert.equal(asked.reason, "No network.");
});
