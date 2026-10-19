import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANONICALIZATION_VERSION, FileLedger, revisionHash, sha256Hex } from '../../packages/ledger/dist/index.js';
import { EXTRACTION_LIMITS, PDF_LIMITS, readPdf } from '../../packages/harness/dist/index.js';

export const caseDir = dirname(fileURLToPath(import.meta.url));
export const workspace = realpathSync(resolve(caseDir, '../..'));
export const work = join(caseDir, 'work');
export const hash = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
export const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
export function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
}

// Index timestamps are disposable projections; all durable admission bytes are compared.
export async function admittedState(ledgerRoot) {
  const ledger = new FileLedger(ledgerRoot);
  const indexed = await ledger.reindex();
  assert.deepEqual(indexed.problems, [], 'ledger integrity findings');
  const files = {};
  function walk(dir, rel = '') {
    for (const name of readdirSync(dir).sort()) {
      const key = rel ? `${rel}/${name}` : name;
      if (key === 'claims/draft' || key === 'ledger/index') continue;
      const path = join(dir, name);
      const stat = lstatSync(path);
      assert.ok(!stat.isSymbolicLink(), 'no ledger symlinks');
      if (stat.isDirectory()) walk(path, key);
      else files[key] = hash(readFileSync(path));
    }
  }
  walk(ledgerRoot);
  return {
    entities: [...ledger.indexedEntities()].sort((a, b) => a.path.localeCompare(b.path)),
    events: ledger.eventLines(),
    committedTransactions: ledger.watermark().committedTransactions,
    eventCount: ledger.watermark().eventCount,
    files,
  };
}

