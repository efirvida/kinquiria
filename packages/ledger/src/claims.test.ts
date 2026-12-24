import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ClaimBook, countClaims } from "./claims.js";
import { FileLedger, sha256Hex } from "./engine.js";
import { revisionHash } from "./transactions.js";

let root: string;
let ledger: FileLedger;
let serial: number;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "claim-book-"));
  ledger = new FileLedger(root);
  serial = 0;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Admits one entity file, as a revision of `base` when the file already exists. */
async function store(
  kind: string,
  dir: string,
  id: string,
  extra: Record<string, unknown>,
  options: { base?: string; ts?: string; author?: string } = {},
): Promise<string> {
  const bytes = JSON.stringify({ schemaVersion: 1, kind, id, ...extra });
  const hash = sha256Hex(bytes);
  const path = `${dir}/${id}.json`;
  const tx = `tx-${serial++}`;
  const ts = options.ts ?? "2026-12-01T10:00:00Z";
  const author = options.author ?? "agent";
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: tx,
      phase: "commit",
      ts,
      author: { id: author },
      baseRevisions: [],
      canonicalization: "canonical-json.v1",
      eventId: tx,
      changes: [
        {
          path,
          operation: options.base ? "replace" : "create",
          ...(options.base ? { baseByteHash: options.base } : {}),
          newByteHash: hash,
          newCanonicalHash: revisionHash(JSON.parse(bytes)),
        },
      ],
    },
    event: {
      schemaVersion: 1,
      id: tx,
      ts,
      type: "derivation",
      activity: { kind: "synthesis", instrument: "fixture@1", capabilityVersion: "1" },
      used: [],
      generated: [{ kind, id }],
      agent: { id: author },
      outcome: "success",
    },
    contents: { [path]: bytes },
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
  return hash;
}

const link = (id: string, claimId: string, relation: string, page = "6") => ({
  claimId,
  relation,
  target: { kind: "source", id: "S-1" },
  locator: {
    assetId: `sha256:${"a".repeat(64)}`,
    selectors: [
      {
        type: "FragmentSelector",
        conformsTo: "http://tools.ietf.org/rfc/rfc3778",
        value: `page=${page}`,
      },
      { type: "TextQuoteSelector", exact: `quote of ${id}` },
    ],
  },
});

async function check(
  id: string,
  subject: { kind: string; id: string; revision: string },
  dimension: string,
  outcome: string,
  ts: string,
  by = "reviewer",
): Promise<void> {
  await store(
    "check",
    "checks",
    id,
    {
      dimension,
      subject,
      inputs: [],
      procedure: { id: "proc", version: "1" },
      performedBy: { id: by, exposure: "mechanical" },
      outcome,
      reason: `${id} reason`,
      limitations: [],
    },
    { ts, author: by },
  );
}

