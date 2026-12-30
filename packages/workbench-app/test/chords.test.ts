import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canBeKeys, chordOf, pressOf } from "../src/renderer/ui/chords.ts";

const press = (key: string, code: string, mods: Partial<KeyboardEvent> = {}) => ({
  key,
  code,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("keys a person changed", () => {
  it("are written as the screen writes them", () => {
    assert.equal(chordOf(press("b", "KeyB", { ctrlKey: true, altKey: true })), "Ctrl+Alt+B");
    assert.equal(chordOf(press("F2", "F2")), "F2");
    // Alt with a letter gives another sign on some keyboards, and Shift with a digit.
    assert.equal(chordOf(press("∫", "KeyB", { altKey: true })), "Alt+B");
    assert.equal(chordOf(press("%", "Digit5", { altKey: true, shiftKey: true })), "Alt+Shift+5");
    assert.equal(chordOf(press("_", "Minus", { ctrlKey: true, shiftKey: true })), "Ctrl+Shift+-");
    assert.equal(chordOf(press("Control", "ControlLeft", { ctrlKey: true })), undefined);
  });

  it("are pressed again as the same chord", () => {
    for (const chord of [
      "Ctrl+Alt+B",
      "Ctrl+Shift+F",
      "F12",
      "Shift+F12",
      "Ctrl+/",
      "Ctrl+\\",
      "Ctrl+Shift+-",
      "Alt+Z",
      "Ctrl+Enter",
      "Ctrl+,",
      "Ctrl+0",
    ])
      assert.equal(chordOf(pressOf(chord) as KeyboardEvent), chord);
  });

  it("are not those that write something", () => {
    assert.ok(canBeKeys("Ctrl+B") && canBeKeys("F6") && canBeKeys("Alt+Shift+F"));
    assert.ok(!canBeKeys("B") && !canBeKeys("Shift+B") && !canBeKeys("Enter"));
  });
});
