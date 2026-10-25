# M1 integrity corrections — bounded implementation verified

Current outcome: F1–F4 corrected, including independent B1/B2 valid-history regressions. Runtime commit: `a454e94` (859 authored lines, shared helpers/tests kept coherent). Independent integrity verification and limited blocker recheck passed. Final phase-instrumented workspace run passed **419/419**; parent typecheck/lint/diff-check passed (lint four warnings/two infos). No production FIFO code or timeout changed. The original workspace timeout remains unexplained historical evidence, not a reproduced runtime bug.

Scope: current serialized-caller M1 contract only. No concurrency/power-loss guarantee, production acceptance, remote issue closure or publishing. Read the final outcome below; preceding T1/T2 sections are historical and deliberately retain their original RED/pending language.

# M1 review — reconciliation defects reproduced, not fixed

T1 investigation only, against `9d6fd4d` plus the inherited working tree.
**Four bounded correction units are warranted:** reconcile acceptance before
indexing, replace mtime ordering with validated history/dependencies, validate
retained recovery content, and recognize/reconcile event-only operations.
The ledger baseline passes, but deterministic public-interface probes fail.
This is not milestone acceptance or implementation GREEN.

The original [report](report.md) and [completed task](../../odd/tasks/m1-ledger-integrity.md)
remain historical evidence, unchanged. Their broad recovery verdict does not
establish the additional cases below. Current scope: [T1, S1–S4](../../odd/tasks/m1-review-corrections.md).

## Authority and issue alignment

Architecture and ADRs govern; issue states below are the parent-provided GitHub
snapshot, not a fresh network query. No issue was edited.

| M1 issue | Delivered / obsolete / missing against current authority |
| --- | --- |
| #6, closed epic | Its binary rebuild + corruption-detection criterion is insufficient. §21.2 M1 (`ARCHITECTURE.md:1639`) and ADR-0003 Decision require identity/idempotence and durable integrity; §11.3 requires reconciled acceptance. Rebuilds and several corruption diagnostics exist, but findings F1–F4 prevent blanket acceptance. Linked #23/#24 are not in the supplied current M1 milestone list; their status is not inferred. |
| #20, open append validation | Envelope validation, identical-event replay and conflicting-event rejection are delivered (`engine.test.ts`). F4 exposes event-only recovery/recognition gaps. Simultaneous writers are deferred by ADR-0002 Decision and ADR-0003; missing concurrency machinery is not automatically a new requirement. §11.3 step 1 does describe local exclusion: the current implementation assumes a serialized caller, not an implemented lock, and must not advertise concurrent safety. |
| #21, open atomic writes/rebuild | Per-file atomic rename, prepare/commit, snapshots, revision retention and rebuild exist. Cross-file atomicity is explicitly not promised (§11.3 steps 2–3). Frontmatter as a universal authority is obsolete: §22.2.1 and ADR-0005 distinguish structured records and projections. SQLite remains an architectural reversible default, not delivered here: the historical report explicitly discloses an in-memory index plus watermark. Do not call that SQLite, or introduce a database migration as an integrity fix. Explicit cold-index-loss equivalence was absent from existing tests; control C1 now reproduces it successfully. F1/F2 remain actual reconstruction failures. |
| #25, closed oracleCoverage | Superseded by scoped `checkCoverage(question, dimension)`, with `pass/fail/inconclusive/not_run`, not a global scientific verdict (§12.3, ADR-0001 Decision). `queries.test.ts` proves denominators, missing checks and dimension separation. Do not resurrect global oracle coverage. |
| #26, open properties | Example-based replay and direct changed-input applicability tests exist. Generated operation-history invariants, transitive dependency cases and event-permutation coverage are not demonstrated by current ledger tests. Random temporary-directory names are not generated behavior tests. Global stale/truth propagation is obsolete: ADR-0001 preserves historical results and invalidates applicability, not truth. Permutation expectations must preserve dependency constraints, not reorder dependent revisions arbitrarily. F2 provides concrete ordering RED; absent generated/transitive tests alone are not evidence of an additional runtime defect. |

### Exact integrity contracts used

- **A1 — Acceptance/rebuild:** `ARCHITECTURE.md:885–915`, §11.3 authority
  table, protocol step 4 and final paragraph: index is a “Proyección de commits
  consistentes”; “No se sirve una proyección parcialmente actualizada como
  íntegra”; reconstruction validates IDs, transaction order/dependencies,
  hashes and bases. An incomplete history gives bounded diagnosis/blocking.
- **A2 — No silent override:** ADR-0002 Decision steps 3–4: “Until
  reconciliation confirms the complete operation, do not expose it as
  accepted/check-current in the index”; “Recovery compares intents, completion
  events and actual file hashes”; neither store silently overrides disagreement.
  Its missing-event and conflicting-revision table rows require preserved
  evidence and block affected acceptance, not last-writer-wins.
- **A3 — Recovery validation:** §11.3 recovery table, `ARCHITECTURE.md:899–913`,
  and ADR-0002 crash row: finish only from validated retained content and a
  matching base, otherwise surface unresolved recovery. This is not a demand
  for tamper-proof storage or for reconstructing evidence that no longer exists.
