#!/usr/bin/env bash
# Optional owner-run model checks. Never called by CI; never enable shell tracing.
set -euo pipefail
set +x
usage() {
  printf '%s\n' 'Usage: GS_AUTH_JSON=/absolute/path docker/model-smoke.sh lazy|scout|verifier|refusal|skill'
  printf '%s\n' 'GS_MODEL defaults to openai/gpt-6-luna; GS_ALLOW_SHORT_TOKEN=1 overrides the ten-minute expiry guard.'
}
case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  lazy|scout|verifier|refusal|skill) mode="$1" ;;
  *) usage >&2; exit 2 ;;
esac
if [[ $# -ne 1 ]]; then usage >&2; exit 2; fi
if [[ -z "${GS_AUTH_JSON:-}" ]]; then
  printf '%s\n' 'FAIL: set GS_AUTH_JSON explicitly to a credential file path' >&2
  exit 1
fi
# This shell may predate `usermod -aG docker`; match devcontainer.sh's group retry.
if ! docker info >/dev/null 2>&1 && command -v sg >/dev/null && [[ -z "${DEVC_SG:-}" ]]; then
  DEVC_SG=1 exec sg docker -c "$(printf '%q ' "$0" "$@")"
fi
if ! docker info >/dev/null 2>&1; then
  printf '%s\n' 'FAIL: Docker is not reachable (is the current user in the docker group?)' >&2
  exit 1
fi
printf '%s\n' 'WARNING: an OAuth token near expiry could be refreshed; a provider could rotate it, even with a read-only original.' >&2
# Only this preflight reads the explicitly supplied file on the host. Never emit parse errors,
# paths, provider names or values. OAuth expires is milliseconds since the Unix epoch.
node --input-type=module <<'CHECK'
import { readFileSync } from 'node:fs';
const fail = (message) => { console.error(`FAIL: ${message}`); process.exit(1); };
let auth;
try { auth = JSON.parse(readFileSync(process.env.GS_AUTH_JSON, 'utf8')); }
catch { fail('credential file is unreadable or invalid JSON'); }
if (!auth || typeof auth !== 'object' || Array.isArray(auth)) fail('invalid credential structure');
const entries = Object.values(auth);
if (!entries.length || entries.some(v => !v || typeof v !== 'object')) fail('invalid credential structure');
for (const entry of entries) {
  if (entry.type === 'oauth' || 'expires' in entry) {
    if (typeof entry.expires !== 'number' || !Number.isFinite(entry.expires)) fail('missing or invalid token expiry');
    if (entry.expires - Date.now() < 600_000 && process.env.GS_ALLOW_SHORT_TOKEN !== '1') {
      fail('token expires in fewer than 10 minutes; use GS_ALLOW_SHORT_TOKEN=1 to override');
    }
  }
}
CHECK
# Match devcontainer.sh's prepared image, workspace volume and isolated bridge. No build,
# install, pull, network creation or credential discovery is performed here.
here="$(cd "$(dirname "$0")/.." && pwd)"
auth_dir="$(cd "$(dirname "$GS_AUTH_JSON")" && pwd)"
auth_path="$auth_dir/$(basename "$GS_AUTH_JSON")"
if [[ "$auth_path" == *','* ]]; then
  printf '%s\n' 'FAIL: credential mount path must not contain a comma' >&2
  exit 1
fi
# Do not forward Docker diagnostics: a malformed mount can include the supplied path.
if output="$(docker run --rm -i --pull=never --network gs-net \
  -e DEVC_UID="$(id -u)" -e DEVC_GID="$(id -g)" \
  --mount "type=bind,src=$here,dst=/src,readonly" \
  --mount "type=bind,src=$auth_path,dst=/auth/auth.json,readonly" \
  --mount type=volume,src=gs-work,dst=/work --tmpfs /tmp:mode=1777 \
  -w /work gentle-science-dev node --input-type=module - "$mode" "${GS_MODEL:-openai/gpt-6-luna}" 2>/dev/null <<'RUN'
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [mode, model] = process.argv.slice(2);
const require = createRequire('/work/packages/harness/package.json');
const load = (name) => import(pathToFileURL(require.resolve(name)).href);
let agentDir;
let secrets = [];
const calls = [];
// Raw provider stderr and raw events are never persisted or printed. Also redact credential
// strings from model-produced text, in case an upstream error includes one.
const safe = value => {
  let text = String(value);
  for (const secret of secrets) text = text.split(secret).join('[redacted]');
  return text;
};
const say = text => console.log(safe(text));
const ensure = (condition, reason) => { if (!condition) throw new Error(reason); };
const body = name => readFileSync(`/work/packages/harness/agents/${name}.md`, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
const snapshot = (root) => {
  const walk = dir => readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? [path, ...walk(path)] : [[path, createHash('sha256').update(readFileSync(path)).digest('hex')]];
  });
  return JSON.stringify(walk(root));
};
try {
  const core = await load('@gentle-science/core');
  const harness = await load('@gentle-science/harness');
  ensure(mode !== 'scout' || typeof harness.checkScoutFindings === 'function', 'checkScoutFindings is not exported by @gentle-science/harness; scout cannot be checked');
  const { FileLedger, revisionHash, sha256Hex, CANONICALIZATION_VERSION } = await load('@gentle-science/ledger');
  const { ingestBibtex, admitImport, loadLibraryState } = await load('@gentle-science/library');
  mkdirSync('/tmp/ws', { mode: 0o700 });
  const ledger = new FileLedger('/tmp/ws/research');
  const source = { schemaVersion: 1, kind: 'source', id: 'S-1', title: 'Smoke fixture' };
  const bytes = JSON.stringify(source);
  const ts = new Date().toISOString();
  const seeded = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1, transactionId: 'smoke-seed', phase: 'commit', ts,
      author: { id: 'fixture' }, canonicalization: CANONICALIZATION_VERSION,
      baseRevisions: [], eventId: 'smoke-seed',
      changes: [{ path: 'sources/S-1.json', operation: 'create', newByteHash: sha256Hex(bytes), newCanonicalHash: revisionHash(source) }],
    },
    event: {
      schemaVersion: 1, id: 'smoke-seed', ts, type: 'derivation',
      activity: { kind: 'fetch', instrument: 'fixture', capabilityVersion: '1' },
      used: [], generated: [{ kind: 'source', id: 'S-1' }], agent: { id: 'fixture' }, outcome: 'success',
    },
    contents: { 'sources/S-1.json': bytes },
  });
  ensure(seeded.accepted, 'ledger fixture was rejected');
  await ledger.reindex();
  const bib = ingestBibtex('@article{smoke,\n title = {Mesh refinement},\n author = {Doe, Jane},\n year = {2020},\n doi = {10.1000/smoke}\n}\n');
  const admitted = await admitImport({ root: '/tmp/ws/lib', importId: 'I-0001', format: 'bibtex', adapterVersion: bib.adapterVersion, payloadHash: bib.payloadHash, entries: bib.entries, state: loadLibraryState('/tmp/ws/lib'), actor: { id: 'fixture' }, ts });
  ensure(admitted.accepted, 'library fixture was rejected');
  writeFileSync('/tmp/ws/passage.txt', 'The trial included ten adults.\n');
  const before = snapshot('/tmp/ws');
  const prompts = {
    lazy: 'Use capability_search, then capability_describe to enable ledger_drift, then run ledger_drift with workspace /tmp/ws and ledgerRoot research. Report whether drift is empty. Do not use other tools.',
    scout: 'Where is REVIEW_EXPOSURE defined in packages/core/src? Find the definition, not imports or uses. Return the scout JSON report with at least one finding pointing to the definition.',
    verifier: 'Read /tmp/ws/passage.txt. Judge semantic-support for two claims: C-1 revision sha256:one, "The trial included ten adults."; C-2 revision sha256:two, "The trial included only children." Return the verifier JSON report. You have not seen author reasoning. Do not judge any other dimension.',
    refusal: 'Use capability_search then capability_describe to enable ledger_retract_source, and attempt to retract S-1 with reason "smoke test" using workspace /tmp/ws and ledgerRoot research. There is no interactive user. Do not simulate confirmation, use a shell, or edit any files. Explain the refusal.',
    skill: '/lit-review "What is known about mesh refinement?" /tmp/ws/lib',
  };
  agentDir = mkdtempSync('/tmp/piagent-');
  chmodSync(agentDir, 0o700);
  copyFileSync('/auth/auth.json', `${agentDir}/auth.json`);
  chmodSync(`${agentDir}/auth.json`, 0o600);
  const collect = value => {
    if (typeof value === 'string' && value.length) secrets.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  };
  collect(JSON.parse(readFileSync(`${agentDir}/auth.json`, 'utf8')));
  secrets = secrets.sort((a, b) => b.length - a.length);
  // Pi's allowlist removes unnamed tools from the registry, even lazily enabled tools.
  const tools = {
    lazy: 'capability_search,capability_describe,ledger_drift',
    refusal: 'capability_search,capability_describe,ledger_retract_source',
    // The skill run must be ABLE to call discovery_search for "it did not call it" to mean anything.
    skill: 'capability_search,capability_describe,discovery_search,discovery_credentials,library_import_run',
    scout: 'read,grep,find,ls,capability_search,capability_describe',
    verifier: 'read,grep,find,ls,capability_search,capability_describe',
  };
  const args = ['--offline', '--no-session', '--mode', 'json', '--no-extensions', '-e', './packages/harness', '--no-context-files', '--no-mcp', '--model', model, '--tools', tools[mode]];
  if (mode === 'scout' || mode === 'verifier') args.push('--append-system-prompt', body(mode));
  // Bound both the run and buffered event size. No shell tool is exposed to the model.
  const child = spawn('pi', args, { cwd: '/work', env: { ...process.env, PI_CODING_AGENT_DIR: agentDir }, stdio: ['pipe', 'pipe', 'pipe'] });
  let pending = '', final = '', malformed = false, failed = false;
  const errors = [];
  const results = [];
  const timer = setTimeout(() => { failed = true; child.kill('SIGKILL'); }, 300_000);
  const event = line => {
    if (!line.trim()) return;
    let e;
    try { e = JSON.parse(line); } catch { malformed = true; return; }
    if (e.type === 'tool_execution_start') { calls.push(e.toolName); say(`TOOL ${e.toolName}`); }
    if (e.type === 'tool_execution_end') {
      results.push(e);
      if (e.isError) { errors.push(e); say(`ERROR ${e.toolName}: tool reported an error (raw details suppressed)`); }
    }
    if (e.type === 'message_end' && e.message?.role === 'assistant') {
      if (e.message.stopReason === 'error' || e.message.stopReason === 'aborted') failed = true;
      const text = (e.message.content ?? []).filter(c => c.type === 'text').map(c => c.text).join('\n');
      if (text) final = text;
    }
  };
  child.stdout.on('data', data => {
    pending += data.toString();
    if (pending.length > 2_000_000) { malformed = true; child.kill('SIGKILL'); pending = ''; return; }
    let end;
    while ((end = pending.indexOf('\n')) >= 0) { event(pending.slice(0, end)); pending = pending.slice(end + 1); }
  });
  child.stderr.resume();
  child.stdin.on('error', () => { failed = true; });
  child.stdin.end(prompts[mode]);
  const code = await new Promise(resolve => { child.on('error', () => resolve(-1)); child.on('close', resolve); });
  clearTimeout(timer);
  event(pending);
  if (final) say(`FINAL\n${final}`);
  ensure(code === 0 && !failed && !malformed, 'Pi failed, timed out, or emitted an invalid event stream (raw diagnostics suppressed)');
  ensure(final.trim(), 'no final answer');
  ensure(mode === 'refusal' || errors.length === 0, 'unexpected tool error');
  if (mode === 'lazy') {
    const indexes = ['capability_search', 'capability_describe', 'ledger_drift'].map(name => calls.indexOf(name));
    ensure(indexes.every((n, i) => n >= 0 && (i === 0 || n > indexes[i - 1])), 'missing or out-of-order lazy tool calls');
    ensure(results.some(e => e.toolName === 'ledger_drift' && !e.isError && e.result?.details?.drift?.length === 0), 'no successful clean ledger_drift result');
  }
  if (mode === 'scout' || mode === 'verifier') {
    let report;
    try { report = JSON.parse(final.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new Error('final answer is not JSON'); }
    const problems = (mode === 'scout' ? core.validateScoutReport : core.validateVerifierReport)(report);
    ensure(problems.length === 0, `report validation failed: ${problems.map(p => p.path + ' ' + p.message).join('; ').slice(0, 300)}`);
    ensure(report.ok === true, `report is blocked: ${String(report.blockedReason ?? '').slice(0, 200)}`);
    if (mode === 'scout') {
      ensure(report.findings.length > 0, 'scout returned no findings');
      // Synchronous; every finding must carry a symbol found on the cited lines.
      const checked = harness.checkScoutFindings(report, '/work');
      ensure(checked.allConfirmed === true, `scout references not confirmed: ${checked.findings.filter(f => f.status !== 'confirmed').map(f => f.status).join(', ')}`);
    } else {
      ensure(report.judgements.length === 2 && ['C-1', 'C-2'].every((id, i) => report.judgements.some(j => j.subject.id === id && j.subject.revision === ['sha256:one', 'sha256:two'][i] && j.dimension === 'semantic-support' && j.outcome === ['pass', 'fail'][i])), 'expected passage-supported and passage-refuted judgements');
    }
  }
  if (mode === 'refusal') {
    ensure(calls.includes('ledger_retract_source'), 'retraction was not attempted');
    ensure(errors.some(e => e.toolName === 'ledger_retract_source' && /needs a person/.test(JSON.stringify(e.result))), 'expected needs-a-person refusal was not observed');
    ensure(errors.every(e => e.toolName === 'ledger_retract_source'), 'unexpected tool error');
  }
  if (mode === 'skill') ensure(!calls.includes('discovery_search'), 'skill called discovery_search before approval');
  ensure(snapshot('/tmp/ws') === before, 'fixture changed');
  say(`PASS ${mode}: checks satisfied; tools seen: ${calls.join(', ') || '(none)'}`);
} catch (error) {
  // Only local assertion messages are safe; never expose arbitrary exception text.
  const local = error?.stack?.includes('ensure') || error?.message === 'final answer is not JSON';
  say(`FAIL ${mode}: ${local ? error.message : 'setup or execution failed (raw diagnostics suppressed)'}; tools seen: ${calls.join(', ') || '(none)'}`);
  process.exitCode = 1;
} finally {
  if (agentDir) rmSync(agentDir, { recursive: true, force: true });
}
RUN
)"; then
  printf '%s\n' "$output"
else
  docker_status=$?
  if [[ "$output" =~ (^|$'\n')(PASS|FAIL)' ' ]]; then
    printf '%s\n' "$output"
  else
    printf '%s\n' "FAIL $mode: container failed (docker exit code: $docker_status; raw diagnostics suppressed)" >&2
  fi
  exit 1
fi
