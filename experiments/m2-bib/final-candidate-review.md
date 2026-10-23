# M2 final-candidate follow-up — corpus replay verified, milestone open

Candidate baseline: `81c0093f225ccb89410a5f2f1a3033d928c8f001`, followed by the uncommitted missing-title diagnostic correction described below.
This report supplements `review.md`; it does not replace historical results or declare M2 complete.

**Current outcome (2026-10-21):** full concurrent workspace suite **474/474 passed**, including FIFO and writing. Independent table CLI verification completed; its one malformed-input blocker was corrected and independently rechecked. Formula fidelity remains the open acceptance criterion; an official structured-source candidate is now confirmed, not yet converted or validated.

## Scope and authorization

The owner requested "vamos a continuar cerrando m2, ve en automatico", then "continua en automatico con todas tus recomendaciones hasta cerrar m2" and "continua".
The owner explicitly authorized scratch at `/tmp/gentle-science-m2-final-verify`, followed by one new import/reimport pair with a 120-second wall ceiling and 512 MiB additional scratch budget. Formula alternatives were authorized for read-only investigation only: no inference, installation, download, or comparator change.

## Real-corpus observations

Input: 589,564 bytes, SHA-256 `1b1c10449e1b95aac83c748f4e2d7ebc16b1285424f2d0cdba339dc6fa4c3c1f`. No private entry contents are included here.

| Execution | Observed result | Limits |
| --- | --- | --- |
| Initial isolated attempt | Build exit 0; parse 283 entries; first admission exceeded 27 seconds, exit 124; replay never started | No accepted import result; empty catalog readback is not persistence proof |
| Separately authorized 120-second execution | First admission accepted all 283 outcomes: 237 sources/versions, 868 authors/authorships, 1,251 keyword labels, 46 pending; no admission problems | Probe exit 1 after 7.636 seconds at `missingTitleCitekeyReason`; replay never started |
| Read-only diagnosis of retained state | The missing-title entry remained pending with `metadata-conflict`, exact raw/hash, alias and assertions; its container-ISBN abstention detail omitted the citekey and missing-title context | A real S3 diagnostic gap, not lost input; no new admission performed |
| Separately authorized post-fix import/reimport pair | **PASS, exit 0**, 5.015 seconds, empty stderr; 283 outcomes each attempt; first 237 sources/versions and 46 pending; second zero new canonical entities or pending identities | One new import-attempt record on reimport; no field-fidelity oracle or all-M2 claim |

Historical 233-source/50-pending totals precede earlier B1–B4 corrections. They are comparisons, not an independent semantic oracle for 237/46. Neither result proves corpus field fidelity. The historical 282-entry assertions were not changed.

Original interrupted state and subsequent failed-probe evidence remain separate under the authorized scratch. The original experiment runner was not executed: it would replace retained work/results and perform six admissions rather than the bounded pair.

## Diagnostic correction

`packages/library/src/resolve.ts` appends missing/blank-title context to early pending identifier decisions. It preserves the original reason, candidate list and abstention detail. Compatible work-identifier reuse remains a separate earlier return; no accepted fields or historical records are rewritten.

The public regression in `packages/library/src/m2-regressions.test.ts` covers container ISBN and ambiguous identifiers with absent, empty and whitespace-only titles. It checks sibling admission, exact counters, raw/hash, retained input, candidate preservation, unchanged existing sources and equivalent synthetic reimport.

Observed test-first evidence: **RED 6/6 failures → GREEN 6/6 passes**. This is synthetic regression evidence; the separately authorized real-corpus proof is recorded below.

## Verification status