- **A4 — Scoped checks/identity:** §12.2–12.3 (`ARCHITECTURE.md:972–1014`),
  ADR-0001 Decision and §22.2.1–22.2.3 (`ARCHITECTURE.md:1713–1763`), refined by
  ADR-0005: stable internal IDs, revision-bound checks, no silent retargeting or
  inherited pass. ADR-0003 assigns minimal contracts to M1, richer ingestion to M2.

## Deterministic public outcomes

All seed writes use exported `FileLedger.commitTransaction` or `append` and
exported hash helpers. Interruptions use public `commitTransactionUntil` or a
filesystem-boundary fault, never private-method calls. Assertions use public
recovery/index/query results. Filesystem reads additionally record retained
bytes and revision evidence; edits deliberately simulate corruption.

| Case | Actual public result | Contract failure / retained evidence |
| --- | --- | --- |
| C1: cold index | Commit one claim; build; move `ledger/index` aside; reopen with a fresh `FileLedger`; rebuild returns `{entities:1,events:1,problems:[]}`. Entity and event arrays are exactly equivalent. | PASS. Revision remains retained. Moving the index rather than deleting it presents the same absent-index condition and preserves evidence. |
| F1a: missing completion event | After one valid commit, retain original log separately and empty its active log. Fresh rebuild returns 1 entity, 0 events and a `missing-event` problem. `indexedEntity` still returns the claim; lineage has 0 nodes. | A1/A2: diagnosis exists but affected revision is still accepted in the public projection. Live bytes unchanged; original event and admitted revision retained. |
| F1b: conflicting single event | Replace the completion line with the same ID and a different `note`, leaving the prepare event untouched. Rebuild returns `{entities:1,events:1,problems:[]}`; `check()` returns `{drift:[],conflicts:[]}`. Forged payload is indexed. | A2: a single log variant is not compared with the retained intent. Original event remains in prepare; entity/revision retained. This is not merely duplicate detection. |
| F1c: conflicting duplicates | Add a second payload under the committed event ID. Rebuild reports duplicate/conflict problems but still exposes the entity and one event (the first encountered). | A1/A2: preserve both payloads AND block affected acceptance; reporting alone is insufficient. Both log lines and revision remain retained. |
| F2: tied/reversed mtimes | Commit create `tx-z`, then replace `tx-a` with a matching base. Set prepare mtimes equal, or make `tx-z` newer. Fresh rebuild indexes the first revision, watermark `lastTransactionId` becomes `tx-z`, and `check()` reports `content-hash-mismatch` against the healthy latest live file. | A1/A2: filesystem metadata reverses valid revision history. Latest live bytes and both retained revisions survive. Both cases deterministic; no sleeps or scheduling race. |
| F3: coordinated content tampering | Stop after prepare. Change both `prepare.staged[path]` and its staging file to identical different bytes; leave declared new byte/canonical hashes unchanged. `recoverInterrupted` returns `{transactionId:"tx-1",action:"completed",problems:[]}`; publishes tampered bytes, appends 1 event and increments committed transactions to 1. Later `check()` detects hash mismatch. | A3: consistency between two edited copies is not validation against the unchanged manifest. No attacker recomputed hashes. Recovery admits before detecting the mismatch; the modified material is retained for inspection. |
| F4a: healthy append | `append` accepts one event. Rebuild returns 0 entities, 1 event, but calls its own event-only prepare unreadable/truncated. | Normal valid operations produce false corruption findings. Existing append tests check event lines, not clean rebuild/recovery. |
| F4b: interruption before event | Inject `openSync` failure on the event-log path after prepare. `append` throws `injected EIO before-event`; recovery returns `not-admitted` with the diagnostic below. Retrying append succeeds, creates the commit and leaves exactly 1 event; rebuild still reports unreadable prepare. | Safe unresolved recovery is permitted by A3; this case does NOT require invented success or automatic reconstruction from an absent payload. The reproducible defect after retry is the false corruption finding. |
| F4c: interruption before commit | Inject `openSync` failure on the event-only commit path, after its event line is durable. Recovery says `not-admitted`. Retry append returns accepted, but recovery STILL says `not-admitted`; exactly 1 event remains. | A2/A3: identical-event retry returns success without completing/reconciling its prepared operation. Rebuild indexes the event despite missing commit and reports the same false prepare corruption. |

For F2 the exact first/second byte hashes are respectively
`sha256:0f8a07b09b4aaaf9e2747bc0f39c0013c04474da3a1e2eedfd640f73a096cf21`
and `sha256:8a4325af235d97d255ca8ab48427ae200ba4a8bbf38b7cc9be9227909620dd8f`.
F1c reports `event ev-tx-1 has 2 conflicting payloads`.
F4 recovery diagnostic is exactly
`no durable prepare record: staging is diagnostic only and was not admitted`.
For `ev-only`, the two rebuild problems are exactly:

