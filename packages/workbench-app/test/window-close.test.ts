import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCloseGate } from "../src/main/window-close.ts";

function rig() {
  const log: string[] = [];
  const prevented: boolean[] = [];
  const gate = createCloseGate({
    ask: () => log.push("ask"),
    allow: () => log.push("close"),
  });
  const attempt = () => {
    let stopped = false;
    gate.onClose({ preventDefault: () => (stopped = true) });
    prevented.push(stopped);
    return stopped;
  };
  return { gate, log, attempt };
}

describe("closing the window with unsaved text", () => {
  it("closes at once when nothing is unsaved", () => {
    const { attempt, log } = rig();
    assert.equal(attempt(), false);
    assert.deepEqual(log, []);
  });

  it("holds the close and asks the page when some text is unsaved", () => {
    const { gate, attempt, log } = rig();
    gate.setUnsaved(2);
    assert.equal(attempt(), true);
    assert.deepEqual(log, ["ask"]);
  });

  it("closes when the page says it may, and only then", () => {
    const { gate, attempt, log } = rig();
    gate.setUnsaved(1);
    attempt();
    assert.deepEqual(log, ["ask"]);
    gate.confirm();
    assert.deepEqual(log, ["ask", "close"]);
    // The close that follows is not held again.
    assert.equal(attempt(), false);
  });

  it("a close asked while the question is open is held and does not ask twice", () => {
    const { gate, attempt, log } = rig();
    gate.setUnsaved(1);
    attempt();
    assert.equal(attempt(), true);
    assert.deepEqual(log, ["ask"]);
  });

  it("asks again after the person cancelled", () => {
    const { gate, attempt, log } = rig();
    gate.setUnsaved(1);
    attempt();
    gate.cancel();
    attempt();
    assert.deepEqual(log, ["ask", "ask"]);
  });

  it("closes when the unsaved text was saved meanwhile, and when the page reloads or is gone", () => {
    const { gate, attempt } = rig();
    gate.setUnsaved(1);
    gate.setUnsaved(0);
    assert.equal(attempt(), false);
    gate.setUnsaved(3);
    gate.reset();
    assert.equal(attempt(), false);
  });

  it("takes only a count: anything else counts as none", () => {
    const { gate, attempt } = rig();
    gate.setUnsaved("many" as unknown as number);
    assert.equal(attempt(), false);
    gate.setUnsaved(-1);
    assert.equal(attempt(), false);
  });
});
