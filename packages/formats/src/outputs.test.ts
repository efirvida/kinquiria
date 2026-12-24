import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { placeOutput, settleText } from "./outputs.js";

type NbOutput = { output_type: string; [extra: string]: unknown };

const out = (text: string, name = "stdout") => ({ output_type: "stream", name, text }) as NbOutput;
const shown = (text: string, extra: Record<string, unknown> = {}) =>
  ({
    output_type: "display_data",
    data: { "text/plain": text },
    metadata: {},
    ...extra,
  }) as unknown as NbOutput;

describe("placeOutput", () => {
  it("the first output of a run replaces what the cell held", () => {
    assert.deepEqual(placeOutput([out("old")], out("new"), true), [out("new")]);
  });

  it("joins chunks of the same stream and keeps other streams apart", () => {
    let held = placeOutput([], out("a"), true);
    held = placeOutput(held, out("b"), false);
    held = placeOutput(held, out("e", "stderr"), false);
    assert.deepEqual(held, [out("ab"), out("e", "stderr")]);
  });

  it("an update_display_data replaces the output with that display id, in place", () => {
    let held = placeOutput([], shown("0%", { display_id: "p" }), true);
    held = placeOutput(held, out("between"), false);
    held = placeOutput(held, shown("100%", { display_id: "p", update: true }), false);
    assert.equal(held.length, 2);
    assert.deepEqual((held[0] as unknown as { data: unknown }).data, { "text/plain": "100%" });
  });

  it("an update for a display that is not there adds nothing", () => {
    const held = placeOutput([out("x")], shown("?", { display_id: "none", update: true }), false);
    assert.deepEqual(held, [out("x")]);
  });

  it("the transient display_id and update never reach the stored output", () => {
    const [kept] = placeOutput([], shown("a", { display_id: "p" }), true);
    assert.equal("display_id" in (kept as object), false);
    assert.equal(
      (kept as unknown as { metadata: { display_id: string } }).metadata.display_id,
      "p",
    );
  });
});

describe("settleText", () => {
  it("a carriage return overwrites the line, as a progress bar expects", () => {
    assert.equal(settleText("10%\r50%\r100%\ndone"), "100%\ndone");
  });
  it("a shorter rewrite leaves the rest of the longer line", () => {
    assert.equal(settleText("abcdef\rxy"), "xycdef");
  });
  it("a backspace steps back", () => {
    assert.equal(settleText("ab\bc"), "ac");
  });
  it("text without them is untouched", () => {
    assert.equal(settleText("a\nb"), "a\nb");
  });
});