```text
unreadable prepare record: event:ev-only.prepare.json
truncated-journal-line at ledger/journal/event:ev-only.prepare.json: unreadable prepare record
```

Fault injection temporarily replaces `node:fs.openSync`, synchronizes builtin
ESM exports and restores it in `finally`. Tests are sequential in one file;
no interruption relies on timing or an actual process/power failure. This does
not establish power-loss durability, multi-writer behavior or malicious-host isolation.

## Reproduction and observed verification

Package metadata confirms `@gentle-science/ledger`; its test command is
`tsc --build && node --test dist/*.test.js`.

1. `pnpm --filter @gentle-science/ledger test` — exit **0**, **108 tests,
   108 pass, 0 fail**, 23 suites. This is the baseline, not GREEN for the new
   cases. Observed output also includes an orphan ignored
   `packages/ledger/dist/gitdbg.test.js` (`gitdbg / state`), absent from `src`;
   therefore the count is not a clean-source-only count. It was not deleted.
2. Three exploratory runs refined the probe assertions, without runtime edits:
   8 tests/1 pass/7 fail, then 9/1/8, then the definitive **10/1/9**.
   The first append assertion was narrowed: automatic completion is not required
   when recovery instead explicitly diagnoses unresolved evidence.
3. Definitive command, from repository root (explicit 30-second bound):

   ```sh
   REPO="$PWD" SCRATCH=/tmp/m1-review-li6p85 timeout 30s node --test --test-reporter=spec /tmp/m1-review-0syIiH/probe.test.mjs > /tmp/m1-review-li6p85/probe.stdout 2> /tmp/m1-review-li6p85/probe.stderr; result=$?; printf 'probe exit=%s\n' "$result"
   ```

   Shell stdout: exactly `probe exit=1` plus newline; shell exit 0 because
   `printf` succeeds. **Node/test child exit 1**, not timeout 124. Child stderr
   is empty. Child stdout contains the JSON observations above, assertion
   diffs and **10 tests, 1 pass, 9 fail, 0 cancelled/skipped/todo**. Full exact
   stdout (including stack traces and variable timings) is retained at the
   redirected path; no CLI output/error contract was invented for library APIs.
4. To repeat the final script without reusing any state:

   ```sh
   S=$(mktemp -d /tmp/m1-review-XXXXXX)
   REPO="$PWD" SCRATCH="$S" timeout 30s node --test --test-reporter=spec /tmp/m1-review-0syIiH/probe.test.mjs
   ```

   Expected child exit 1 and 10/1/9. Retain the printed/generated scratch path
   for cleanup. The retained script is the exact executable reproduction
   artifact; preserve or translate it into public tests before scratch cleanup.
   It imports the built public `dist/index.js`, never git history.
5. `git diff --check` — exit **0** after authoring this report, no output.
   Because the report is initially untracked, also ran
   `git diff --no-index --check /dev/null experiments/m1-integrity/review.md` —
   exit **1**, no stdout/stderr: the no-index comparison reports a new file as
   different, with no whitespace diagnostics. This is not a behavioral test failure.

### Existing test evidence, not broader claims

- `reindex.test.ts`: repeated rebuild equivalence, latest revision in ordinary
  write order, prepared exclusion, truncated line diagnostics and drift detection.
  It does not remove the index or pin tied/reversed mtimes.
- `export.test.ts`: fresh exported copy reopens with expected counts, lineage and
  clean drift; it copies the watermark too. `handoff.test.ts` additionally compares
  cold exported handoff and Markdown exactly. These are real portability controls,
  not proof of every cold-loss or corruption scenario.
- `recovery.test.ts`: prepare/publish/event-window recovery and one-sided staging
  tampering. The cited publish-window test changes one file; it does not simulate
  a crash halfway through a multi-file replacement. Historical report coverage
  should not be interpreted as an observed mid-multi-file crash test.
- `git-conflict.test.ts`: preserves conflicting histories and diagnoses a missing
  event; its missing-event case does not assert exclusion from accepted indexing.
- `queries.test.ts`: direct input revision change drops applicability and preserves
  history; coverage and simple lineage/impact examples exist. No generated
  transitive-staleness or event-permutation invariant is demonstrated.
- `identity.test.ts`: merge/split validator examples and a compile-time receipt
  pin exist; that receipt alone is not runtime proof of canonical count invariance.

## T2 recommendation — narrow units, no new protocol

These are proposed edit surfaces for parent authorization, not edits performed
by T1. Reuse `validateInput`, `validateTransactionRecord`, `validateRevisionRecord`,
`validateEvent`, canonicalization/hash helpers and existing durable-write/recovery
functions. Extract/share phase-aware validation where necessary: fresh-create
base checks cannot simply be reapplied to an already-published recovery.
Do not implement a second admission shape inline.

