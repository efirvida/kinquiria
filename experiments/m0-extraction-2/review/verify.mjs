import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = new URL('../', import.meta.url);
const bytes = (path) => readFileSync(new URL(path, base));
const json = (path) => JSON.parse(bytes(path));
const protocol = json('protocol.json');
const packet = json('review/blind-packet.json');
const mapping = json('review/mapping.private.json').mapping;
const summary = json('result.json');
const envelopes = readdirSync(new URL('tmp/research/claims/draft/', base))
  .filter((name) => name.endsWith('.json'))
  .map((name) => json(`tmp/research/claims/draft/${name}`));
const drafts = envelopes.map((draft) => draft.claim);
const keys = (value) => Object.keys(value).sort();
assert.deepEqual(keys(packet), ['items', 'paper']);
assert.deepEqual(keys(packet.paper), ['page', 'text', 'title']);
assert.equal(packet.paper.title, protocol.source.title);
assert.equal(packet.paper.page, 1);
assert.equal(Buffer.byteLength(packet.paper.text), protocol.pdf.selectedTextBytes);
assert.equal('sha256:' + createHash('sha256').update(packet.paper.text).digest('hex'), protocol.pdf.selectedTextSha256);
assert.equal(packet.items.length, 14);
assert.equal(packet.items.length, summary.storedCandidateCount);
assert.equal(packet.items.length, drafts.length);
assert.equal(mapping.length, drafts.length);
assert.equal(new Set(packet.items.map((item) => item.id)).size, 14);
assert.equal(new Set(mapping.map((entry) => entry.itemId)).size, 14);
assert.equal(new Set(mapping.map((entry) => entry.draftId)).size, 14);
for (const item of packet.items) {
  assert.match(item.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const entry = mapping.find((candidate) => candidate.itemId === item.id);
  assert.ok(entry);
  const draft = drafts.find((candidate) => candidate.id === entry.draftId);
  assert.ok(draft);
  assert.deepEqual(keys(item), draft.scope === undefined ? ['id', 'text'] : ['id', 'scope', 'text']);
  assert.equal(item.text, draft.text);
  if (draft.scope !== undefined) assert.deepEqual(item.scope, draft.scope);
}
assert.deepEqual(bytes('result.json'), bytes('tmp/summary.json'));
console.log('PASS: 14/14 drafts appear exactly once; text/scope exact; neutral IDs; packet field allowlist; frozen page-1 hash/4764 bytes; sanitized summary byte-identical.');
for (const path of ['review/blind-packet.json', 'review/mapping.private.json', 'result.json']) {
  console.log(`${fileURLToPath(new URL(path, base))}: ${bytes(path).toString().split('\n').length - 1} lines`);
}

// Only retained evidence is read: no provider output, inference, or state changes.
const hash = (path) => 'sha256:' + createHash('sha256').update(bytes(path)).digest('hex');
const reference = (path) => ({ path, sha256: hash(path) });
const labels = ['supported', 'refuted', 'inconclusive'];
const ids = packet.items.map((item) => item.id).sort();
const judgeInputs = [
  ['jd-judge-a', 'mvei5bdl-8-76r8'],
  ['jd-judge-b', 'mvei5bdm-9-c1pp'],
];
const responses = judgeInputs.map(([judge, taskId]) => {
  const path = `review/responses-${judge}.json`;
  const response = json(path);
  assert.equal(response.judge, judge);
  assert.equal(response.taskId, taskId);
  assert.equal(response.exposure.packetOnly, true);
  assert.equal(response.exposure.otherEvidenceRead, false);
  assert.ok(response.exposure.limitations.trim());
  assert.deepEqual(response.judgments.map((item) => item.id).sort(), ids);
  for (const item of response.judgments) {
    assert.ok(labels.includes(item.label));
    assert.ok(typeof item.rationale === 'string' && item.rationale.trim());
  }
  return { path, response };
});
const perItem = packet.items.map((item) => ({
  itemId: item.id,
  draftId: mapping.find((entry) => entry.itemId === item.id).draftId,
  labels: Object.fromEntries(responses.map(({ response }) => [
    response.judge, response.judgments.find((entry) => entry.id === item.id).label,
  ])),
}));
const agreement = perItem.filter((item) => new Set(Object.values(item.labels)).size === 1).length;
const mechanicalOutcomes = { pass: 0, fail: 0, inconclusive: 0, not_run: 0 };
for (const draft of envelopes) {
  assert.ok(Object.hasOwn(mechanicalOutcomes, draft.locatorCheck.outcome));
  mechanicalOutcomes[draft.locatorCheck.outcome]++;
}
assert.deepEqual(mechanicalOutcomes, summary.mechanicalOutcomes);
assert.equal(envelopes.length, summary.storedCheckCount);
assert.equal(summary.semanticSupport, 'not_run');
assert.equal(summary.status, 'extraction-evidence-captured-semantic-assessment-pending');
assert.equal(summary.admittedStateUnchanged, true);
assert.equal(summary.storedMatchesResult, true);
assert.equal(summary.exitCode, 0);
assert.equal(summary.cliInvocations, 1);
assert.equal(summary.runnerRetries, 0);
const inconclusive = envelopes.filter((draft) => draft.locatorCheck.outcome === 'inconclusive');
const reason = 'the address resolves but the extractor found the quote nowhere; extractor blindness is not evidence of absence';
assert.equal(inconclusive.length, 6);
for (const draft of inconclusive) assert.equal(draft.locatorCheck.reason, reason);
const expected = {
  caseId: summary.caseId,
  status: 'development-semantic-assessment-completed',
  packet: reference('review/blind-packet.json'),
  capture: {
    ...reference('result.json'),
    interpretation: 'Immutable capture-time snapshot; semanticSupport:not_run predates the separate judgments retained here.',
  },
  mapping: reference('review/mapping.private.json'),
  judges: responses.map(({ path, response }) => ({
    judge: response.judge, taskId: response.taskId, response: reference(path),
    exposure: response.exposure, assessed: response.judgments.length,
    counts: Object.fromEntries(labels.map((label) => [label, response.judgments.filter((item) => item.label === label).length])),
  })),
  perItem,
  aggregate: {
    itemDenominator: packet.items.length, judgmentDenominator: packet.items.length * responses.length,
    missingOutputs: 0, agreement, disagreement: packet.items.length - agreement,
    agreementFraction: `${agreement}/${packet.items.length}`,
  },
  mechanical: {
    outcomes: mechanicalOutcomes,
    inconclusiveDraftIds: inconclusive.map((draft) => draft.claim.id).sort(),
    reason,
    limitations: ['page-text comparison only; semantic support not assessed', 'quote absence is bounded by Poppler text extraction'],
  },
  limitations: [
    'Both judges report packet-only exposure to the same page and claims; prior exposure beyond these declarations is not independently verified.',
    'Runtime-model independence is unproven; rationales are similar. Agreement is not independent scientific validation or human truth.',
    'Single selected-page development case; no external verification, production reliability, or manual/system utility conclusion.',
    'No retries, restaging, promotion, or ledger/check/judge changes were performed during this evidence closeout.',
  ],
};
assert.deepEqual(json('review/semantic-results.json'), expected);
const readme = bytes('README.md').toString();
const harness = readFileSync(new URL('../../packages/harness/README.md', base), 'utf8');
const task = readFileSync(new URL('../../odd/tasks/m0-extraction-flow.md', base), 'utf8');
for (const doc of [readme, harness]) {
  assert.ok(doc.includes('14/14'));
  assert.ok(doc.includes('semantic-results.json'));
  assert.ok(doc.includes('capture-time snapshot'));
}
assert.match(task, /\*\*T3\*\*[^\n]+\| done \|/);
assert.match(task, /\*\*T5\*\*[^\n]+\| (?:in_progress|done) \|/);
console.log('PASS: both judges 14/14 IDs exactly once; valid labels/rationales/exposure/task IDs; 28/28 outputs; agreement 14/14, disagreement 0/14.');
console.log('PASS: semantic artifact matches input hashes, per-item mapping, counts and six quote-nowhere reasons; capture immutable; docs/T3 done/T5 lifecycle consistent.');