async function prepare() {
  assert.ok(!existsSync(join(caseDir, 'protocol.json')), 'protocol already frozen: do not restage');
  assert.ok(!existsSync(work), 'work already exists: do not overwrite or retry preparation');
  const pdfPath = '_tmp_/papers/wes-4-369-2019.pdf';
  const ledgerRoot = 'experiments/m0-extraction/work/research';
  const pdf = await readPdf({ workspace, pdfPath, pages: [1] });
  const bytes = readFileSync(join(workspace, pdfPath));
  assert.equal(pdf.assetId, hash(bytes));
  const info = execFileSync('/usr/bin/pdfinfo', ['-'], { input: bytes, encoding: 'utf8', timeout: 10000, maxBuffer: 65536 });
  const metadataTitle = /^Title:[^\S\r\n]*(.*)$/m.exec(info)?.[1]?.trim();
  // This paper's metadata is blank. Its title occupies these consecutive native-text lines.
  const lines = pdf.selected[0].text.split('\n').map((line) => line.trim());
  const titleStart = lines.indexOf('A vortex-based tip/smearing correction');
  assert.ok(titleStart >= 0 && lines[titleStart + 1] === 'for the actuator line', 'native title changed');
  const title = metadataTitle || lines.slice(titleStart, titleStart + 2).join(' ');
  mkdirSync(work, { mode: 0o700 });
  const ledger = new FileLedger(join(workspace, ledgerRoot));
  const source = { schemaVersion: 1, kind: 'source', id: 'S-M0-LIVE', title, assetId: pdf.assetId };
  const sourceBytes = `${JSON.stringify(source, null, 2)}\n`;
  const ts = new Date().toISOString();
  const tx = 'm0-live-source';
  const admission = await ledger.commitTransaction({
    transaction: { schemaVersion: 1, transactionId: tx, phase: 'commit', ts, author: { id: 'm0-live-prepare' }, canonicalization: CANONICALIZATION_VERSION, baseRevisions: [], eventId: tx,
      changes: [{ path: 'sources/S-M0-LIVE.json', operation: 'create', newByteHash: sha256Hex(sourceBytes), newCanonicalHash: revisionHash(source) }] },
    event: { schemaVersion: 1, id: tx, ts, type: 'derivation', activity: { kind: 'fetch', instrument: 'm0-live-local-source', capabilityVersion: '1' }, used: [], generated: [{ kind: 'source', id: source.id }], agent: { id: 'm0-live-prepare' }, outcome: 'success' },
    contents: { 'sources/S-M0-LIVE.json': sourceBytes },
  });
  assert.equal(admission.accepted, true, 'source admission rejected');
  const baseline = await admittedState(ledger.root);
  assert.equal(baseline.entities.length, 1);
  assert.equal(baseline.eventCount, 1);
  assert.equal(baseline.committedTransactions, 1);
  const toolArguments = { workspace, ledgerRoot, pdfPath, pages: [1], source: { kind: 'source', id: source.id, revision: sha256Hex(sourceBytes) }, expectedAssetId: pdf.assetId, requestId: 'm0-live-1', timeoutMs: 25000, restage: false };
  const prompt = `Call evidence_extract_claims once with exactly these JSON arguments: ${JSON.stringify(toolArguments)}. Do not retry, restage, promote, or call any other tool. After its result, stop. An assistant promise is not execution.`;
  const cli = '/home/efirvida/.npm-global/lib/node_modules/gentle-pi/node_modules/@earendil-works/pi-coding-agent/dist/cli.js';
  const args = ['--offline', '--no-approve', '--no-extensions', '--extension', './packages/harness', '--no-mcp', '--no-skills', '--no-prompt-templates', '--no-context-files', '--tools', 'evidence_extract_claims', '--mode', 'json', '--model', 'openai/gpt-6.1-sol', '--session-dir', 'experiments/m0-extraction/work/sessions', prompt];
  const protocol = {
    schemaVersion: 1, caseId: 'm0-live-1', frozenAt: ts, status: 'prepared-not-executed', specs: ['S3', 'S6'], workspace,
    source: { ...toolArguments.source, title, titleOrigin: metadataTitle ? 'pdfinfo' : 'native-page-1-text' },
    pdf: { path: pdfPath, assetId: pdf.assetId, bytes: bytes.length, pageCount: pdf.pageCount, selectedPages: [1], selectedTextSha256: hash(Buffer.from(pdf.selected[0].text)), selectedTextBytes: Buffer.byteLength(pdf.selected[0].text) },
    model: { provider: 'openai', id: 'gpt-6.1-sol', parentRuntime: { provider: 'openai', model: 'gpt-6.1-sol' }, provenance: 'parent-supplied runtime identity; no private configuration inspected' },
    budgets: { outerTimeoutMs: 150000, maxCaptureBytesPerStream: 16777216, nestedTimeoutMs: 25000, nestedMaxTokens: 'min(8192, configured model.maxTokens || 8192)', extraction: EXTRACTION_LIMITS, pdf: PDF_LIMITS },
    attemptPolicy: { cliInvocations: 1, runnerRetries: 0, restage: false, automaticPromotion: false, inheritedAgentAndProviderRetriesControlled: false, modelToolMultiplicityControlled: false, limitation: 'One attempt means one CLI invocation, not exactly one backend request. Inherited agent/provider transport retries and model tool multiplicity are not strictly controlled. Observe and report them; never silently change provider, model or extensions.' },
    toolArguments, prompt, cli, cliArgs: args, baseline,
    semanticEvaluation: { status: 'not_run', unit: 'every returned claim against selected page 1', labels: ['supported', 'refuted', 'inconclusive'], judges: 'two existing blind judges, later parent-owned execution', blindTo: ['mechanical check outcomes', 'author expectations'], record: ['exposure', 'disagreement'], limitation: 'Development judgment only; not human truth or independent scientific validation. No minimum accuracy threshold or expected claim count is asserted.' },
  };
  writeJson(join(caseDir, 'protocol.json'), protocol);
  writeJson(join(work, 'frozen.json'), { protocolSha256: hash(readFileSync(join(caseDir, 'protocol.json'))), baseline });
  console.log('Prepared m0-live-1; source admitted and baseline frozen; no model invoked.');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepare().catch(() => { console.error('Preparation failed; do not restage. Inspect local state without exposing private data.'); process.exitCode = 1; });
}