| Unit | Proposed paths | Required public tests and authored-line forecast |
| --- | --- | --- |
| U1: reconciled accepted projection (F1) | `packages/ledger/src/engine.ts`, `packages/ledger/src/reindex.test.ts`, `packages/ledger/README.md` | Missing/single-conflicting/duplicate completion payloads block affected acceptance while preserving history and unaffected entities; matching completion and identical replay preserved. 150–230 lines. |
| U2: validated revision order (F2) | `packages/ledger/src/engine.ts`, `packages/ledger/src/reindex.test.ts`, `packages/ledger/src/recovery.test.ts`, `packages/ledger/README.md` | Share ordering between check/reindex using durable history and base/new dependencies, not mtimes or wall-clock timestamps. Tie/reverse, valid replacement and conflicting branches. 110–180 lines. |
| U3: retained-content admission validation (F3) | `packages/ledger/src/engine.ts`, `packages/ledger/src/recovery.test.ts`, `packages/ledger/README.md` | Coordinated-copy mismatch rejection; no publication/event/counter changes on rejection, retained evidence intact; ordinary recovery/retry still succeeds. 100–160 lines. |
| U4: event-only recognition/retry (F4) | `packages/ledger/src/engine.ts`, `packages/ledger/src/engine.test.ts`, `packages/ledger/src/recovery.test.ts`, `packages/ledger/src/reindex.test.ts`, `packages/ledger/README.md` | Healthy append cleanly rebuilds; interrupted append safely diagnosed or completed; identical retry completes/reconciles, does not duplicate; conflicting retry rejected without mutation. Recognize existing event-only records without inventing entity changes. 140–220 lines. |

Total forecast: **500–790 authored lines including tests/docs**, not one oversized
fix. U1/U2 share reconstruction logic and should remain coherent if inseparable;
U3 is an integrity/admission risk unit needing parent-owned independent verification.
U4 may be separate. Add cold-index control and bounded deterministic generated
histories within these units rather than a new framework/dependency. Preserve
scoped check history, readable export and unchanged valid append/commit behavior.
Later implementation tests must be self-contained, never read git history.

**No consequential design change is needed** to reject known hash/event mismatches,
recognize existing records or order a valid revision chain. If implementation
requires a new journal format, concurrency protocol, SQLite migration or a
policy for selecting incompatible branches, stop for owner decision instead.
The current guarantee is serialized local use; no new multi-writer claim is made.
Transitive query semantics and generated coverage deserve focused follow-up,
not speculative runtime fixes without reproduction.

## Isolation, preservation and S1–S4 self-check

- **S1:** M1 integrity only; no M2–M6 implementation, inference, dependencies or
  full-workspace validation.
- **S2:** All five current milestone issues mapped to current architecture/ADRs;
  stale wording separated from delivered behavior, intentional defaults and defects.
- **S3:** Public outcomes establish RED, while C1 and the baseline preserve positive
  evidence. No source/test fixes or fabricated GREEN. Unresolved recovery is allowed;
  coordinated mismatch, not tamper-proof storage, is the F3 requirement.
- **S4:** Sole repository edit is this report. Original M1 evidence, frozen
  experiments, task file and both inherited M0 edits are untouched. No remote
  mutation, staging, commit, push or review-tool invocation.
- Owner choice A (task Log L6) authorizes system-temp probes. Retained for parent
  cleanup: `/tmp/m1-review-0syIiH` (final script, first run and state),
  `/tmp/m1-review-dCXyi9` (second run), `/tmp/m1-review-li6p85` (definitive run).
  The baseline orphan debug test also retained
  `/tmp/gpIO32nz/gaD5tzz6/gitdbg-1792371655795`; it has no teardown. Existing test
  harness `tmp/` directories are ignored; no new tracked scratch/cache is included.

## T2 implementation evidence — not independent acceptance

The preceding T1 investigation and its RED observations remain historical.
T2 implements F1–F4 for task S1–S4 without changing the journal format,
serialized-caller boundary or historical M1 evidence.

- **F1:** shared reconciliation compares every completion payload with retained
  intent. Missing or conflicting completions block affected entities/events and
  counters; unaffected history and original bytes remain available.
- **F2:** check and reindex share hash/base-revision dependencies and durable event
  order, not mtimes. Competing successors are diagnosed without selecting either.
  Tests cover five-revision generated chains, two dependency-preserving event
  interleavings, tied/reversed mtimes, cold index, and delete/recreate replay.
- **F3:** recovery and interrupted retry reuse phase-aware admission validation
  against declared hashes before publication. Coordinated staging/prepare edits
  are rejected without changing retained bytes, events, commits or counters.
  Existing already-published recovery controls still pass.
- **F4:** existing compact event-only prepares are recognized; identical retries
  finish the commit, conflicting retained payloads reject unchanged, and legacy
  events without prepares remain readable. Before-event compact records contain
  no payload: recovery diagnoses unresolved evidence rather than inventing it.

Observed test-first evidence: the ledger command failed with 11 expected new
regressions before engine edits. Final `pnpm --filter @gentle-science/ledger test`
passed **120/120**, including the inherited orphan `dist/gitdbg.test.js`; this is
not a clean-source-only count. `pnpm typecheck` and `pnpm lint` both exited 0.
Lint still reports four warnings and two infos in untouched library/writing
files. All commands ran synchronously with explicit 30-second tool timeouts.

