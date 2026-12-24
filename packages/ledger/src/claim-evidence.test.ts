/** Evidence and comments a person puts on a claim (ADR-0056, amendment 2026-12-24). The check is given, not run. */
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { type CheckOutcome, type CheckRecord, PDF_FRAGMENT_SPEC } from "@kinquiria/core";
import {
  acceptDraft,
  addEvidence,
  type CheckableLink,
  linksOf,
  type NewEvidence,
  recordPassageCheck,
  writeDraft,
} from "./claim-writes.js";
import { ClaimBook } from "./claims.js";
import { addComment, commentsOf } from "./comments.js";
import { FileLedger, sha256Hex } from "./engine.js";
import { revisionHash } from "./transactions.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "claim-evidence-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const by = { actor: "ana", now: new Date("2026-12-24T10:00:00Z") };

/** A reference as the library admits it: its file names no kind, the event of its import does. */
async function reference(title: string, base?: string): Promise<string> {
  const bytes = JSON.stringify({ recordVersion: "library-record.v1", id: "S-0001", title });
  const path = "library/sources/S-0001.json";
  const id = `tx-${title}`;
  const result = await new FileLedger(root).commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: id,
      phase: "commit",
      ts: by.now.toISOString(),
      author: { id: "ana" },
      baseRevisions: [],
      canonicalization: "canonical-json.v1",
      eventId: id,
      changes: [
        {
          path,
          operation: base === undefined ? "create" : "replace",
          ...(base === undefined ? {} : { baseByteHash: base }),
          newByteHash: sha256Hex(bytes),
          newCanonicalHash: revisionHash(JSON.parse(bytes)),
        },
      ],
    },
    event: {
      schemaVersion: 1,
      id,
      ts: by.now.toISOString(),
      type: "derivation",
      activity: { kind: "extraction", instrument: "fixture", capabilityVersion: "1" },
      used: [],
      generated: [{ kind: "source", id: "S-0001" }],
      agent: { id: "ana" },
      outcome: "success",
    },
    contents: { [path]: bytes },
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
  return sha256Hex(bytes);
}
const passage = (page: number): NewEvidence => ({
  relation: "supports",
  target: { kind: "source", id: "S-0001" },
  locator: {
    assetId: `sha256:${"a".repeat(64)}`,
    selectors: [
      { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: `page=${page}` },
      { type: "TextQuoteSelector", exact: `words of page ${page}` },
    ],
  },
});
let serial = 0;
const checked = (outcome: CheckOutcome, { subject, inputs }: CheckableLink): CheckRecord => ({
  id: `K-${++serial}`,
  dimension: "locator-validity",
  subject,
  inputs,
  procedure: { id: "locator", version: "1" },
  performedBy: { id: "harness.pdf", exposure: "mechanical" },
  outcome,
  reason: "it says so",
  limitations: [],
});
const looked = (outcome: CheckOutcome) => async (link: CheckableLink) => checked(outcome, link);

it("accepts a draft with every passage found, in one transaction, and lets no other in", async () => {
  await reference("Joints");
  writeDraft(root, "C-001", { text: "One" }, "ana");
  await addEvidence(root, "C-001", [passage(1), passage(2)], looked("pass"), by);
  await addEvidence(root, "C-001", [passage(3)], looked("fail"), by);
  await assert.rejects(acceptDraft(root, "C-001", by), /every passage/);
  const [, , third] = await linksOf(root, "C-001");
  await recordPassageCheck(root, "C-001", checked("pass", third as CheckableLink), by);
  const before = new FileLedger(root).watermark();
  await acceptDraft(root, "C-001", by);
  const ledger = new FileLedger(root);
  await ledger.reindex();
  assert.notDeepEqual(ledger.watermark(), before);
  const made = ledger
    .indexedEvents()
    .at(-1)
    ?.generated.map(({ kind }) => kind);
  assert.deepEqual(made?.sort(), [
    "check",
    "check",
    "check",
    "claim",
    "evidence-link",
    "evidence-link",
    "evidence-link",
  ]);
  const claim = await (await ClaimBook.open(root))?.claim("C-001");
  assert.equal(claim?.states["locator-validity"], "pass");
  assert.equal(claim?.supporting, 3);
});

it("refuses to accept on a reference that changed, until its passages are looked for in it again", async () => {
  const first = await reference("Joints");
  writeDraft(root, "C-001", { text: "One" }, "ana");
  await addEvidence(root, "C-001", [passage(1)], looked("pass"), by);
  await reference("Joints, corrected", first);
  await assert.rejects(acceptDraft(root, "C-001", by), /look for the passages again/);
  for (const link of await linksOf(root, "C-001"))
    await recordPassageCheck(root, "C-001", checked("pass", link), by);
  await acceptDraft(root, "C-001", by);
});

it("adds all the evidence or none, and none to an accepted claim whose passage was not found", async () => {
  await reference("Joints");
  writeDraft(root, "C-001", { text: "One" }, "ana");
  const twice = addEvidence(root, "C-001", [passage(1), passage(1)], looked("pass"), by);
  await assert.rejects(twice, /already evidence/);
  assert.deepEqual(await linksOf(root, "C-001"), []);
  await addEvidence(root, "C-001", [passage(1)], looked("pass"), by);
  await acceptDraft(root, "C-001", by);
  const events = new FileLedger(root).eventLines().length;
  await assert.rejects(
    addEvidence(root, "C-001", [passage(2)], looked("inconclusive"), by),
    /only passages that were found/,
  );
  assert.equal(new FileLedger(root).eventLines().length, events);
});

it("reads the comments around a line that was cut short", () => {
  addComment(root, "C-001", "One", by);
  const file = join(root, "comments", "C-001.jsonl");
  appendFileSync(file, '{"id":"M-torn","by":"an');
  addComment(root, "C-001", "Two", by);
  assert.deepEqual(
    commentsOf(root, "C-001").map(({ text }) => text),
    ["One", "Two"],
  );
  assert.equal(readFileSync(file, "utf8").split("\n").length, 4);
});
