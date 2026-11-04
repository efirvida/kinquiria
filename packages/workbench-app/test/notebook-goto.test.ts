import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cellLine, gotoBlocked, traceBody } from "../src/renderer/views/notebook/cellchrome.ts";

describe("the line an error names", () => {
  it("reads a single frame of the cell", () => {
    assert.equal(
      cellLine([
        "Traceback (most recent call last):",
        '  File "<cell>", line 4, in <module>',
        "ValueError: x",
      ]),
      4,
    );
  });
  it("uses the last frame of the cell when there are several", () => {
    const tb = [
      '  File "<cell>", line 2, in <module>',
      "    f()",
      '  File "/usr/lib/x.py", line 90, in f',
      '  File "<cell>", line 7, in f',
      "ValueError",
    ];
    assert.equal(cellLine(tb), 7);
  });
  it("names no line without a frame of the cell", () => {
    assert.equal(cellLine(['  File "/usr/lib/x.py", line 3, in f']), undefined);
  });
  it("names no line for an error with only a name", () => {
    assert.equal(cellLine(["ValueError: boom"]), undefined);
    assert.equal(cellLine([]), undefined);
  });
  it("ignores line 0 and garbage", () => {
    assert.equal(cellLine(['File "<cell>", line 0, in <module>']), undefined);
    assert.equal(cellLine(['File "<cell>", line x, in <module>']), undefined);
  });
  it("ignores a number too large to be a line", () => {
    assert.equal(cellLine([`File "<cell>", line ${"9".repeat(40)}, in <module>`]), undefined);
  });
  it("reads through terminal colour codes", () => {
    assert.equal(cellLine(['File \u001b[0;32m"<cell>"\u001b[0m, line 5']), 5);
  });
});

describe("whether Go to line can act", () => {
  it("can when the line is in the cell", () => assert.equal(gotoBlocked(3, 3), undefined));
  it("says the cell was edited when the line is gone", () =>
    assert.equal(gotoBlocked(4, 3), "the cell was edited since this run"));
  it("says the error names no line", () =>
    assert.equal(gotoBlocked(undefined, 3), "the error does not name a line"));
});

describe("the traceback under an error's headline", () => {
  it("drops the closing line that repeats the headline", () => {
    assert.equal(
      traceBody("NameError", "name 'z' is not defined", [
        "Traceback (most recent call last):",
        '  File "<cell>", line 2, in <module>',
        "NameError: name 'z' is not defined",
      ]),
      'Traceback (most recent call last):\n  File "<cell>", line 2, in <module>',
    );
  });
  it("keeps a traceback that does not end with it, and has no colour codes", () => {
    assert.equal(traceBody("E", "v", ["\u001b[31mline\u001b[0m", "other"]), "line\nother");
  });
  it("is empty when the headline was all there was", () => {
    assert.equal(traceBody("E", "v", ["E: v"]), "");
  });
});