A system-temp differential against `9d6fd4d` compared public commit/retry,
replacement, rebuild/check, query/check coverage, lineage, append/retry and
readable-export/reopen outcomes. Exact child stderr and exit codes matched;
stdout matched after normalizing index `updatedAt`, except the intended F4
removal of false prepare-corruption diagnostics. Final probe command:
`node /tmp/m1-preserve-xqhQD7/compare.mjs` (exit 0). Its script, captured outputs
and generated states remain there for parent inspection/cleanup.

This is self-verification, not independent integrity verification or milestone
acceptance. Full-workspace tests and independent verification remain parent-owned.
Transitive applicability/impact properties, exhaustive graph permutations,
mid-multi-file crashes, hostile-host integrity, power-loss and multi-writer safety
are not established. No task file, inherited M0 edit, dependency or remote changed.
For review, keep F1/F2's shared reconciliation together; F3 and F4 are candidate
separate dependent units, each retaining its tests and relevant documentation.

## Key Learnings

A missing-event diagnostic does not prevent accepted indexing today.
Filesystem timestamps can reverse a valid admitted revision chain.
Matching staging copies still require validation against declared hashes.
Event-only retry can report acceptance without completing its commit.

## T3 bounded B1/B2 correction evidence — final acceptance pending

This append preserves T1/T2 history above. It addresses independent verifier
`mvfo1uwq-1-ojf0` blockers B1/B2 under **S3** (M1 only, preserving S1/S2/S4).
This is one correction batch for integrity risk item1, not independent clearance.

- **B1 RED:** a manually supplied original claim is replaced using its actual
  external byte hash, then replaced back to the original bytes. Both public
  commits accept. Reconstruction incorrectly returned 0 entities/0 events and
  unresolved dependencies for both transactions: the first depended on the
  future return. The external-import-only intermediate rebuild was already clean.
- **B1 correction/GREEN:** same-path base producers must precede the consumer
  in durable completion order. A future return cannot produce an earlier
  external base. Final rebuild returns exactly `{entities:1,events:2,problems:[]}`,
  clean `check()`, counters 2/2 and the returned original revision. The test
  also checks unchanged event lines, live bytes and retained original snapshot.
- **B2 RED:** create/delete/recreate/delete/recreate accepts all five public
  transactions; both deletes omit `baseByteHash` and have empty `baseRevisions`.
  With increasing prepare mtimes, reconstruction incorrectly returned 1 entity/
  1 event, falsely classified the deletes as competing branches and excluded
  dependent recreations.
- **B2 correction/GREEN:** an unhashed delete consumes the preceding path
  occurrence for dependency and consumer identity. Final rebuild returns exactly
  `{entities:1,events:5,problems:[]}`, clean `check()`, counters 5/5 and the last
  recreated revision. Event lines, live bytes and both delete snapshots remain
  intact. Optional delete bases remain optional; no envelope or format changed.

Authored test count: **2 self-contained public tests, 68 added lines** in
`reindex.test.ts`; no existing tests removed. Existing incompatible-branch
rejection, ordinary chains, hashed delete/recreate, tied/reversed mtimes,
external import, cold index, F1–F4, query and readable-export controls pass.
The README describes the two occurrence rules. No new dependencies, persistence
format, concurrency protocol or incompatible-branch winner policy was added.

Observed verification, each synchronous with an explicit 30-second tool bound:

- `pnpm --filter @gentle-science/ledger test` RED: exit 1, 122 tests,
  120 pass/2 intended failures (B1/B2), no cancellations or skips.
- `pnpm --filter @gentle-science/ledger test` GREEN: exit 0, 122/122 pass,
  no failures, cancellations or skips. Includes the inherited ignored orphan
  `dist/gitdbg.test.js`, not a clean-source-only count.
- `pnpm typecheck`: exit 0 (`tsc --build --force`).
- `pnpm lint`: exit 0; unchanged four warnings/two infos in library/writing.
- `git diff --check`: exit 0, no output (tracked diff; this report is untracked).

No additional differential command was authorized or run in this bounded batch;
no external retained scratch was read. The existing orphan debug test itself
left `/tmp/gp07NWon/gaqEHkfB/gitdbg-1792439849989` (RED) and
`/tmp/gp07NWon/gaqEHkfB/gitdbg-1792439882999` (GREEN) for parent cleanup.
The two authored tests use existing system-temp isolation and teardown.
Final acceptance and blocker-only independent recheck remain parent-owned and
pending. Prior limitations (including exhaustive permutations, cross-path
properties, power-loss and multi-writer safety) remain unestablished. No extra
sweep, task-file change, inherited M0 edit, staging or commit was performed.

## Parent verification outcome — closure blocked

Independent verifier mvfo1uwq-1-ojf0 passed F1/F3/F4 and ordinary F2 controls but reproduced B1/B2 valid-history regressions. After one correction batch, limited recheck mvfohtae-3-0ij7 passed B1, B2 and true-incompatible-branch public controls (3/3), selected source regressions (3/3), and byte-identical non-index evidence preservation. Bounded S1–S4 integrity verification is satisfied.

