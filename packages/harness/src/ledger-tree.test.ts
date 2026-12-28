import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stopWatching } from "@kinquiria/core/tree-watch";
import { assertLedgerTree } from "./pdf.js";

test.after(() => stopWatching());

function tree() {
  const workspace = mkdtempSync(join(tmpdir(), "gs-ledger-tree-"));
  const root = join(workspace, "lib");
  mkdirSync(join(root, "ledger/journal"), { recursive: true });
  mkdirSync(join(root, "library/records"), { recursive: true });
  writeFileSync(join(root, "library/records/a.json"), "{}");
  return { workspace, root, done: () => rmSync(workspace, { recursive: true, force: true }) };
}

test("a validated ledger tree is validated again when a symlink appears, even right after a pass", () => {
  const t = tree();
  try {
    assertLedgerTree(t.workspace, t.root);
    assertLedgerTree(t.workspace, t.root);
    symlinkSync("../..", join(t.root, "library/records/escape"));
    assert.throws(() => assertLedgerTree(t.workspace, t.root), /symlink/);
  } finally {
    t.done();
  }
});

test("a file replaced by a symlink is refused on the next call", () => {
  const t = tree();
  try {
    assertLedgerTree(t.workspace, t.root);
    rmSync(join(t.root, "library/records/a.json"));
    symlinkSync("/etc/hostname", join(t.root, "library/records/a.json"));
    assert.throws(() => assertLedgerTree(t.workspace, t.root), /symlink/);
  } finally {
    t.done();
  }
});

test("a journal edited in place to point outside the ledger is refused although no directory changed", () => {
  const t = tree();
  try {
    const journal = join(t.root, "ledger/journal/1.prepare.json");
    writeFileSync(
      journal,
      JSON.stringify({ transaction: { changes: [{ path: "library/records/a.json" }] } }),
    );
    assertLedgerTree(t.workspace, t.root);
    assertLedgerTree(t.workspace, t.root);
    writeFileSync(
      journal,
      JSON.stringify({ transaction: { changes: [{ path: "../../outside" }] } }),
    );
    const later = new Date(Date.now() + 5000);
    utimesSync(journal, later, later);
    assert.throws(() => assertLedgerTree(t.workspace, t.root), /ledger root/);
  } finally {
    t.done();
  }
});

test("an unchanged tree is much cheaper to check again than the first time", () => {
  const t = tree();
  try {
    for (let i = 0; i < 3000; i++)
      writeFileSync(join(t.root, "library/records", `f${i}.json`), "{}");
    const first = process.hrtime.bigint();
    assertLedgerTree(t.workspace, t.root);
    const firstMs = Number(process.hrtime.bigint() - first) / 1e6;
    // The best of them: the news of what was just written can arrive late, and then a pass looks again.
    const again = Array.from({ length: 20 }, () => {
      const started = process.hrtime.bigint();
      assertLedgerTree(t.workspace, t.root);
      return Number(process.hrtime.bigint() - started) / 1e6;
    });
    const eachMs = Math.min(...again);
    // The first pass stats every file; the next ones read three directories and no file.
    assert.ok(
      eachMs < firstMs / 2,
      `first ${firstMs.toFixed(1)} ms, unchanged ${eachMs.toFixed(1)} ms`,
    );
  } finally {
    t.done();
  }
});

test("a symlink planted later is found once the watcher has seen it", async () => {
  const t = tree();
  try {
    assertLedgerTree(t.workspace, t.root, { reading: true });
    assertLedgerTree(t.workspace, t.root, { reading: true }); // trusted: the watcher has seen nothing
    symlinkSync("../..", join(t.root, "library/records/escape"));
    // The event arrives on a later turn of the event loop.
    await new Promise((done) => setTimeout(done, 300));
    assert.throws(() => assertLedgerTree(t.workspace, t.root), /symlink/);
  } finally {
    t.done();
  }
});

test("a library of a thousand references is accepted: more than ten thousand files", () => {
  const t = tree();
  try {
    for (let i = 0; i < 10_050; i++)
      writeFileSync(join(t.root, "library/records", `f${i}.json`), "");
    assert.doesNotThrow(() => assertLedgerTree(t.workspace, t.root));
  } finally {
    t.done();
  }
});

test("an import of hundreds of references is accepted: a journal of more than two megabytes", () => {
  const t = tree();
  try {
    const path = "library/records/a.json";
    writeFileSync(
      join(t.root, "ledger/journal/1.prepare.json"),
      JSON.stringify({
        transaction: { changes: [{ path }] },
        staged: { [path]: "x".repeat(3 * 1024 * 1024) },
      }),
    );
    assert.doesNotThrow(() => assertLedgerTree(t.workspace, t.root));
  } finally {
    t.done();
  }
});
