import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { decideProposal, listProposals, proposeChange } from "./proposals.js";

let workspace: string;
const asked: string[] = [];
const person = (answer: boolean) => ({
  hasUI: true,
  confirm: async (title: string, message: string) => {
    asked.push(`${title}\n${message}`);
    return answer;
  },
});
const noPerson = { hasUI: false, confirm: async () => true };
const note = () => readFileSync(join(workspace, "notes/load.md"), "utf8");
const base = () => ({ workspace, proposalsRoot: "research/proposals" });

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "proposals-"));
  mkdirSync(join(workspace, "notes"));
  writeFileSync(join(workspace, "notes/load.md"), "The load ratio was 0.4 in the first run.\n");
  asked.length = 0;
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

const propose = (extra: Record<string, unknown> = {}) =>
  proposeChange(
    {
      ...base(),
      target: "notes/load.md",
      change: {
        type: "replace",
        quote: "0.4",
        prefix: "ratio was ",
        suffix: " in",
        replacement: "0.45",
      },
      rationale: "Table 2 reports 0.45.",
      ...extra,
    } as never,
    { now: () => new Date("2026-10-25T12:00:00Z") },
  );

describe("proposals", () => {
  it("records a proposal with the target's revision and changes nothing", async () => {
    const before = note();
    const p = await propose();
    assert.equal(p.status, "pending");
    assert.equal(note(), before);
    assert.match(p.proposal.reads[0]?.revision ?? "", /^sha256:[0-9a-f]{64}$/);
    assert.equal(p.proposal.author.kind, "agent");
  });

  it("refuses a quote that is missing or ambiguous, so the change has one place to go", async () => {
    await assert.rejects(
      propose({
        change: { type: "replace", quote: "0.9", prefix: "", suffix: "", replacement: "1" },
      }),
      /not found/,
    );
    writeFileSync(join(workspace, "notes/load.md"), "x 1 y 1 z\n");
    await assert.rejects(
      propose({
        change: { type: "replace", quote: "1", prefix: "", suffix: "", replacement: "2" },
      }),
      /more than once/,
    );
  });

  it("a person accepts: the change is applied, attributed to the agent, and the decision is recorded", async () => {
    const p = await propose();
    const result = await decideProposal(
      { ...base(), proposalId: p.proposal.id, decision: "accept" },
      { ui: person(true) },
    );
    assert.equal(result.status, "accepted");
    assert.equal(note(), "The load ratio was 0.45 in the first run.\n");
    assert.equal(result.decision?.agentWritten, true);
    assert.equal(asked.length, 1);
    assert.match(asked[0] ?? "", /0\.4[\s\S]*0\.45/);
    const listed = await listProposals(base());
    assert.equal(listed.proposals[0]?.status, "accepted");
  });

  it("a proposal whose input changed becomes stale, says what changed, and is never applied", async () => {
    const p = await propose();
    writeFileSync(
      join(workspace, "notes/load.md"),
      "The load ratio was 0.4 in the first run. Edited by hand.\n",
    );
    const edited = note();
    const listed = await listProposals(base());
    assert.equal(listed.proposals[0]?.status, "pending");
    assert.equal(listed.proposals[0]?.inputsChanged, true);
    const result = await decideProposal(
      { ...base(), proposalId: p.proposal.id, decision: "accept" },
      { ui: person(true) },
    );
    assert.equal(result.status, "stale");
    assert.equal(result.decision?.changed?.[0]?.path, "notes/load.md");
    assert.equal(note(), edited);
    assert.equal(asked.length, 0, "no dialog for a change that cannot be applied");
  });

  it("a stale check covers every read item, not only the target", async () => {
    writeFileSync(join(workspace, "notes/source.md"), "Table 2: 0.45\n");
    const p = await propose({ alsoRead: ["notes/source.md"] });
    writeFileSync(join(workspace, "notes/source.md"), "Table 2: 0.50\n");
    const result = await decideProposal(
      { ...base(), proposalId: p.proposal.id, decision: "accept" },
      { ui: person(true) },
    );
    assert.equal(result.status, "stale");
    assert.deepEqual(
      result.decision?.changed?.map((c) => c.path),
      ["notes/source.md"],
    );
  });

  it("a person rejects: nothing changes and the decision is recorded", async () => {
    const before = note();
    const p = await propose();
    const result = await decideProposal(
      { ...base(), proposalId: p.proposal.id, decision: "reject" },
      { ui: person(true) },
    );
    assert.equal(result.status, "rejected");
    assert.equal(note(), before);
  });

  it("declining the dialog leaves the proposal pending", async () => {
    const p = await propose();
    const result = await decideProposal(
      { ...base(), proposalId: p.proposal.id, decision: "accept" },
      { ui: person(false) },
    );
    assert.equal(result.status, "pending");
    assert.equal((await listProposals(base())).proposals[0]?.status, "pending");
  });

  it("without a person nothing can be decided", async () => {
    const p = await propose();
    await assert.rejects(
      decideProposal(
        { ...base(), proposalId: p.proposal.id, decision: "accept" },
        { ui: noPerson },
      ),
      /needs a person/,
    );
  });

  it("a decided proposal cannot be decided again, and records are append-only", async () => {
    const p = await propose();
    await decideProposal(
      { ...base(), proposalId: p.proposal.id, decision: "reject" },
      { ui: person(true) },
    );
    await assert.rejects(
      decideProposal(
        { ...base(), proposalId: p.proposal.id, decision: "accept" },
        { ui: person(true) },
      ),
      /already decided/,
    );
    const files = readdirSync(join(workspace, "research/proposals"), { recursive: true })
      .map(String)
      .sort();
    assert.equal(files.filter((f) => f.endsWith(".json")).length, 2);
  });

  it("creates a new file only where none existed when proposed", async () => {
    const p = await propose({
      target: "notes/new.md",
      change: { type: "create", content: "# New\n" },
    });
    assert.equal(p.proposal.reads[0]?.revision, "absent");
    writeFileSync(join(workspace, "notes/new.md"), "someone else\n");
    const result = await decideProposal(
      { ...base(), proposalId: p.proposal.id, decision: "accept" },
      { ui: person(true) },
    );
    assert.equal(result.status, "stale");
    assert.equal(readFileSync(join(workspace, "notes/new.md"), "utf8"), "someone else\n");
  });

  it("refuses targets outside the workspace or inside the record's own internals", async () => {
    await assert.rejects(propose({ target: "../outside.md" }), /path/);
    await assert.rejects(
      propose({ target: "research/proposals/x.json", change: { type: "create", content: "{}" } }),
      /not a proposal target/,
    );
    await assert.rejects(
      propose({ target: "research/ledger/journal/x", change: { type: "create", content: "x" } }),
      /not a proposal target/,
    );
  });
});
