import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  CANONICALIZATION_VERSION,
  FileLedger,
  revisionHash,
  sha256Hex,
} from "@gentle-science/ledger";
import { buildRecordHandoff, buildRecordManuscript, HANDOFF_TEXT_LIMIT } from "./index.js";

const TS = "2026-10-24T12:00:00Z";
let workspace: string;
beforeEach(async () => {
  workspace = mkdtempSync(join(tmpdir(), "record-tools-"));
  const ledger = new FileLedger(join(workspace, "research"));
  const bytes = JSON.stringify({ kind: "source", id: "S-1", title: "A paper" });
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: "seed",
      phase: "commit",
      ts: TS,
      author: { id: "fixture" },
      canonicalization: CANONICALIZATION_VERSION,
      baseRevisions: [],
      eventId: "seed",
      changes: [
        {
          path: "sources/S-1.json",
          operation: "create",
          newByteHash: sha256Hex(bytes),
          newCanonicalHash: revisionHash(JSON.parse(bytes)),
        },
      ],
    },
    event: {
      schemaVersion: 1,
      id: "seed",
      ts: TS,
      type: "derivation",
      activity: { kind: "fetch", instrument: "fixture", capabilityVersion: "1" },
      used: [],
      generated: [{ kind: "source", id: "S-1" }],
      agent: { id: "fixture" },
      outcome: "success",
    },
    contents: { "sources/S-1.json": bytes },
  });
  assert.equal(result.accepted, true);
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

describe("buildRecordHandoff", () => {
  it("returns the handoff as text with integrity first, for a ledger inside the workspace", async () => {
    const result = await buildRecordHandoff({ workspace, ledgerRoot: "research" });
    assert.equal(result.integrityOk, true);
    assert.match(result.markdown, /# Research handoff/);
    assert.match(result.markdown, /No drift or conflicts detected/);
    assert.equal(result.truncated, false);
  });

  it("puts a finding first when the record drifted", async () => {
    writeFileSync(join(workspace, "research/sources/S-1.json"), "{}\n");
    const result = await buildRecordHandoff({ workspace, ledgerRoot: "research" });
    assert.equal(result.integrityOk, false);
    assert.match(result.markdown, /Resolve before relying on anything below/);
  });

  it("caps what it sends to the model and says it did", async () => {
    assert.ok(HANDOFF_TEXT_LIMIT > 1000);
    const result = await buildRecordHandoff({ workspace, ledgerRoot: "research", maxChars: 200 });
    assert.equal(result.truncated, true);
    assert.ok(result.markdown.length <= 200 + 200);
    assert.match(result.markdown, /truncated/);
  });

  it("refuses a directory that is not a ledger, and one outside the workspace", async () => {
    mkdirSync(join(workspace, "empty"));
    await assert.rejects(
      buildRecordHandoff({ workspace, ledgerRoot: "empty" }),
      /existing ledger is required/,
    );
    assert.equal(existsSync(join(workspace, "empty/ledger")), false);
    await assert.rejects(
      buildRecordHandoff({ workspace, ledgerRoot: ".." }),
      /inside caller workspace/,
    );
  });
});

describe("buildRecordManuscript", () => {
  const write = (path: string, text: string) => {
    mkdirSync(join(workspace, path, ".."), { recursive: true });
    writeFileSync(join(workspace, path), text);
  };

  it("builds a manuscript from a template into an output directory inside the workspace", async () => {
    write("draft.md", "# Title\n\nPlain text without placeholders.\n");
    const result = await buildRecordManuscript({
      workspace,
      ledgerRoot: "research",
      templatePath: "draft.md",
      outDir: "out",
    });
    assert.equal(result.ok, true, JSON.stringify(result.problems));
    assert.match(
      readFileSync(join(workspace, "out/manuscript.md"), "utf8"),
      /Plain text without placeholders/,
    );
    assert.ok(result.files.includes("manuscript.md"));
  });

  it("fails closed: an unresolvable placeholder is reported and left visible, never filled in", async () => {
    write("draft.md", "Result: {{value:A-9#mean}}\n");
    const result = await buildRecordManuscript({
      workspace,
      ledgerRoot: "research",
      templatePath: "draft.md",
      outDir: "out",
    });
    assert.equal(result.ok, false);
    assert.ok(result.problems.length > 0);
    assert.match(
      readFileSync(join(workspace, "out/manuscript.md"), "utf8"),
      /\{\{value:A-9#mean\}\}/,
    );
  });

  it("refuses a template or output directory outside the workspace, and an oversized template", async () => {
    await assert.rejects(
      buildRecordManuscript({
        workspace,
        ledgerRoot: "research",
        templatePath: "../t.md",
        outDir: "out",
      }),
      /inside caller workspace/,
    );
    write("draft.md", "x");
    await assert.rejects(
      buildRecordManuscript({
        workspace,
        ledgerRoot: "research",
        templatePath: "draft.md",
        outDir: "../out",
      }),
      /inside caller workspace/,
    );
    write("big.md", "x".repeat(2 * 1024 * 1024));
    await assert.rejects(
      buildRecordManuscript({
        workspace,
        ledgerRoot: "research",
        templatePath: "big.md",
        outDir: "out",
      }),
      /template is too large/,
    );
  });
});
