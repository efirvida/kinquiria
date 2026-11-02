import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  changeRows,
  codeRows,
  decision,
  diffLabel,
  type Offer,
} from "../src/renderer/views/agent/remember-rows.ts";

const text = (rows: ReturnType<typeof changeRows>) =>
  rows.map(
    (row) => `${row.sign}${row.parts.map((p) => (p.mark ? `[${p.text}]` : p.text)).join("")}`,
  );

describe("the rows of the code a run asks for", () => {
  it("lists every line, unmarked and with no sign", () => {
    const rows = codeRows("# note\nx = 1\nx");
    assert.deepEqual(
      rows.map((r) => r.sign),
      [" ", " ", " "],
    );
    assert.deepEqual(
      rows.map((r) => r.parts.map((p) => p.text).join("")),
      ["# note", "x = 1", "x"],
    );
  });
});

describe("the rows of the change an edit asks for", () => {
  it("shows only the lines that change, with the differing word marked", () => {
    const before = "# resamples: 1000 of the coupons\nx = 1\nidx = rng(len(x), (1000, len(x)))";
    const after = "# resamples: 2000 of the coupons\nx = 1\nidx = rng(len(x), (2000, len(x)))";
    assert.deepEqual(text(changeRows(before, after)), [
      "-# resamples: [1000] of the coupons",
      "+# resamples: [2000] of the coupons",
      "-idx = rng(len(x), ([1000], len(x)))",
      "+idx = rng(len(x), ([2000], len(x)))",
    ]);
  });

  it("marks whole words, never half of one", () => {
    assert.deepEqual(text(changeRows("fit(a1)", "fit(a2)")), ["-fit([a1])", "+fit([a2])"]);
  });

  it("marks an added or removed line as a whole", () => {
    assert.deepEqual(text(changeRows("a\nb", "a\nb\nc")), ["+[c]"]);
    assert.deepEqual(text(changeRows("a\nb\nc", "a\nc")), ["-[b]"]);
  });

  it("shows removed lines before the added ones when the counts differ", () => {
    assert.deepEqual(text(changeRows("a\nb", "x")), ["-[a]", "-[b]", "+[x]"]);
  });

  it("is empty when nothing changed", () => {
    assert.deepEqual(changeRows("same", "same"), []);
  });
});

describe("the description of the diff for a person who does not see it", () => {
  const run: Offer = { kind: "run", notebook: "a.ipynb", cell: "cell 4", after: "x" };
  it("names the cell and counts the lines", () => {
    assert.equal(
      diffLabel(run, codeRows("a\nb\nc\nd\ne")),
      "The code this confirmation asks to run: cell 4, five lines",
    );
    const edit: Offer = { ...run, kind: "edit", before: "a\nb", after: "c\nd" };
    assert.equal(
      diffLabel(edit, changeRows("a\nb", "c\nd")),
      "The change this confirmation asks for: two lines replaced in cell 4",
    );
    assert.equal(
      diffLabel(edit, changeRows("a", "a\nb")),
      "The change this confirmation asks for: no lines removed, one line added in cell 4",
    );
  });
});

describe("the answer a click produces", () => {
  it("carries the scope only for an approval with the box ticked", () => {
    assert.deepEqual(decision(true, true, "project"), {
      approved: true,
      remember: { scope: "project" },
    });
    assert.deepEqual(decision(true, false, "project"), { approved: true });
  });
  it("never carries a scope on a denial, ticked or not", () => {
    assert.deepEqual(decision(false, true, "everywhere"), { approved: false });
    assert.deepEqual(decision(false, false, "notebook"), { approved: false });
  });
});
