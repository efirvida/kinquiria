import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { describeDrift, lineDiff } from "./drift-diff.js";
import { sha256Hex } from "./engine.js";

describe("lineDiff", () => {
  it("prefixes removed and added lines and shows limited context", () => {
    const a = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].join("\n");
    const b = ["1", "2", "3", "4", "five", "6", "7", "8", "9"].join("\n");
    assert.deepEqual(lineDiff(a, b, { context: 1 }), ["  4", "- 5", "+ five", "  6"]);
  });

  it("marks skipped unchanged stretches between hunks", () => {
    const a = "a\nb\nc\nd\ne\nf\ng\nh\n";
    const b = "A\nb\nc\nd\ne\nf\ng\nH\n";
    assert.deepEqual(lineDiff(a, b, { context: 1 }), [
      "- a",
      "+ A",
      "  b",
      "  …",
      "  g",
      "- h",
      "+ H",
    ]);
  });

  it("is empty for identical text and handles added and removed tails", () => {
    assert.deepEqual(lineDiff("x\n", "x\n"), []);
    assert.deepEqual(lineDiff("x\n", "x\ny\n", { context: 1 }), ["  x", "+ y"]);
    assert.deepEqual(lineDiff("x\ny\n", "x\n", { context: 1 }), ["  x", "- y"]);
  });

  it("caps the output with an explicit count of the lines left out", () => {
    const a = Array.from({ length: 10 }, (_, i) => `a${i}`).join("\n");
    const b = Array.from({ length: 10 }, (_, i) => `b${i}`).join("\n");
    const out = lineDiff(a, b, { maxLines: 4 });
    assert.equal(out.length, 5);
    assert.deepEqual(out.slice(0, 4), ["- a0", "- a1", "- a2", "- a3"]);
    assert.equal(out[4], "… 16 more lines");
  });
});

describe("describeDrift", () => {
  let root: string;
  beforeEach(() => {
    root = join(tmpdir(), `drift-diff-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(join(root, "claims"), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const keep = (bytes: string) => {
    const hex = sha256Hex(bytes).slice("sha256:".length);
    mkdirSync(join(root, "ledger/revisions", hex.slice(0, 2)), { recursive: true });
    writeFileSync(join(root, "ledger/revisions", hex.slice(0, 2), `${hex}.json`), bytes);
    return `sha256:${hex}`;
  };

  it("diffs the retained admitted revision against the live file", () => {
    const admitted = keep('{\n  "text": "old"\n}\n');
    writeFileSync(join(root, "claims/C-1.json"), '{\n  "text": "new"\n}\n');
    assert.deepEqual(describeDrift(root, { path: "claims/C-1.json", admittedByteHash: admitted }), [
      "  {",
      '-   "text": "old"',
      '+   "text": "new"',
      "  }",
    ]);
  });

  it("says so when the admitted bytes are not retained, or are not the bytes they claim", () => {
    writeFileSync(join(root, "claims/C-1.json"), "live\n");
    const missing = `sha256:${"ab".repeat(32)}`;
    assert.match(
      describeDrift(root, { path: "claims/C-1.json", admittedByteHash: missing }).join("\n"),
      /admitted revision bytes not available/,
    );
    const hex = "cd".repeat(32);
    mkdirSync(join(root, "ledger/revisions/cd"), { recursive: true });
    writeFileSync(join(root, `ledger/revisions/cd/${hex}.json`), "tampered\n");
    assert.match(
      describeDrift(root, { path: "claims/C-1.json", admittedByteHash: `sha256:${hex}` }).join(
        "\n",
      ),
      /admitted revision bytes not available/,
    );
  });

  it("says so when the report names no admitted revision or the live file is gone", () => {
    assert.match(
      describeDrift(root, { path: "claims/C-1.json" }).join("\n"),
      /admitted revision bytes not available/,
    );
    const admitted = keep("x\n");
    assert.match(
      describeDrift(root, { path: "claims/C-1.json", admittedByteHash: admitted }).join("\n"),
      /live file not readable/,
    );
  });
});