Final parent workspace `pnpm test` nevertheless exited 1: unchanged harness FIFO deadline test failed with `spawnSync /usr/bin/node-24 ETIMEDOUT`. Cause is unproven; no automatic retry was run. Chained checks were skipped, then separately run: `pnpm typecheck`, `pnpm lint`, `git diff --check`, all exit 0; lint retains four warnings and two infos. No final all-workspace GREEN, commits, publishing or milestone acceptance. Needs owner decision: focused FIFO-failure diagnosis, or explicit acceptance of incomplete workspace proof. Exact job output: `/tmp/gp07NWon/gentle-jobs-quJvPg/job-1.log`.

## Authorized focused FIFO diagnosis — original cause remains unproven

Owner authorized focused diagnosis ("si"), not implementation, timeout changes,
workspace-suite repetition or milestone acceptance. This appendix supports **S3**
verification while preserving S1/S2/S4 and all preceding failure evidence. No
retained external scratch or original job log was read. No source/test changed.

### Runtime path and what the original timeout can establish

`packages/harness/src/pdf.test.ts` spawns a fresh Node process with a **static**
import of public `index.js`, a 1000 ms whole-process bound, and a `readPdf`
request with `limits.timeoutMs: 10`. It expects status 0, no signal, exact stdout
`rejected\n`, and empty stderr. Its 1000 ms bound includes process startup and
all static module loading, before the PDF deadline is even constructed.

The public index reexports both `pdf.js` and `evidence.js`; evidence imports
`@gentle-science/ledger` (`DraftClaims`, `FileLedger`) and core. Ledger's index
reexports engine, drafts, handoff, identity and transactions. The PDF module
imports core and Node builtins. Consequently the public FIFO child loads ledger
code even though FIFO rejection does not execute a ledger operation. This is an
import-graph observation, not attribution of the earlier timeout to ledger changes.
The current compiled index, PDF module and FIFO test were also inspected; the
compiled test retains the source test's import, limits and assertions.

`readPdf` validates limits/pages, creates its abort deadline, then calls
`pdfBytes`. That function validates the workspace path and rejects a non-regular
file with `Error: PDF is not a regular file` **before opening it**. The subsequent
open uses `O_NONBLOCK | O_NOFOLLOW` and descriptor revalidation. Poppler is not
reached for this FIFO. Static inspection alone cannot establish where the earlier
process stalled.

### Diagnostic 1 — same instrumented child, import-only versus public FIFO call

Exact command (repository root; synchronous tool bound 30 seconds as well):

```sh
timeout 30s node --input-type=module <<'NODE'
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const scratch = mkdtempSync(join(tmpdir(), 'm1-fifo-diagnosis-'));
const url = pathToFileURL(join(process.cwd(), 'packages/harness/dist/index.js')).href;
console.log(JSON.stringify({scratch, executable: process.execPath, node: process.version}));
const fifo = spawnSync('/usr/bin/mkfifo', [join(scratch, 'fifo.pdf')], {timeout:1000, encoding:'utf8'});
console.log(JSON.stringify({phase:'mkfifo',status:fifo.status,signal:fifo.signal,error:fifo.error?.code ?? null,stdout:fifo.stdout,stderr:fifo.stderr}));
if (fifo.status !== 0 || fifo.error) process.exit(1);
const script = `
const started = performance.now();
console.log(JSON.stringify({phase:'startup',wallMs:Date.now(),processUptimeMs:process.uptime()*1000}));
const api = await import(${JSON.stringify(url)});
console.log(JSON.stringify({phase:'imported',elapsedMs:performance.now()-started,wallMs:Date.now()}));
if (process.argv[1] === 'read') {
  const call = performance.now();
  try {
    await api.readPdf({workspace:${JSON.stringify(scratch)},pdfPath:'fifo.pdf',pages:[1],limits:{timeoutMs:10}});
    console.log(JSON.stringify({phase:'unexpected-success'})); process.exitCode=1;
  } catch(error) {
    console.log(JSON.stringify({phase:'rejected',callMs:performance.now()-call,error:String(error),wallMs:Date.now()}));
    if (String(error) !== 'Error: PDF is not a regular file') process.exitCode=1;
  }
}
`;
const run = (mode) => {
  const wallMs=Date.now(); const start=performance.now();
  const child=spawnSync(process.execPath,['--input-type=module','--eval',script,mode],{timeout:1000,encoding:'utf8',cwd:scratch});
  console.log(JSON.stringify({mode,parentStartWallMs:wallMs,totalMs:performance.now()-start,status:child.status,signal:child.signal,error:child.error?.code ?? null,stdout:child.stdout,stderr:child.stderr}));
  if (child.status !== 0 || child.error) process.exitCode=1;
};
run('import-only');
run('read');
NODE
```

Exit **0**, exact stdout below; outer stderr empty. JSON `stdout`/`stderr`
fields preserve the exact child streams:

```jsonl
{"scratch":"/tmp/gp07NWon/ga2ZjLBL/m1-fifo-diagnosis-8Lxads","executable":"/usr/bin/node-24","node":"v24.18.0"}
{"phase":"mkfifo","status":0,"signal":null,"error":null,"stdout":"","stderr":""}
{"mode":"import-only","parentStartWallMs":1792440610576,"totalMs":219.04159700000002,"status":0,"signal":null,"error":null,"stdout":"{\"phase\":\"startup\",\"wallMs\":1792440610703,\"processUptimeMs\":115.81904499999999}\n{\"phase\":\"imported\",\"elapsedMs\":88.73043200000001,\"wallMs\":1792440610792}\n","stderr":""}
{"mode":"read","parentStartWallMs":1792440610797,"totalMs":217.380225,"status":0,"signal":null,"error":null,"stdout":"{\"phase\":\"startup\",\"wallMs\":1792440610922,\"processUptimeMs\":113.39311500000001}\n{\"phase\":\"imported\",\"elapsedMs\":83.21329499999999,\"wallMs\":1792440611005}\n{\"phase\":\"rejected\",\"callMs\":3.2259990000000016,\"error\":\"Error: PDF is not a regular file\",\"wallMs\":1792440611008}\n","stderr":""}
```

Observed parent-launch-to-first-marker wall times: **127 ms** (import-only),
**125 ms** (read); process uptime at marker: **115.819045 / 113.393115 ms**.
Marker-to-import-complete: **88.730432 / 83.213295 ms**, including marker output
and dynamic import overhead. Whole-process times: **219.041597 / 217.380225 ms**.
The public FIFO call rejected in **3.225999 ms** with the exact expected error.
No FIFO writer was started. These timings show pre-call overhead dominates these
isolated observations, not that it exceeded 1000 ms in the original failure.
Dynamic import deliberately permits a pre-import marker; it loads the same public
module graph but is not an exact static-loader timing replica. No cache flushing,
load simulation, baseline comparison or statistical timing claim was attempted.

### Diagnostic 2 — one focused execution of the unchanged existing FIFO test

Exact command (no build or workspace suite; compiled source test inspected above):

```sh
timeout 30s node --input-type=module <<'NODE'
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const test = join(process.cwd(), 'packages/harness/dist/pdf.test.js');
const scratch = mkdtempSync(join(tmpdir(), 'm1-fifo-focused-'));
console.log(JSON.stringify({scratch,test}));
const start=performance.now();
const child=spawnSync(process.execPath,['--test','--test-name-pattern=rejects a FIFO without blocking the public readPdf deadline',test],{cwd:scratch,encoding:'utf8',timeout:25000});
console.log(JSON.stringify({totalMs:performance.now()-start,status:child.status,signal:child.signal,error:child.error?.code ?? null,stdout:child.stdout,stderr:child.stderr}));
process.exitCode=child.status === 0 && !child.error ? 0 : 1;
NODE
```

Exit **0**, exact stdout; outer stderr empty:

```jsonl
{"scratch":"/tmp/gp07NWon/ga2ZjLBL/m1-fifo-focused-VOUE96","test":"/home/efirvida/Desktop/dev/gentle-science/packages/harness/dist/pdf.test.js"}
{"totalMs":439.14738300000005,"status":0,"signal":null,"error":null,"stdout":"✔ rejects a FIFO without blocking the public readPdf deadline (150.38537ms)\nℹ tests 1\nℹ suites 0\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 323.285339\n","stderr":""}
```

This pass exercises the original static import, 1000 ms child bound, 10 ms PDF
limit and exact stdout/stderr/status/signal assertions. Its working directory
was fresh system temp so the test's relative `tmp/` stayed outside the worktree;
the existing test tears down its fixture. The wrapper's 25-second bound contains
the test-runner process and does not change the FIFO test's 1000 ms bound.
No source build was run because it would write outside this report-only surface.

### Disposition and smallest justified next step

**Proven:** the current public API rejected this writerless FIFO promptly; the
unchanged focused test passed once. No implementation fix or timeout increase is
justified by these observations. These are diagnostics, not a replacement for
the failed full workspace check or an automatic retry of that check.

**Unproven:** whether the original 1000 ms expiration occurred during process
startup, public static import, FIFO processing, or another phase; whether load,
a candidate change or another condition caused it. The original failure has no
phase markers supplied here. Isolated current timings cannot recover those
missing measurements or establish baseline-versus-candidate causality.

Parent/owner decision remains: accept incomplete full-workspace proof explicitly,
or authorize a separate bounded phase-instrumented investigation under the
relevant workspace execution conditions. Do not silently widen a timeout,
attribute the failure to environment, or claim workspace GREEN. If additional
diagnosis is chosen, capture startup/import-complete/call-start/rejection markers
and parent elapsed time for the failing condition before proposing any fix.
No further command, source edit or workspace rerun is authorized by this report.

Test-first exception: investigation/report only; no changed behavior to RED/GREEN.
Preservation evidence is the one unchanged FIFO test pass, not broader regression
coverage. Fresh runtime-owned `os.tmpdir()` scratch retained for parent cleanup:
`/tmp/gp07NWon/ga2ZjLBL/m1-fifo-diagnosis-8Lxads` (FIFO),
`/tmp/gp07NWon/ga2ZjLBL/m1-fifo-focused-VOUE96` (empty fixture parent `tmp/`).
No scratch/cache was created in the repository. No deletion, commits, remote
operations, inference or unrelated writes were performed.