- Earlier workspace test command exited **1**: core 45/45, ledger 122/122, compute 13/13 and library 209/209 passed; harness 48/49 passed. The FIFO deadline test failed with `spawnSync /usr/bin/node-24 ETIMEDOUT`. The writing suite was not reached. No full-suite retry was performed; causality is unproven.
- Separate `pnpm typecheck && pnpm lint && git diff --check` exited **0**. Lint reported four warnings and two infos; this is not a warning-free claim.
- Assessment: RDD off, `reviewDue: false`; explicit Risk item 3 requires independent verification of the shared resolver contract.
- Initial independent focused differential finished **incomplete**. Baseline and candidate builds exited 0. The first harness used invalid short fixture IDs and failed before a seed could be accepted. One harness-only ID correction was authorized; its synchronous execution hit the 30-second tool limit before reaching the candidate. No corrected observed-results file or process exit code was retained; a single subsequent inspection found no matching Node process. Partial baseline fixture directories are not approved checks. These failed attempts remain retained, not replaced by later success.
- The owner subsequently authorized **one new background execution**, with the unchanged synthetic case matrix and a 120-second wall ceiling, excluding the real corpus and formula. It completed with **exit 0**, wall **1.463 seconds**, empty stderr and stdout `{"differentialCases":50,"requestedDiagnosticDifferences":8,"unchangedCases":42,"checks":4471}`. The verifier-authored harness compared 25 fixture shapes through both `admitImport` and `admitReferences`: eight differences were exactly the requested missing-title pending diagnostic enrichment; 42 cases were unchanged. It checked outcomes/counters/errors, API stdout/stderr, candidates, raw/hash, compatible DOI/arXiv/book-ISBN reuse, no-key position context, equivalent synthetic reimport, protocol retry, canonical state and relevant library bytes. Candidate resolver source SHA-256 `48596d005283356f4c359ebfed7fe824557032c343400b4d1eede7198f1e914f` matches the current original source. This establishes bounded S3/S4 preservation evidence, not real-corpus replay or whole-milestone acceptance.
- Evidence remains under `/tmp/gentle-science-m2-final-verify/synthetic.d3L4CT`: `evidence-background-120s.json`, `observed-background-120s.json`, `background-120s.execution.json`, stdout/stderr, and the separately named script/data. The parent executed the independent verifier's harness; only output/data path names changed, not its cases or assertions. No cleanup was performed.
- **Post-fix real-corpus import/reimport passed** in a separately owner-authorized execution with a 120-second wall ceiling and 512 MiB additional scratch budget. Both attempts accounted for all 283 entries with 283 queryable retained-entry records, resolutions and aliases, 473 declared identifier assertions and 459 canonical identifier queries. The missing-title pending entry now retains its citekey/title diagnostic. Reimport reused all 237 sources and the same 46 pending identities, creating no canonical entities or pending records; only a second import-attempt record was added. Canonical/pending state and bytes, per-position targets and the input hash stayed unchanged. Each catalog reopen preserved its snapshot without writing data. All 67 named checks passed; this count labels check kinds, not the number of per-entry assertions.
- Exact sanitized post-fix snapshots are retained as `review-evidence/final-corpus-postfix.json` (SHA-256 `2e45b6313201b0976201a9d1235c3c49be1e24513284cb627c69395906009a70`) and `review-evidence/final-corpus-postfix-execution.json` (SHA-256 `70f0c5a3576fc4dafe4af96d78007a10926267f68bcffe10f94161855f76da96`). The source evidence remains in `/tmp/gentle-science-m2-final-verify/run.Ui4cgw/corpus-postfix-120s`; the earlier failed/timeout executions and historical results remain untouched. The executed candidate is the verified uncommitted correction atop `81c0093`, not that baseline commit alone.

## FIFO timeout diagnosis — read-only

The subsequent bounded diagnosis (`mvgpsezh-8-yiop`) did not execute any tests or probes. The failed assertion was the child-process error check, not a demonstrated `readPdf` deadline failure: the 1,000 ms `spawnSync` budget includes Node startup, static imports of the public harness index and the PDF call; `readPdf` creates its 10 ms timeout only after those imports. The public index imports evidence/ledger modules but no library resolver in the inspected path. `pdfBytes` rejects non-regular files before opening and additionally uses nonblocking/no-follow descriptor checks (`packages/harness/src/pdf.ts:137–150`). No relevant harness/core/ledger/runner change exists relative to the baseline. These facts do not establish baseline failure, flakiness, startup delay or the cause of this timeout.

The owner subsequently authorized exactly one instrumented isolated execution preserving the existing 1,000 ms child limit, 10 ms PDF limit, static public-index import and original output assertions. Independent verifier `mvgq4sg7-9-i3gl` executed it once: **exit 0**, child error `null`, status `0`, signal `null`, stdout `"rejected\n"`, stderr empty. The caught error was `PDF is not a regular file`. Total instrumented spawn time was **198.600 ms**: spawn-to-preload 148.307 ms, preload-to-import-completion 39.781 ms, immediately-before-readPdf-to-catch **2.201 ms**, catch-to-parent-return 8.253 ms. All five original assertions passed. Instrumentation adds synchronous marker writes and preload overhead; its earliest child marker is not process-start time.

