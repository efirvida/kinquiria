import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANONICALIZATION_VERSION, FileLedger, revisionHash, sha256Hex } from '../../packages/ledger/dist/index.js';
import { EXTRACTION_LIMITS, PDF_LIMITS, readPdf } from '../../packages/harness/dist/index.js';
import { admittedState, hash, json, workspace, writeJson } from '../m0-extraction/prepare.mjs';

export const caseDir = dirname(fileURLToPath(import.meta.url));
// The repository-wide tmp/ ignore rule protects raw evidence without a new ignore rule.
export const work = join(caseDir, 'tmp');

async function prepare() {
  assert.ok(!existsSync(join(caseDir, 'protocol.json')), 'protocol already frozen: do not restage');
  assert.ok(!existsSync(work), 'work already exists: do not overwrite or retry preparation');
  const previousPath = join(caseDir, '../m0-extraction/protocol.json');
  const previous = json(previousPath);
  const pdf = await readPdf({ workspace, pdfPath: previous.pdf.path, pages: previous.pdf.selectedPages });
  assert.equal(workspace, previous.workspace);
  assert.equal(hash(readFileSync(join(workspace, previous.pdf.path))), previous.pdf.assetId);
  assert.equal(pdf.assetId, previous.pdf.assetId);
  assert.equal(pdf.pageCount, previous.pdf.pageCount);
  assert.equal(hash(Buffer.from(pdf.selected[0].text)), previous.pdf.selectedTextSha256);
  assert.equal(Buffer.byteLength(pdf.selected[0].text), previous.pdf.selectedTextBytes);
  assert.deepEqual(EXTRACTION_LIMITS, previous.budgets.extraction);
  assert.deepEqual(PDF_LIMITS, previous.budgets.pdf);
  const source = { schemaVersion: 1, kind: 'source', id: previous.source.id, title: previous.source.title, assetId: pdf.assetId };
  const sourceBytes = `${JSON.stringify(source, null, 2)}\n`;
  assert.equal(sha256Hex(sourceBytes), previous.source.revision);
  mkdirSync(work, { mode: 0o700 });
  const ledgerRoot = relative(workspace, join(work, 'research'));
  const ledger = new FileLedger(join(workspace, ledgerRoot));
  const ts = new Date().toISOString();
  const tx = 'm0-live-source';
  // Reuse the ledger's admission boundary, never copy private state or write records inline.
  const admission = await ledger.commitTransaction({
    transaction: { schemaVersion: 1, transactionId: tx, phase: 'commit', ts, author: { id: 'm0-live-prepare' }, canonicalization: CANONICALIZATION_VERSION, baseRevisions: [], eventId: tx,
      changes: [{ path: 'sources/S-M0-LIVE.json', operation: 'create', newByteHash: sha256Hex(sourceBytes), newCanonicalHash: revisionHash(source) }] },
    event: { schemaVersion: 1, id: tx, ts, type: 'derivation', activity: { kind: 'fetch', instrument: 'm0-live-local-source', capabilityVersion: '1' }, used: [], generated: [{ kind: 'source', id: source.id }], agent: { id: 'm0-live-prepare' }, outcome: 'success' },
    contents: { 'sources/S-M0-LIVE.json': sourceBytes },
  });
  assert.equal(admission.accepted, true, 'source admission rejected');
  const baseline = await admittedState(ledger.root);
  assert.deepEqual(baseline.entities, previous.baseline.entities);
  assert.equal(baseline.eventCount, 1);
  assert.equal(baseline.committedTransactions, 1);
  const toolArguments = { ...previous.toolArguments, ledgerRoot, requestId: 'm0-live-2' };
  const prompt = previous.prompt.replace(JSON.stringify(previous.toolArguments), JSON.stringify(toolArguments));
  assert.notEqual(prompt, previous.prompt);
  const cliArgs = [...previous.cliArgs];
  cliArgs[cliArgs.indexOf('--session-dir') + 1] = relative(workspace, join(work, 'sessions'));
  assert.equal(cliArgs.at(-1), previous.prompt);
  cliArgs[cliArgs.length - 1] = prompt;
  const protocol = { ...previous, caseId: 'm0-live-2', frozenAt: ts, status: 'prepared-not-executed',
    predecessor: { caseId: previous.caseId, protocolSha256: hash(readFileSync(previousPath)), disposition: 'consumed; preserved verbatim, not retried' },
    toolArguments, prompt, cliArgs, baseline };
  writeJson(join(caseDir, 'protocol.json'), protocol);
  writeJson(join(work, 'frozen.json'), { protocolSha256: hash(readFileSync(join(caseDir, 'protocol.json'))), baseline });
  console.log('Prepared m0-live-2; same PDF/page/source/model/budgets; isolated baseline frozen; no model invoked.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepare().catch(() => { console.error('Preparation failed; do not restage. Inspect local state without exposing private data.'); process.exitCode = 1; });
}