## One authorized workspace diagnostic — preparation only

Owner authorized one full workspace diagnostic with phase markers. Prepared
ignored project-local `tmp/m1-workspace-diagnosis/launch.mjs` and `preload.cjs`
for parent execution; **no suite, focused test, build or runtime probe was run
in preparation**. This is T3/S3 verification preparation, preserving S4 and all
prior outcomes. Latest established outcome remains the failed full workspace
FIFO child (`ETIMEDOUT`), followed by the isolated unchanged FIFO pass; original
cause and workspace acceptance remain unresolved.

Exact parent command (run once using `bash_background`):

```sh
node /home/efirvida/Desktop/dev/gentle-science/tmp/m1-workspace-diagnosis/launch.mjs
```

The launcher executes exactly `pnpm test` from the canonical repository root,
inherits streams, preserves existing environment plus diagnostic `NODE_OPTIONS`
preload, prints the retained path before/after, and exits with pnpm's code (or
same terminating signal). No retries or chained checks. Markers append to
`tmp/m1-workspace-diagnosis/phases.jsonl`; launcher-start/return delimit runs.
Nothing reads retained external scratch.

The preload synchronizes Node builtin ESM exports and wraps `spawnSync`, acting
only on this Node eval child identified by its `readPdf` import, `fifo.pdf`, call
and original rejection-output text. Other calls delegate unchanged. For the
verified original script shape and limits it adds only phase statements before
`await readPdf` and at catch entry, plus a child `--require` startup hook. Static
imports, original request, child 1000 ms timeout, PDF 10 ms timeout, encoding,
output and all test assertions stay unchanged. Parent before-spawn/after-spawn
markers include returned status, signal, error code and elapsed time; child
markers capture early preload startup, before-readPdf (after static imports)
and catch/rejection entry. Child stdout/stderr are never used for diagnostics.
If shape/limit guards fail, markers explicitly report injection skipped and the
original script/argv execute unchanged, with only parent timing and inherited
early-startup instrumentation where identifiable.

Limitations: preload propagation adds startup cost to Node descendants; target
phase logging adds synchronous append overhead within the unchanged 1000 ms
bound, and before-call overhead precedes the 10 ms PDF deadline. This is not an
uninstrumented acceptance run or baseline/candidate attribution. Early startup
means preload execution, not OS process creation; before-call includes static
imports but cannot separate individual module timings. Missing markers cannot
prove a specific stall: startup may never reach the preload, or best-effort
phase writes may fail. Catch entry precedes the original error validation and
stdout assertion, so does not itself establish the expected rejection. No
PDF internals or production/test files are modified. JSONL is append-only and
retained for parent inspection; concurrent/manual reruns are not authorized.

Test-first exception: diagnostic preparation only, expressly limited to syntax
and structural checks, not behavioral RED/GREEN. No new workspace result or
milestone closure is claimed.

## Final diagnostic and bounded acceptance

The owner authorized a full-workspace phase diagnostic. Preparation used ignored `tmp/m1-workspace-diagnosis/{launch.mjs,preload.cjs}`, not production/test edits. Initial diagnostic job2 exited1 because preload searched process.argv for --eval, preventing child hook installation. Childstatus1/no spawn error at413ms was invalid diagnostic evidence, not a repeat of the original timeout. One bounded tooling correction switched to process.execArgv.

Corrected diagnostic job3 (`node tmp/m1-workspace-diagnosis/launch.mjs`) exited0 after8s: **419/419 tests**, core45/ledger122/library154/compute13/harness49/writing36. No failing/skipped tests. FIFO phase JSONL records early startup, before-readPdf, rejection and after-spawn; public read rejection4.274ms, complete child492.034246ms, status0/signalnull/errornull, original assertions/1000ms child/10ms request limits unchanged. Logging adds overhead and this is explicitly an instrumented workspace pass, not an uninstrumented rerun. Original failure had no markers, so its cause remains unproven.

Exact retained logs: `/tmp/gp07NWon/gentle-jobs-quJvPg/job-2.log` (invalid tooling run), `/tmp/gp07NWon/gentle-jobs-quJvPg/job-3.log` (corrected successful workspace run), and append-only `tmp/m1-workspace-diagnosis/phases.jsonl`. Historical job1 failure is not overwritten. Parent separately ran typecheck/lint/diff-check with exit0; no code changed afterward except ignored instrumentation and evidence documents. RDD was off; no native review or provider consent bypassed.

This closes the bounded architecture-aligned M1 correction/verification work, not all stale issue criteria or production readiness. Issue alignment above remains a historical snapshot; no GitHub milestone/issues were mutated. All missing broader guarantees remain disclosed. Runtime slice a454e94 is independently reviewable against9d6fd4d; do not review accumulated M0 branch changes as one candidate.
