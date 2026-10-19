import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DraftClaims, FileLedger } from '../../packages/ledger/dist/index.js';
import { admittedState, caseDir, hash, json, work, workspace, writeJson } from './prepare.mjs';

export function captureCommand(command, args, options) {
  return new Promise((resolve) => {
    const child = execFile(command, args, options, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
    // This is a one-shot CLI, not RPC: non-TTY startup waits for stdin EOF.
    child.stdin.end();
  });
}

export async function run({ caseDir: selectedCaseDir = caseDir, work: selectedWork = work } = {}) {
  const caseDir = selectedCaseDir;
  const work = selectedWork;
  const protocolPath = join(caseDir, 'protocol.json');
  const p = json(protocolPath);
  const frozen = json(join(work, 'frozen.json'));
  assert.equal(hash(readFileSync(protocolPath)), frozen.protocolSha256, 'protocol changed');
  assert.equal(p.workspace, workspace, 'workspace changed');
  assert.equal(hash(readFileSync(join(workspace, p.pdf.path))), p.pdf.assetId, 'PDF changed');
  const ledgerRoot = join(workspace, p.toolArguments.ledgerRoot);
  assert.deepEqual(await admittedState(ledgerRoot), frozen.baseline, 'admitted baseline changed');
  const draftDir = join(ledgerRoot, 'claims/draft');
  assert.ok(!existsSync(draftDir) || readdirSync(draftDir).length === 0, 'drafts already exist');
  // Exclusive marker consumes the sole invocation even on spawn failure or timeout.
  writeJson(join(work, 'attempt.json'), { startedAt: new Date().toISOString(), protocolSha256: frozen.protocolSha256 });
  mkdirSync(join(work, 'sessions'), { recursive: true, mode: 0o700 });
  const capture = await captureCommand(process.execPath, [p.cli, ...p.cliArgs], {
    cwd: workspace, env: process.env, encoding: 'utf8', shell: false,
    timeout: p.budgets.outerTimeoutMs, killSignal: 'SIGKILL', maxBuffer: p.budgets.maxCaptureBytesPerStream,
  });
  // Raw provider/session output is private ignored evidence, never terminal output.
  writeFileSync(join(work, 'stdout.jsonl'), capture.stdout, { flag: 'wx', mode: 0o600 });
  writeFileSync(join(work, 'stderr.txt'), capture.stderr, { flag: 'wx', mode: 0o600 });
  const exit = {
    exitCode: typeof capture.error?.code === 'number' ? capture.error.code : capture.error ? null : 0,
    signal: capture.error?.signal === 'SIGKILL' ? 'SIGKILL' : null,
    processError: Boolean(capture.error), killed: Boolean(capture.error?.killed),
    captureMayBeTruncated: capture.error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
  };
  writeJson(join(work, 'exit.json'), exit);
  const events = [];
  let invalidJsonLines = 0;
  for (const line of capture.stdout.split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch { invalidJsonLines++; }
  }
  writeJson(join(work, 'events.json'), events);
  const starts = events.filter((e) => e.type === 'tool_execution_start');
  const ends = events.filter((e) => e.type === 'tool_execution_end');
  const extracts = starts.filter((e) => e.toolName === 'evidence_extract_claims');
  const extractEnds = ends.filter((e) => e.toolName === 'evidence_extract_claims');
  const completed = extractEnds.filter((e) => e.isError === false && extracts.some((s) => s.toolCallId === e.toolCallId));
  const provenances = completed.map((e) => e.result?.details?.provenance);
  // Only predetermined identifiers are printable; unknown values stay in raw ignored evidence.
  const nested = provenances.map((v) => ({
    provider: v?.provider === p.model.provider ? p.model.provider : 'missing-or-unexpected',
    model: v?.model === p.model.id ? p.model.id : 'missing-or-unexpected',
    frozenContextMatches: v?.requestId === p.caseId && isDeepStrictEqual(v?.source, p.toolArguments.source) && isDeepStrictEqual(v?.pages, [1]) && v?.timeoutMs === 25000,
  }));
  const ledger = new FileLedger(ledgerRoot);
  const drafts = new DraftClaims(ledger);
  const stored = existsSync(draftDir) ? readdirSync(draftDir).filter((n) => n.endsWith('.json')).map((n) => drafts.inspect(n.slice(0, -5))) : [];
  const outcomes = { pass: 0, fail: 0, inconclusive: 0, not_run: 0 };
  for (const d of stored) {
    const outcome = d?.locatorCheck?.outcome;
    if (Object.hasOwn(outcomes, outcome)) outcomes[outcome]++;
    else outcomes.not_run++;
  }
  let unchanged = false;
  try { assert.deepEqual(await admittedState(ledgerRoot), frozen.baseline); unchanged = true; } catch { /* report, never repair */ }
  const argsMatch = extracts.every((s) => isDeepStrictEqual(s.args, p.toolArguments));
  const actuallyExecuted = extractEnds.some((e) => typeof e.durationMs === 'number' && extracts.some((s) => s.toolCallId === e.toolCallId));
  const returnedDrafts = completed[0]?.result?.details?.drafts;
  const storedMatchesResult = Array.isArray(returnedDrafts) && isDeepStrictEqual([...stored].sort((a, b) => a.claim.id.localeCompare(b.claim.id)), [...returnedDrafts].sort((a, b) => a.claim.id.localeCompare(b.claim.id)));
  const success = !exit.processError && invalidJsonLines === 0 && unchanged && actuallyExecuted && extracts.length === 1 && completed.length === 1 && argsMatch && nested.every((v) => v.provider === p.model.provider && v.model === p.model.id && v.frozenContextMatches) && storedMatchesResult && stored.every((d) => d?.locatorCheck);
  const summary = {
    caseId: p.caseId, status: success ? 'extraction-evidence-captured-semantic-assessment-pending' : 'missing-or-incomplete-live-proof',
    cliInvocations: 1, runnerRetries: 0, ...exit, invalidJsonLines,
    toolStarts: starts.length, toolResults: ends.length, extractionStarts: extracts.length, extractionResults: extractEnds.length,
    toolActuallyExecuted: actuallyExecuted, storedMatchesResult,
    successfulExtractionResults: completed.length, frozenArgumentsObserved: argsMatch && extracts.length > 0,
    observedAgentRetries: events.filter((e) => e.type === 'auto_retry_start').length,
    observedSummarizationRetries: events.filter((e) => e.type === 'summarization_retry_attempt_start').length,
    providerTransportRetries: 'not observable reliably from this JSON stream; not controlled',
    modelToolMultiplicityControlled: false, nestedProvenance: nested,
    storedCandidateCount: stored.length, storedCheckCount: stored.filter((d) => d?.locatorCheck).length, mechanicalOutcomes: outcomes,
    admittedStateUnchanged: unchanged, semanticSupport: 'not_run',
  };
  writeJson(join(work, 'summary.json'), summary);
  console.log(JSON.stringify(summary, null, 2));
  if (!success) process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch(() => {
    console.error('Live case stopped: precondition or capture/verification failure. Do not retry or restage; inspect ignored evidence locally.');
    process.exitCode = 1;
  });
}
