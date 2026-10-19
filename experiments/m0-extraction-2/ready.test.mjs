import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { admittedState, hash, json, workspace } from '../m0-extraction/prepare.mjs';
import { caseDir, work } from './prepare.mjs';

test('m0-live-2 is frozen, isolated and unconsumed; predecessor boundaries are retained', async () => {
  const oldPath = join(caseDir, '../m0-extraction/protocol.json');
  const previous = json(oldPath);
  const path = join(caseDir, 'protocol.json');
  const current = json(path);
  const frozen = json(join(work, 'frozen.json'));
  assert.equal(current.caseId, 'm0-live-2');
  assert.equal(current.status, 'prepared-not-executed');
  assert.equal(current.predecessor.protocolSha256, hash(readFileSync(oldPath)));
  assert.equal(frozen.protocolSha256, hash(readFileSync(path)));
  for (const key of ['pdf', 'source', 'model', 'budgets', 'attemptPolicy', 'semanticEvaluation', 'cli', 'workspace']) {
    assert.deepEqual(current[key], previous[key], key);
  }
  assert.deepEqual(current.toolArguments, { ...previous.toolArguments, ledgerRoot: 'experiments/m0-extraction-2/tmp/research', requestId: 'm0-live-2' });
  assert.equal(current.prompt, previous.prompt.replace(JSON.stringify(previous.toolArguments), JSON.stringify(current.toolArguments)));
  const args = [...previous.cliArgs];
  args[args.indexOf('--session-dir') + 1] = 'experiments/m0-extraction-2/tmp/sessions';
  args[args.length - 1] = current.prompt;
  assert.deepEqual(current.cliArgs, args);
  assert.equal(relative(workspace, work), 'experiments/m0-extraction-2/tmp');
  assert.deepEqual(await admittedState(join(work, 'research')), frozen.baseline);
  assert.deepEqual(current.baseline, frozen.baseline);
  assert.equal(frozen.baseline.eventCount, 1);
  assert.equal(frozen.baseline.committedTransactions, 1);
  for (const name of ['attempt.json', 'stdout.jsonl', 'stderr.txt', 'summary.json', 'sessions', 'research/claims/draft']) {
    assert.equal(existsSync(join(work, name)), false, `${name} must not exist before parent launch`);
  }
});
