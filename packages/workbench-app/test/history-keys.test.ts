import assert from "node:assert/strict";
import { test } from "node:test";
import { historyStep } from "../src/renderer/shell/useHistoryKeys.ts";

const press = (more: object) => ({
  key: "",
  code: "",
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  defaultPrevented: false,
  ...more,
});

test("Alt and the arrows go back and forward, unless who has the keyboard took them", () => {
  const back = press({ key: "ArrowLeft", altKey: true });
  assert.equal(historyStep(back, false), -1);
  assert.equal(historyStep(press({ key: "ArrowRight", altKey: true }), false), 1);
  for (const other of ["defaultPrevented", "ctrlKey", "shiftKey", "metaKey"])
    assert.equal(historyStep({ ...back, [other]: true }, false), undefined);
  assert.equal(historyStep(press({ key: "ArrowLeft" }), false), undefined);
});

test("on a Mac they are the brackets with the command key, and Alt is left to the text", () => {
  assert.equal(historyStep(press({ code: "BracketLeft", metaKey: true }), true), -1);
  assert.equal(historyStep(press({ code: "BracketRight", metaKey: true }), true), 1);
  assert.equal(historyStep(press({ key: "ArrowLeft", altKey: true }), true), undefined);
});
