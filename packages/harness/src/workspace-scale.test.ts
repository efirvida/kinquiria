import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { proposeChange } from "./proposals.js";
import {
  buildContextCard,
  buildWorkspaceIndex,
  rebuildWorkspaceIndex,
  WORKSPACE_LIMITS,
  workspaceIndexCounters,
  workspaceSearch,
} from "./workspace.js";

const NOTES = 2000;
const CLAIMS = 500;
let workspace: string;
const where = () => ({
  workspace,
  notesDir: "notes",
  proposalsRoot: "research/proposals",
  ledgerRoot: "ledger",
});
const note = (i: number) => join(workspace, `notes/n-${String(i).padStart(4, "0")}.md`);
const reads = () => workspaceIndexCounters.filesRead;
const ms = (run: () => void, times: number) => {
  const start = process.hrtime.bigint();
  for (let i = 0; i < times; i++) run();
  return Number(process.hrtime.bigint() - start) / 1e6 / times;
};

before(async () => {
  workspace = mkdtempSync(join(tmpdir(), "workspace-scale-"));
  mkdirSync(join(workspace, "notes"));
  mkdirSync(join(workspace, "ledger/claims"), { recursive: true });
  for (let i = 0; i < NOTES; i++)
    writeFileSync(note(i), `# Note ${i}\nBody of note ${i} about fatigue and [[n-0000]].\n`);
  for (let i = 0; i < CLAIMS; i++)
    writeFileSync(
      join(workspace, `ledger/claims/C-${String(i).padStart(4, "0")}.json`),
      JSON.stringify({ id: `C-${String(i).padStart(4, "0")}`, kind: "claim", text: `Claim ${i}` }),
    );
  await proposeChange({
    workspace,
    proposalsRoot: "research/proposals",
    target: "notes/n-0001.md",
    change: { type: "replace", quote: "Body", prefix: "\n", suffix: " of", replacement: "Text" },
  });
});
after(() => rmSync(workspace, { recursive: true, force: true }));

describe("the kept workspace index at 2,000 notes and more (ADR-0014 acceptance check 3)", () => {
  it("adds the same small card to the prompt however many items the project holds", () => {
    const state = {
      activeView: "editor",
      openFile: { path: "notes/n-0001.md", revision: "sha256:abc", selection: "L3:1-L3:9" },
      selectedIds: Array.from({ length: 300 }, (_, i) => `C-${String(i).padStart(4, "0")}`),
    };
    const small = mkdtempSync(join(tmpdir(), "workspace-small-"));
    try {
      mkdirSync(join(small, "notes"));
      writeFileSync(join(small, "notes/n-0001.md"), "# one\nBody of note.\n");
      const few = buildContextCard(
        state,
        buildWorkspaceIndex({ workspace: small, notesDir: "notes" }),
      );
      const many = buildContextCard(state, buildWorkspaceIndex(where()));
      assert.equal(buildWorkspaceIndex(where()).items.length, NOTES + CLAIMS + 1);
      const cap = WORKSPACE_LIMITS.cardTokens * 4;
      assert.ok(
        few.text.length <= cap && many.text.length <= cap,
        `${few.text.length} ${many.text.length}`,
      );
      // Only the selection and the pending count can differ: the card does not grow with the project.
      assert.ok(
        Math.abs(many.text.length - few.text.length) < 40,
        `${few.text.length} vs ${many.text.length}`,
      );
      assert.ok(many.dropped > 0);
    } finally {
      rmSync(small, { recursive: true, force: true });
    }
  });

  it("does not read a file on a turn where nothing changed, and reads only what changed", () => {
    const first = buildWorkspaceIndex(where());
    const before = reads();
    const again = buildWorkspaceIndex(where());
    assert.equal(reads(), before, "an unchanged turn read files");
    assert.equal(again, first);
    writeFileSync(note(7), "# Note 7\nBody of note 7 about creep.\n");
    const changed = buildWorkspaceIndex(where());
    assert.equal(reads() - before, 1);
    assert.equal(changed.items.length, first.items.length);
    assert.equal(workspaceSearch({ ...where(), query: "creep" }).hits[0]?.id, "note:n-0007");
    rmSync(note(7));
    assert.equal(buildWorkspaceIndex(where()).items.length, first.items.length - 1);
    assert.equal(workspaceSearch({ ...where(), query: "creep" }).total, 0);
    writeFileSync(note(7), "# Note 7\nBody of note 7 about fatigue and [[n-0000]].\n");
  });

  it("reports the time of a kept turn against a full rebuild", () => {
    buildWorkspaceIndex(where());
    const rebuild = ms(() => rebuildWorkspaceIndex(where()), 3);
    const kept = ms(() => buildWorkspaceIndex(where()), 20);
    console.log(
      `workspace index, ${NOTES} notes + ${CLAIMS} claims: full rebuild ${rebuild.toFixed(1)} ms, kept turn ${kept.toFixed(1)} ms`,
    );
    assert.ok(kept < rebuild, `${kept} !< ${rebuild}`);
  });

  it("a proposal goes stale when a revision it was bound to changes, over the kept index", () => {
    const proposal = () =>
      buildWorkspaceIndex(where()).items.find((i: { kind: string }) => i.kind === "proposal");
    const fresh = proposal();
    assert.equal(fresh?.meta?.status, "pending");
    assert.equal(fresh?.meta?.inputsChanged, undefined);
    const target = buildWorkspaceIndex(where()).items.find((i) => i.id === "note:n-0001");
    writeFileSync(
      note(1),
      "# Note 1\nA person rewrote this note, so the proposal no longer fits.\n",
    );
    const stale = proposal();
    assert.equal(stale?.meta?.inputsChanged, "true");
    assert.equal(stale?.revision, fresh?.revision, "the proposal itself is unchanged");
    assert.notEqual(
      buildWorkspaceIndex(where()).items.find((i) => i.id === "note:n-0001")?.revision,
      target?.revision,
    );
  });

  it("a full rebuild recovers a state the kept index cannot see (same size, same time)", () => {
    const file = note(9);
    const { mtime } = statSync(file);
    const original = buildWorkspaceIndex(where()).items.find((i) => i.id === "note:n-0009");
    const size = statSync(file).size;
    writeFileSync(
      file,
      "# Note 9\nBody of note 9 about creeps and [[n-0000]].\n".padEnd(size, " ").slice(0, size),
    );
    utimesSync(file, mtime, mtime);
    const before = workspaceIndexCounters.fullRebuilds;
    const rebuilt = rebuildWorkspaceIndex(where()).items.find((i) => i.id === "note:n-0009");
    assert.equal(workspaceIndexCounters.fullRebuilds, before + 1);
    assert.notEqual(rebuilt?.revision, original?.revision);
    assert.equal(
      buildWorkspaceIndex(where()).items.find((i) => i.id === "note:n-0009")?.revision,
      rebuilt?.revision,
    );
  });
});
