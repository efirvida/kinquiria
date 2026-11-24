import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import {
  createPassageTimer,
  PASSAGE_HIGHLIGHT_MS,
  passageHighlight,
} from "../src/renderer/views/reader/passage-highlight.ts";

describe("passageHighlight", () => {
  const shown = { hash: "#/reader?a", dismissed: false };
  it("is put away by the time running out, a find or a click, once", () => {
    const away = passageHighlight(shown, { type: "expire" });
    assert.equal(away.dismissed, true);
    assert.equal(passageHighlight(away, { type: "dismiss" }), away);
  });
  it("shows again for a new address and stays for the same one", () => {
    const away = passageHighlight(shown, { type: "dismiss" });
    assert.equal(passageHighlight(away, { type: "address", hash: "#/reader?a" }), away);
    assert.deepEqual(passageHighlight(away, { type: "address", hash: "#/reader?b" }), {
      hash: "#/reader?b",
      dismissed: false,
    });
  });
});

describe("the passage timer", () => {
  const clock = {
    setTimeout: (run: () => void, ms: number) => globalThis.setTimeout(run, ms),
    clearTimeout: (handle: unknown) => globalThis.clearTimeout(handle as NodeJS.Timeout),
  };
  it("expires after 8 seconds, not before", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      let expired = 0;
      const timer = createPassageTimer(() => expired++, clock);
      timer.start();
      mock.timers.tick(PASSAGE_HIGHLIGHT_MS - 1);
      assert.equal(expired, 0);
      assert.equal(timer.running(), true);
      mock.timers.tick(1);
      assert.equal(expired, 1);
      assert.equal(timer.running(), false);
    } finally {
      mock.timers.reset();
    }
  });
  it("does not expire once cancelled, and starting again restarts the count", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      let expired = 0;
      const timer = createPassageTimer(() => expired++, clock);
      timer.start();
      timer.cancel();
      mock.timers.tick(PASSAGE_HIGHLIGHT_MS * 2);
      assert.equal(expired, 0);
      timer.start();
      mock.timers.tick(5000);
      timer.start();
      mock.timers.tick(5000);
      assert.equal(expired, 0);
      mock.timers.tick(3000);
      assert.equal(expired, 1);
    } finally {
      mock.timers.reset();
    }
  });
});
