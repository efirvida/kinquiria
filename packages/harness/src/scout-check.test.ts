import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { checkScoutFindings } from "./index.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "scout-check-"));
  mkdirSync(join(root, "src"));
  writeFileSync(
    join(root, "src/a.ts"),
    ["line one", "export const REVIEW_EXPOSURE = {", "  blind: 1,", "};", "other"].join("\n"),
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const report = (findings: unknown[]) => ({
  ok: true,
  artifactIds: [],
  claimIds: [],
  derivationIds: [],
  checksRun: [],
  checksFailed: [],
  findings,
});

describe("checkScoutFindings", () => {
  it("confirms a finding whose cited lines contain its symbol", () => {
    const result = checkScoutFindings(
      report([
        { ref: "src/a.ts:2", note: "defines it", symbol: "REVIEW_EXPOSURE" },
        { ref: "src/a.ts:2-3", note: "range", symbol: "blind" },
      ]),
      root,
    );
    assert.deepEqual(
      result.findings.map((f) => f.status),
      ["confirmed", "confirmed"],
    );
    assert.equal(result.allConfirmed, true);
  });

  it("flags a line number that is off, instead of trusting it", () => {
    const result = checkScoutFindings(
      report([{ ref: "src/a.ts:5", note: "x", symbol: "REVIEW_EXPOSURE" }]),
      root,
    );
    assert.equal(result.findings[0]?.status, "mismatch");
    assert.equal(result.allConfirmed, false);
  });

  it("says when a finding has no symbol to check, a file is missing, or the line does not exist", () => {
    const result = checkScoutFindings(
      report([
        { ref: "src/a.ts:2", note: "no symbol" },
        { ref: "src/none.ts:1", note: "x", symbol: "y" },
        { ref: "src/a.ts:99", note: "x", symbol: "y" },
      ]),
      root,
    );
    assert.deepEqual(
      result.findings.map((f) => f.status),
      ["unchecked", "missing_file", "out_of_range"],
    );
    assert.equal(result.allConfirmed, false);
  });

  it("never reads outside the root", () => {
    const result = checkScoutFindings(
      report([
        { ref: "../../etc/passwd:1", note: "x", symbol: "root" },
        { ref: "/etc/passwd:1", note: "x", symbol: "root" },
      ]),
      root,
    );
    assert.deepEqual(
      result.findings.map((f) => f.status),
      ["refused", "refused"],
    );
  });

  it("refuses a report that is not a valid scout report", () => {
    assert.throws(() => checkScoutFindings({ ok: true }, root), /not a valid scout report/);
  });
});