The verifier checked 160 source/dist/package identities before and after execution and confirmed byte-identical original git status. Copy identity does not prove source-to-dist compilation freshness. No product/source changes, build, suite, corpus, formula, retry or cleanup occurred. Successful `mkfifo` exit/stdout were observed, but its stderr was not separately retained. Exact sanitized evidence is retained in `review-evidence/fifo-instrumented-isolated.json` (SHA-256 `d55f802143827ddd2b398edc72e6fcbf75627cf8d7bc3431d30b2eecb0ffd9cf`), with original scripts/phase records in `/tmp/gentle-science-m2-final-verify/fifo-instrumented.LuHaUf`.

**This isolated pass does not establish concurrent behavior or the cause of the original global-suite failure.** The owner subsequently authorized one observed original concurrent runner execution with a 120-second global ceiling. Preparation created `/tmp/gentle-science-m2-final-verify/original-concurrent.g3xEoj`, preserving source and assertions and preparing runtime-only instrumentation. Syntax validation passed, but full original/copy SHA-256 verification exceeded its explicit 25-second preparation limit (exit 124) before an identity manifest could be completed. The prepared script is **not ready and was not executed**. No suite or FIFO call ran under this authorization, and its one execution remains unconsumed. Post-copy quota was 5,627 MiB of 9,507 MiB, with 6.2 GiB filesystem free. No automatic retry, timeout migration or cleanup occurred. The owner then separately authorized a new 120-second background identity check. It completed with exit 0 after 50.366 seconds: 69,787 files compared, no unexpected differences, and only the predeclared passive report drift. This permitted the previously authorized one runner execution.

That runner execution (`job-7`) exited **1 before any test or FIFO call**. pnpm 11 attempted its default dependency-status recovery (`pnpm install`) and aborted with `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`; stderr was empty. No confirmation bypass, dependency installation or retry was performed. The run-once guard remains, and that execution allowance is consumed.

Read-only incident diagnosis proved that the byte-identical copied `.pnpm-workspace-state-v1.json` still stores seven original absolute workspace roots, not the scratch roots. pnpm looks up the relocated projects by their current absolute roots, so installed-state validation fails despite identical bytes. The precise installation-metadata predicate that selected purging was not logged; a relative `.pnpm` virtual store does not support a claim of absolute virtual-store mismatch. This tooling failure is separate from the original FIFO timeout.

A source-verified, **not applied** proposal is process-scoped `pnpm_config_verify_deps_before_run=false`: it prevents pnpm's automatic pre-script dependency check/install while preserving `pnpm test`, its original concurrency, and all test limits/assertions. This neither repairs metadata nor proves a test pass. It requires explicit owner approval for the process setting and a new bounded execution; do not set `CI=true`, bypass purge confirmation, reset the old run-once guard or install dependencies. Production changes or timeout relaxation are not justified by the observations so far.

## Authorized follow-up — 2026-10-21

The owner replied "autorizo todo lo q necesites" to the bounded suite, outstanding table verification and read-only formula proposal, then explicitly authorized inspection and deletion of the disposable project-copy path below. This follow-up did not install dependencies or execute a real extraction/model.

### Full concurrent suite

One execution in the **original workspace**, not the relocated copy:

```sh
timeout --signal=TERM --kill-after=3s 120s env pnpm_config_verify_deps_before_run=false pnpm test
```

Exit **0**, approximately 8 seconds: core 45, ledger 122, compute 13, library 209, harness 49 and writing 36 — **474/474**, no failures or skipped tests. The FIFO public test passed in 364.256421 ms. Existing concurrency, test assertions and child deadlines were unchanged; only pnpm dependency preflight was disabled for this process. This resolves current full-suite proof, not the cause of the historical timeout. The earlier proposed setting was therefore applied only in this separately authorized execution, not retroactively in the failed copy run. Exact output: `/tmp/gpkgWjr5/gentle-jobs-gBBu1g/job-1.log`.

### Scratch remediation and independent table verification

