import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { FileLedger, sha256Hex, revisionHash, CANONICALIZATION_VERSION } from "@kinquiria/ledger";
import register from "./evidence.js";

let root, ledger, args, tools;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "pi-evidence-"));
  const pages = ["Selected result is 42 units.", "PRIVATE UNSELECTED TEXT"];
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>"];
  for (const [i, text] of pages.entries()) {
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents ${4 + i * 2} 0 R >>`);
    const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET\n`;
    objects.push(`<< /Length ${stream.length} >> stream\n${stream}endstream`);
  }
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  writeFileSync(join(root, "paper.pdf"), `%PDF-1.4\n${objects.map((o, i) => `${i + 1} 0 obj ${o} endobj\n`).join("")}trailer << /Root 1 0 R /Size 8 >>\n%%EOF\n`);
  ledger = new FileLedger(join(root, "research"));
  const bytes = JSON.stringify({ kind: "source", id: "S-1", title: "fixture" });
  const admitted = await ledger.commitTransaction({
    transaction: { schemaVersion: 1, transactionId: "fixture", phase: "commit", ts: "2026-10-18T12:00:00Z", author: { id: "fixture" }, canonicalization: CANONICALIZATION_VERSION, baseRevisions: [], eventId: "fixture", changes: [{ path: "sources/S-1.json", operation: "create", newByteHash: sha256Hex(bytes), newCanonicalHash: revisionHash(JSON.parse(bytes)) }] },
    event: { schemaVersion: 1, id: "fixture", ts: "2026-10-18T12:00:00Z", type: "derivation", activity: { kind: "fetch", instrument: "fixture", capabilityVersion: "1" }, used: [], generated: [{ kind: "source", id: "S-1" }], agent: { id: "fixture" }, outcome: "success" },
    contents: { "sources/S-1.json": bytes },
  });
  assert.equal(admitted.accepted, true);
  args = { workspace: root, ledgerRoot: "research", pdfPath: "paper.pdf", pages: [1], source: { kind: "source", id: "S-1", revision: sha256Hex(bytes) }, requestId: "mock-case" };
  tools = new Map();
  register({ registerTool: (tool) => tools.set(tool.name, tool) });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const output = JSON.stringify({ candidates: [{ text: "The result is 42 units.", page: 1, quote: "Selected result is 42 units.", relation: "supports" }] });
function host(callback = () => output) {
  return { model: { id: "MOCK-model", provider: "MOCK-provider", maxTokens: 8192 }, modelRegistry: { streamSimple(model, context, options) {
    // A thinking block before the text, as a model that thinks answers (the Claude bridge does).
    return { result: async () => ({ content: [{ type: "thinking", thinking: "reading" }, { type: "text", text: await callback(model, context, options) }], stopReason: "stop", usage: { input: 10, output: 20 } }) };
  } } };
}
const extract = (ctx, signal) => tools.get("evidence_extract_claims").execute("call", args, signal, undefined, ctx);
function snapshot() { return [ledger.eventLines(), ledger.watermark().committedTransactions, readdirSync(join(root, "research/ledger/journal"))]; }
function noDrafts() { assert.equal(existsSync(join(root, "research/claims/draft")), false); }

test("MOCK registration uses plain schemas, explicit inputs and host sequential execution", () => {
  assert.deepEqual([...tools.keys()], ["evidence_extract_claims", "evidence_verify_locator"]);
  for (const tool of tools.values()) {
    assert.equal(tool.executionMode, "sequential");
    assert.equal(tool.defaultActive, false, "exposed lazily through capability_describe (#28)");
    assert.equal(tool.parameters.type, "object");
    for (const key of ["workspace", "pdfPath", "pages", "source", "requestId"]) assert.ok(tool.parameters.required.includes(key));
  }
});
test("MOCK host callback sees selected fragments only; draft checks and provenance retained, no promotion", async () => {
  const before = snapshot();
  let calls = 0;
  const result = await extract(host((model, context, options) => {
    calls++;
    assert.equal(model.id, "MOCK-model");
    assert.match(JSON.stringify(context), /Selected result/);
    assert.doesNotMatch(JSON.stringify(context), /PRIVATE|paper.pdf|research|S-1/);
    assert.equal(context.messages.length, 1);
    assert.equal(context.tools, undefined);
    assert.equal(options.signal.aborted, false);
    assert.equal(options.maxTokens, 8192);
    // A one-shot conversation apart from the one whose turn runs this tool.
    assert.equal(options.cacheRetention, "none");
    assert.match(options.sessionId, /^kinquiria-nested-[0-9a-f-]{36}$/);
    return output;
  }));
  assert.equal(calls, 1);
  assert.equal(result.details.drafts[0].locatorCheck.outcome, "pass");
  assert.equal(result.details.provenance.model, "MOCK-model");
  assert.equal(result.details.provenance.provider, "MOCK-provider");
  assert.equal(result.details.provenance.maxOutputBytes, 65536);
  assert.deepEqual(result.details.provenance.pages, [1]);
  assert.deepEqual(result.usage, { input: 10, output: 20 });
  assert.deepEqual(snapshot(), before);
  const verified = await tools.get("evidence_verify_locator").execute("verify", { ...args, locator: result.details.drafts[0].evidence.locator }, undefined, undefined, {});
  assert.equal(verified.details.decision.outcome, "pass");
  assert.deepEqual(snapshot(), before);
});
for (const [name, ctx, expected] of [
  ["malformed JSON", host(() => "{bad"), /format it was asked for/],
  ["no model", {}, /configured Pi model/],
  ["provider error", host(() => { throw new Error("MOCK provider error"); }), /Pi extraction model failed/],
]) test(`MOCK ${name} leaves drafts and ledger unchanged`, async () => {
  const before = snapshot();
  await assert.rejects(extract(ctx), expected);
  noDrafts();
  assert.deepEqual(snapshot(), before);
});
test("MOCK tool and turn cancellation reach nested model and service, no writes", async () => {
  for (const turn of [false, true]) {
    const controller = new AbortController();
    const ctx = host((_model, _context, options) => {
      controller.abort(new Error("MOCK cancel"));
      assert.equal(options.signal.aborted, true);
      return new Promise(() => {});
    });
    if (turn) ctx.signal = controller.signal;
    const before = snapshot();
    await assert.rejects(extract(ctx, turn ? undefined : controller.signal), /MOCK cancel/);
    noDrafts();
    assert.deepEqual(snapshot(), before);
  }
});
test("a deadline that expires during the PDF read still reports a timeout, not a nested AbortError (#83)", async () => {
  // 1 ms expires inside the PDF read, where pdftotext is spawned with the same signal and
  // Node rejects with its own AbortError. The caller must always see the deadline's error.
  args.timeoutMs = 1;
  const before = snapshot();
  for (let i = 0; i < 5; i++) await assert.rejects(extract(host(() => new Promise(() => {}))), /timeout/);
  noDrafts();
  assert.deepEqual(snapshot(), before);
});
test("MOCK bounded deadline reaches model and rejects uncooperative host without writes", async () => {
  args.timeoutMs = 1000;
  let nested;
  const before = snapshot();
  await assert.rejects(extract(host((_m, _c, options) => { nested = options.signal; return new Promise(() => {}); })), /timeout/);
  assert.equal(nested.aborted, true);
  noDrafts();
  assert.deepEqual(snapshot(), before);
});