describe("ClaimBook", () => {
  it("has no claims where there is no ledger", async () => {
    assert.equal(await ClaimBook.open(join(root, "nowhere")), undefined);
  });

  it("states each dimension on its own, and a claim nobody checked is not run on all four", async () => {
    await store("claim", "claims", "C-1", {
      text: "A claim",
      scope: "single-lap",
      questionIds: [],
    });
    const claimHash = await store("claim", "claims", "C-2", { text: "Another", questionIds: [] });
    await check(
      "K-1",
      { kind: "claim", id: "C-2", revision: claimHash },
      "semantic-support",
      "fail",
      "2026-12-01T11:00:00Z",
    );
    const rows = (await (await ClaimBook.open(root))?.claims())?.rows;
    const [first, second] = rows ?? [];
    assert.deepEqual(first?.states, {
      "locator-validity": "not_run",
      "semantic-support": "not_run",
      "execution-reproduction": "not_run",
      "methodological-assessment": "not_run",
    });
    assert.equal(first?.scope, "single-lap");
    assert.equal(first?.last, undefined);
    assert.equal(second?.states["semantic-support"], "fail");
    assert.deepEqual(second?.last, {
      dimension: "semantic-support",
      by: "reviewer",
      at: "2026-12-01T11:00:00Z",
    });
  });

  it("counts evidence by relation, and reads a locator check from the link", async () => {
    await store("claim", "claims", "C-1", { text: "A claim", questionIds: [] });
    const supports = await store(
      "evidence-link",
      "evidence-links",
      "E-1",
      link("E-1", "C-1", "supports"),
    );
    await store("evidence-link", "evidence-links", "E-2", link("E-2", "C-1", "refutes", "7"));
    await store("evidence-link", "evidence-links", "E-3", link("E-3", "C-1", "mentions"));
    await check(
      "K-1",
      { kind: "evidence-link", id: "E-1", revision: supports },
      "locator-validity",
      "pass",
      "2026-12-01T11:00:00Z",
    );
    const book = await ClaimBook.open(root);
    const [row] = (await book?.claims())?.rows ?? [];
    assert.equal(row?.supporting, 1);
    assert.equal(row?.refuting, 1);
    assert.equal(row?.states["locator-validity"], "pass");
    const detail = await book?.claim("C-1");
    assert.deepEqual(
      detail?.evidence.map((e) => [e.id, e.relation, e.page, e.quote, e.validity.outcome]),
      [
        ["E-1", "supports", "6", "quote of E-1", "pass"],
        ["E-2", "refutes", "7", "quote of E-2", "not_run"],
        ["E-3", "mentions", "6", "quote of E-3", "not_run"],
      ],
    );
  });

  it("numbers revisions, and a check of an earlier revision is history, not the claim's state", async () => {
    const v1 = await store("claim", "claims", "C-1", { text: "v1", questionIds: [] });
    await check(
      "K-1",
      { kind: "claim", id: "C-1", revision: v1 },
      "semantic-support",
      "fail",
      "2026-12-01T11:00:00Z",
      "tomas",
    );
    await store(
      "claim",
      "claims",
      "C-1",
      { text: "v2", questionIds: [] },
      { base: v1, ts: "2026-12-02T10:00:00Z" },
    );
    const book = await ClaimBook.open(root);
    const [row] = (await book?.claims())?.rows ?? [];
    assert.equal(row?.revision, 2);
    assert.equal(row?.text, "v2");
    assert.equal(row?.states["semantic-support"], "not_run");
    const detail = await book?.claim("C-1");
    assert.deepEqual(
      detail?.checks.map((c) => [c.id, c.current]),
      [["K-1", false]],
    );
    assert.deepEqual(row?.findings, { open: 0, total: 1 });
    assert.deepEqual(
      detail?.findingList.map((f) => [f.by, f.status, f.raisedOn]),
      [["tomas", "addressed", 1]],
    );
  });

  it("lists a draft with who staged it, from the check it carries, and never as promoted", async () => {
    mkdirSync(join(root, "claims", "draft"), { recursive: true });
    writeFileSync(
      join(root, "claims", "draft", "C-9.json"),
      JSON.stringify({
        draftVersion: 1,
        claim: { id: "C-9", text: "Drafted", questionIds: [] },
        evidence: {
          id: "E-9",
          claimId: "C-9",
          relation: "supports",
          target: { kind: "source", id: "S-1" },
          locator: { assetId: "x", selectors: [] },
        },
        locatorCheck: {
          id: "K-9",
          dimension: "locator-validity",
          subject: { kind: "evidence-link", id: "E-9", revision: "sha256:x" },
          inputs: [],
          procedure: { id: "locator-check", version: "0.4" },
          performedBy: { id: "locator-check 0.4", exposure: "mechanical" },
          outcome: "pass",
          reason: "the quote is on the page",
          limitations: [],
        },
      }),
    );
    const book = await ClaimBook.open(root);
    const [row] = (await book?.claims())?.rows ?? [];
    assert.equal(row?.status, "draft");
    assert.equal(row?.drafter, "locator-check 0.4");
    assert.equal(row?.states["locator-validity"], "pass");
    assert.equal(row?.supporting, 1);
    assert.equal((await book?.claim("C-9"))?.status, "draft");
    assert.equal(await book?.claim("C-404"), undefined);
  });

  it("counts claims per dimension and state without a total score", async () => {
    await store("claim", "claims", "C-1", { text: "One", questionIds: [] });
    const two = await store("claim", "claims", "C-2", { text: "Two", questionIds: [] });
    await check(
      "K-1",
      { kind: "claim", id: "C-2", revision: two },
      "execution-reproduction",
      "inconclusive",
      "2026-12-01T11:00:00Z",
    );
    const book = await ClaimBook.open(root);
    const counts = countClaims((await book?.claims())?.rows ?? [], book?.kinds() ?? {});
    assert.equal(counts.claims, 2);
    assert.deepEqual(counts.byDimension["execution-reproduction"], {
      pass: 0,
      fail: 0,
      inconclusive: 1,
      not_run: 1,
    });
    assert.equal(counts.refutedOrInconclusive, 1);
    assert.deepEqual(counts.byKind, { claim: 2, check: 1 });
  });
});

describe("one read per ledger until it changes on disk", () => {
  it("is the same book while nothing moves, and another after a write or an edit behind the ledger", async () => {
    await store("claim", "claims", "C-1", { text: "Wakes recover.", ts: "2026-12-01T10:00:00Z" });
    const first = await ClaimBook.open(root);
    assert.equal(await ClaimBook.open(root), first);
    await store("claim", "claims", "C-2", { text: "Wakes meander.", ts: "2026-12-01T10:00:00Z" });
    const second = await ClaimBook.open(root);
    assert.notEqual(second, first);
    assert.equal((await second?.damaged())?.length, 0);
    writeFileSync(join(root, "claims", "C-2.json"), "{}");
    // The file system says it moved a moment later.
    const until = Date.now() + 5000;
    while ((await ClaimBook.open(root)) === second && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(
      (await (await ClaimBook.open(root))?.damaged())?.map(({ id }) => id),
      ["C-2"],
    );
  });
});
