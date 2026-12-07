import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { PDF_FRAGMENT_SPEC, validateCheck, validateLocator } from "@kinquiria/core";
import {
  CANONICALIZATION_VERSION,
  DraftClaims,
  FileLedger,
  revisionHash,
  sha256Hex,
} from "@kinquiria/ledger";
import * as api from "./index.js";

let root: string;
let ledger: FileLedger;
let revision: string;
let modelCalls: number;
const payload = (candidates: unknown[]) => JSON.stringify({ candidates });
const candidate = {
  text: "The selected result is 42 units.",
  page: 1,
  quote: "Selected result is 42 units.",
  relation: "supports",
};
const good = payload([candidate]);
// Generated native PDF; Poppler reconstructs the omitted xref locally.
const pdfBytes = Buffer.from(
  "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >> endobj\n4 0 obj << /Length 75 >> stream\nBT /F1 12 Tf 72 720 Td (Selected result is 42 units.) Tj ET\nendstream endobj\n5 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >> endobj\n6 0 obj << /Length 80 >> stream\nBT /F1 12 Tf 72 720 Td (Private unselected result is 17 units.) Tj ET\nendstream endobj\n7 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\ntrailer << /Root 1 0 R /Size 8 >>\n%%EOF\n",
);
async function admit(title: string, replace = false) {
  const bytes = JSON.stringify({ kind: "source", id: "S-1", title });
  const id = `source-${title}`;
  const result = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: id,
      phase: "commit",
      ts: "2026-10-18T12:00:00Z",
      author: { id: "fixture" },
      canonicalization: CANONICALIZATION_VERSION,
      baseRevisions: [],
      eventId: id,
      changes: [
        {
          path: "sources/S-1.json",
          operation: replace ? "replace" : "create",
          ...(replace ? { baseByteHash: revision } : {}),
          newByteHash: sha256Hex(bytes),
          newCanonicalHash: revisionHash(JSON.parse(bytes)),
        },
      ],
    },
    event: {
      schemaVersion: 1,
      id,
      ts: "2026-10-18T12:00:00Z",
      type: "derivation",
      activity: { kind: "fetch", instrument: "fixture", capabilityVersion: "1" },
      used: [],
      generated: [{ kind: "source", id: "S-1" }],
      agent: { id: "fixture" },
      outcome: "success",
    },
    contents: { "sources/S-1.json": bytes },
  });
  assert.equal(result.accepted, true, result.problems.join("; "));
  revision = sha256Hex(bytes);
}
beforeEach(async () => {
  mkdirSync("tmp", { recursive: true });
  root = mkdtempSync("tmp/extraction-");
  writeFileSync(join(root, "paper.pdf"), pdfBytes);
  ledger = new FileLedger(join(root, "research"));
  modelCalls = 0;
  await admit("v1");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
function options(
  model: api.ExtractionModel = async () => {
    modelCalls++;
    return good;
  },
): api.ExtractionRequest {
  return {
    workspace: root,
    ledgerRoot: "research",
    pdfPath: "paper.pdf",
    pages: [1],
    source: { kind: "source", id: "S-1", revision },
    runId: "case",
    model,
  };
}
function snapshot() {
  return {
    events: ledger.eventLines(),
    count: ledger.watermark().committedTransactions,
    journal: readdirSync(join(root, "research/ledger/journal")).sort(),
  };
}
function draftNames() {
  const path = join(root, "research/claims/draft");
  return existsSync(path) ? readdirSync(path) : [];
}
it("mocked extraction sends only selected pages and durably stages checks with exact current pins, never admission", async () => {
  const before = snapshot();
  const result = await api.extractPdfClaims(
    options(async (input, signal) => {
      modelCalls++;
      assert.equal(signal.aborted, false);
      assert.deepEqual(
        input.pages.map((p) => p.page),
        [1],
      );
      assert.match(input.pages[0]?.text ?? "", /42 units/);
      assert.doesNotMatch(JSON.stringify(input), /Private unselected|paper.pdf|research/);
      assert.ok(input.maxOutputBytes > 0);
      return good;
    }),
  );
  assert.equal(modelCalls, 1);
  assert.equal(result.length, 1);
  const draft = result[0];
  assert.ok(draft);
  const reopened = new DraftClaims(new FileLedger(join(root, "research"))).inspect(draft.claim.id);
  assert.deepEqual(reopened, draft);
  assert.equal(draft.locatorCheck?.outcome, "pass");
  assert.deepEqual(draft.locatorCheck?.subject, draft.subject);
  assert.deepEqual(draft.target, { kind: "source", id: "S-1", revision });
  const hash = `sha256:${createHash("sha256").update(pdfBytes).digest("hex")}`;
  assert.equal(draft.evidence.locator.assetId, hash);
  assert.deepEqual(draft.locatorCheck?.inputs, [
    draft.target,
    { kind: "asset", id: hash, revision: hash },
  ]);
  assert.deepEqual(validateLocator(draft.evidence.locator), []);
  assert.deepEqual(validateCheck(draft.locatorCheck), []);
  assert.deepEqual(snapshot(), before);
  assert.equal(existsSync(join(root, "research/claims/case-1.json")), false);
  assert.equal(existsSync(join(root, "research/checks")), false);
});
it("retains every structurally valid pass, wrong-page fail, wrong-number and wrong-paper inconclusive draft", async () => {
  const before = snapshot();
  const result = await api.extractPdfClaims(
    options(async () =>
      payload([
        candidate,
        { ...candidate, quote: "Private unselected result is 17 units." },
        { ...candidate, quote: "Selected result is 999 units." },
        { ...candidate, quote: "Different paper entirely." },
      ]),
    ),
  );
  assert.deepEqual(
    result.map((d) => d.locatorCheck?.outcome),
    ["pass", "fail", "inconclusive", "inconclusive"],
  );
  assert.equal(draftNames().length, 4);
  for (const draft of result)
    assert.deepEqual(new DraftClaims(ledger).inspect(draft.claim.id), draft);
  assert.deepEqual(snapshot(), before);
});
for (const [name, output] of [
  ["invalid JSON", "{broken"],
  ["markdown fences", `\u0060\u0060\u0060json\n${good}\n\u0060\u0060\u0060`],
  ["unknown command", payload([{ ...candidate, command: "touch stolen" }])],
  ["partial valid payload", payload([candidate, { ...candidate, page: "1" }])],
  ["nonselected page", payload([{ ...candidate, page: 2 }])],
  ["empty quote", payload([{ ...candidate, quote: "" }])],
  ["bad relation", payload([{ ...candidate, relation: "proves" }])],
  ["candidate count", payload(Array(21).fill(candidate))],
  ["claim length", payload([{ ...candidate, text: "a".repeat(4001) }])],
  ["quote length", payload([{ ...candidate, quote: "a".repeat(4001) }])],
  ["output bytes", " ".repeat(65537)],
] as const) {
  it(`rejects ${name} with no partial drafts or admission (mocked model)`, async () => {
    const before = snapshot();
    await assert.rejects(api.extractPdfClaims(options(async () => output)));
    assert.deepEqual(draftNames(), []);
    assert.deepEqual(snapshot(), before);
  });
}
for (const rule of [
  "missing source",
  "stale source",
  "PDF hash",
  "source drift",
  "escape",
  "symlink",
  "ledger symlink",
] as const) {
  it(`rejects ${rule} before model call and draft/admission writes`, async () => {
    const request = options();
    if (rule === "source drift") writeFileSync(join(root, "research/sources/S-1.json"), "{}");
    if (rule === "symlink") symlinkSync("..", join(root, "escape"));
    if (rule === "ledger symlink") symlinkSync("../..", join(root, "research/claims"));
    const changed = {
      ...request,
      ...(rule === "missing source" ? { source: { ...request.source, id: "missing" } } : {}),
      ...(rule === "stale source" ? { source: { ...request.source, revision: "old" } } : {}),
      ...(rule === "PDF hash" ? { expectedAssetId: "sha256:wrong" } : {}),
      ...(rule === "escape" ? { ledgerRoot: "../outside" } : {}),
      ...(rule === "symlink" ? { pdfPath: "escape/paper.pdf" } : {}),
    };
    const before = snapshot();
    await assert.rejects(api.extractPdfClaims(changed));
    assert.equal(modelCalls, 0);
    assert.deepEqual(snapshot(), before);
    if (rule !== "ledger symlink") assert.deepEqual(draftNames(), []);
  });
}
it("rejects journal path escapes before model/subprocess and disk mutations", async () => {
  const path = join(root, "research/ledger/journal/source-v1.prepare.json");
  const prepare = JSON.parse(readFileSync(path, "utf8"));
  prepare.transaction.changes[0].path = "../../escape.json";
  writeFileSync(path, JSON.stringify(prepare));
  const before = snapshot();
  await assert.rejects(api.extractPdfClaims(options()), /ledger path|workspace/);
  assert.equal(modelCalls, 0);
  assert.deepEqual(draftNames(), []);
  assert.deepEqual(snapshot(), before);
});
it("rejects source revision changes during the mocked model call without drafts", async () => {
  await assert.rejects(
    api.extractPdfClaims(
      options(async () => {
        await admit("v2", true);
        return good;
      }),
    ),
    /source revision/,
  );
  assert.deepEqual(draftNames(), []);
  assert.equal(ledger.eventLines().length, 2); // only the explicit fixture replacement
});
it("rejects PDF changes during the mocked model call without drafts", async () => {
  const before = snapshot();
  await assert.rejects(
    api.extractPdfClaims(
      options(async () => {
        writeFileSync(
          join(root, "paper.pdf"),
          Buffer.concat([pdfBytes, Buffer.from("\n%changed")]),
        );
        return good;
      }),
    ),
    /PDF changed/,
  );
  assert.deepEqual(draftNames(), []);
  assert.deepEqual(snapshot(), before);
});
it("cancels before invocation and while awaiting an uncooperative mocked model", async () => {
  const before = snapshot();
  await assert.rejects(
    api.extractPdfClaims({ ...options(), signal: AbortSignal.abort() }),
    /abort/i,
  );
  assert.equal(modelCalls, 0);
  const controller = new AbortController();
  await assert.rejects(
    api.extractPdfClaims({
      ...options(async () => {
        controller.abort();
        return new Promise<string>(() => {});
      }),
      signal: controller.signal,
    }),
    /abort/i,
  );
  assert.deepEqual(draftNames(), []);
  assert.deepEqual(snapshot(), before);
});
it("bounds an uncooperative mocked model with a service deadline", async () => {
  const before = snapshot();
  let invoked = false;
  await assert.rejects(
    api.extractPdfClaims({
      ...options(async () => {
        invoked = true;
        return new Promise<string>(() => {});
      }),
      timeoutMs: 1000,
    }),
    /abort|timeout/i,
  );
  assert.equal(invoked, true);
  assert.deepEqual(draftNames(), []);
  assert.deepEqual(snapshot(), before);
});
it("a deadline that expires during the PDF read reports the deadline, not a nested AbortError (#83)", async () => {
  const before = snapshot();
  for (let i = 0; i < 5; i++)
    await assert.rejects(
      api.extractPdfClaims({ ...options(async () => new Promise<string>(() => {})), timeoutMs: 1 }),
      /extraction timeout/,
    );
  assert.deepEqual(draftNames(), []);
  assert.deepEqual(snapshot(), before);
});
it("requires explicit restaging and replaces the prior check on restage", async () => {
  const before = snapshot();
  const [first] = await api.extractPdfClaims(options());
  assert.ok(first);
  const bytes = readFileSync(join(root, "research", first.path), "utf8");
  await assert.rejects(api.extractPdfClaims(options()), /restage/);
  assert.equal(readFileSync(join(root, "research", first.path), "utf8"), bytes);
  const [next] = await api.extractPdfClaims({
    ...options(async () => payload([{ ...candidate, quote: "not found" }])),
    restage: true,
  });
  assert.equal(next?.locatorCheck?.outcome, "inconclusive");
  assert.notEqual(next?.subject.revision, first?.subject.revision);
  assert.deepEqual(snapshot(), before);
});
it("does not fake page-only passes for existing region or position selectors", async () => {
  const pdf = await api.readPdfWithPdfjs({ workspace: root, pdfPath: "paper.pdf", pages: [1] });
  const fragment = {
    type: "FragmentSelector" as const,
    conformsTo: PDF_FRAGMENT_SPEC,
    value: "page=1",
  };
  const quote = { type: "TextQuoteSelector" as const, exact: candidate.quote };
  for (const selectors of [
    [{ ...fragment, value: "page=1&viewrect=0,0,100,100" }, quote],
    [
      fragment,
      quote,
      {
        type: "TextPositionSelector" as const,
        start: 0,
        end: 5,
        representation: { assetId: "text", extractor: "other" },
      },
    ],
    [fragment, { ...quote, prefix: "ignored?" }],
  ]) {
    const check = api.checkPdfLocator({ assetId: pdf.assetId, selectors }, pdf);
    assert.equal(check.outcome, "inconclusive");
    assert.match(check.reason, /unsupported/);
  }
  assert.equal(
    api.checkPdfLocator({ assetId: "wrong", selectors: [fragment, quote] }, pdf).outcome,
    "fail",
  );
  assert.equal(
    api.checkPdfLocator(
      { assetId: pdf.assetId, selectors: [{ ...fragment, value: "page=99" }, quote] },
      pdf,
    ).outcome,
    "fail",
  );
});
it("records which reader judged the locator, each under its own procedure id, and pdf.js is the default", async () => {
  const procedureOf = async (runId: string, reader?: api.PdfReaderId) => {
    const [draft] = await api.extractPdfClaims({
      ...options(),
      runId,
      ...(reader ? { reader } : {}),
    });
    assert.equal(draft?.locatorCheck?.outcome, "pass");
    return draft?.locatorCheck?.procedure;
  };
  const poppler = { id: "poppler-page-text-nfkc-whitespace", version: "1" };
  const pdfjs = { id: "pdfjs-page-text-nfkc-whitespace", version: "1" };
  assert.deepEqual(await procedureOf("default"), pdfjs);
  assert.deepEqual(await procedureOf("js", "pdfjs"), pdfjs);
  // Poppler is optional (ADR-0066 s.9): asked for by name, it judges under its own id or says it is missing.
  if (api.popplerInstalled()) assert.deepEqual(await procedureOf("explicit", "poppler"), poppler);
  else
    await assert.rejects(
      api.extractPdfClaims({ ...options(), runId: "explicit", reader: "poppler" }),
      /Poppler is not installed/,
    );
  await assert.rejects(
    api.extractPdfClaims({ ...options(), runId: "bad", reader: "other" as api.PdfReaderId }),
    /unknown PDF reader/,
  );
});
