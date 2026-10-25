// Offline E6 continuation from E3's retained, valid verifier files. Never launches Pi.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { FileLedger, sha256Hex } from "../../../packages/ledger/dist/index.js";
import { validateVerifierReport, validateCheck } from "../../../packages/core/dist/index.js";
import { queryLedger } from "../../../packages/harness/dist/index.js";
import { commitFixture, panelChecks } from "../fixture.mjs";

const [workspace, ...paths] = process.argv.slice(2);
assert.match(workspace ?? "", /^\/tmp\/gs-e2e-research-[A-Za-z0-9]+$/);
assert.equal(paths.length, 2);
paths.forEach((path, i) => assert.match(path, new RegExp(`^/tmp/gs-delegation-[A-Za-z0-9]+/[a-f0-9-]+\\.R${i + 1}\\.json$`)));
const reports = paths.map(path => JSON.parse(readFileSync(path, "utf8")));
const subject = { kind: "claim", id: "C-1", revision: sha256Hex(readFileSync(workspace + "/research/claims/C-1.json", "utf8")) };
for (const report of reports) {
  assert.deepEqual(validateVerifierReport(report), []);
  assert.equal(report.separation.exposure, "blind");
  assert.equal(report.separation.contextSeparated, true);
  assert.ok(report.judgements.length > 0);
  for (const judgement of report.judgements) assert.deepEqual(judgement.subject, subject);
}
const ledger = new FileLedger(workspace + "/research");
assert.deepEqual(await ledger.checks({ kind: "claim", id: "C-1" }), [], "one recording attempt only; existing checks prohibit re-recording");
const checks = panelChecks(reports);
for (const check of checks) assert.deepEqual(validateCheck(check), []);
await commitFixture(ledger, checks.map(record => ({ path: `checks/${record.id}.json`, record })), "panel-checks");
const findings = await queryLedger("findings", { workspace, ledgerRoot: "research", id: "C-1" });
const directFindings = await ledger.findings({ kind: "claim", id: "C-1" });
assert.deepEqual(findings, { findings: directFindings, omitted: 0 });
const failing = checks.filter(c => c.outcome === "fail");
assert.equal(directFindings.length, failing.length);
assert.deepEqual(directFindings.map(f => f.findingCheckId).sort(), failing.map(c => c.id).sort());
assert.ok(directFindings.every(f => f.status === "open" && f.currentRevision === subject.revision && f.failingRevision === subject.revision));
console.log(JSON.stringify({ case: "E3-retained-verifiers", files: paths.map((path, i) => ({ path, report: reports[i] })), judge: "NOT_RUN: native model resolution failed before any judge request" }));
console.log(JSON.stringify({ case: "E6-recording", outcome: "PASS", tokens: 0, checks, findings, directFindings, provenance: "valid E3 reviewer files retained before judge launch failed; no fabricated or substituted reviews" }));
console.log(JSON.stringify({ watchdogTripped: existsSync("/tmp/WATCHDOG_TRIPPED"), additionalModelCalls: 0 }));