The first table-verifier launch failed before execution with write errno -122. Quota showed 9,500/9,507 MiB in use. After explicit per-path authorization, only `/tmp/gentle-science-m2-final-verify/original-concurrent.g3xEoj/project` was removed; usage fell to 5,014 MiB. No readable process reference pointed into it; protected desktop-service references could not be inspected, a disclosed non-exhaustive check. The 13 sibling evidence files retained sizes/mtimes, and corpus/synthetic/FIFO run directories remained present. This is metadata preservation, not a new content-hash certification.

Independent verifier `mvie134o-2-6lu5` then passed six existing synthetic table tests and checked CLI rejection/resource controls. B1 identified two malformed shapes producing TypeError/exit 1 instead of the documented rejection exit 2: a native text node without width, and comparison reference `[]`. Explicit validation in `experiments/m2b/table.py` now reports, respectively, `error: invalid native geometry\n` and `error: comparison inputs must be JSON objects\n`, with empty stdout and unchanged inputs/existing output. Help and README document these diagnostics.

Public regression evidence: **RED two failures → GREEN nine table tests**, full existing Python suite plus additions **36/36**. A five-case baseline/current CLI differential found only the two intended diagnostic corrections; `run` flag rejection and shared resource rejection stayed unchanged. Blocker-only independent recheck `mviedn7l-5-f1hy` passed all three new tests and repeated both original repros with exact exit/stdout/stderr and unchanged SHA-256 input/output snapshots. Parent spot check: three tests passed, exit 0. No real table attempt or comparator was rerun/changed.

The historical table **11/11** comparator pass is retained. Observed CPU/address-space/output/time controls are not a filesystem/network sandbox or general security certification; existing UID-process and direct-child/finalization limitations remain disclosed. Assessment: RDD off, native candidate unassessable due ambient untracked files; explicit Risk item 3 required independent verification, satisfied by the B1 recheck, not native review approval.

### Formula candidate — proposal only

Read-only raw publisher retrieval now confirms actual structured equation data, not just a formatted page or advertised link:

- [Official article](https://wes.copernicus.org/articles/4/369/2019/) contains MathML `M5` following `Ch1.E2`.
- [Official JATS XML](https://wes.copernicus.org/articles/4/369/2019/wes-4-369-2019.xml) was retrieved successfully. Its DOI `10.5194/wes-4-369-2019`, publication date and volume/pages match the target article metadata. Equation `M5` includes the two rows, four equalities, fractions, exponent, punctuation, `with`, and explicit nested overbrace/underbrace targets with `inviscid`/`smearing` text.

This supersedes only the earlier source-availability uncertainty. Matching metadata and observed XML structure do **not** yet prove exact compatible source-version/PDF equivalence, successful AST conversion, rendering or fidelity.

Recommended next unit: deterministic **publisher MathML → bounded AST + annotations/layout → LaTeX**, with independent frozen-reference comparison and visual corroboration against the original PDF crop. Preserve both input hashes/locators and all prior failed attempts; extractor must not read the frozen expected expression. This would be an explicitly source-assisted route, not proof that PDF-only OCR was fixed.

Prospective bounds, **not an executed allowance**: one new source-assisted case attempt; no models, installs or new dependencies; at most one official XML acquisition capped at 2 MiB, 120 s total case wall, 60 s CPU, 512 MiB conversion address space, 16 MiB outputs and 32 MiB additional disk. A renderer must first be shown to support the required annotations under the existing isolated render policy; otherwise rendering remains pending. No comparator relaxation, manual substitution or automatic retries. Acceptance of the source-assisted route and its execution budget remains the next decision.

## Remaining milestone limits

The formula retains its independently confirmed annotation-fidelity failure: an added arrow and misplaced annotation. Exact AST and render proof remain absent. An official structured-source candidate is now demonstrated, but no conversion, source-version/PDF equivalence proof or new fidelity result is claimed. Current workspace tests and bounded independent table CLI proof are complete; historical failed/unavailable executions remain recorded above.

**M2 remains open.** Do not weaken the frozen formula comparators, infer success from successful generation, or substitute the reference manually.

Risk: item 3 — shared public resolver and table CLI diagnostics; bounded independent resolver preservation differential and table B1 recheck passed. Current full-suite proof is green; formula acceptance remains unresolved. No publishing, dependency changes, new model execution or historical-result mutation was performed. Inherited M0 edits are outside this follow-up and remain untouched.
