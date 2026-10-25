# Frozen M0 live extraction case

**Live proof unavailable: the single CLI invocation timed out after 150 seconds without any JSON output or observed tool execution.** Zero candidates/checks were stored and admitted state remained unchanged. Backend-request execution cannot be established from empty output. This is a development case for S3/S6 in `odd/tasks/m0-extraction-flow.md`, not a benchmark or scientific validation. See sanitized `result.json`; private raw artifacts remain ignored.

## Parent launch — attempt already consumed

The following command was executed once from the canonical repository root. Do not rerun it or remove its exclusive attempt marker:

```sh
node experiments/m0-extraction/run-live.mjs
```

Do not run `prepare.mjs` again. It has already frozen `protocol.json` and ignored `work/frozen.json`. Preparation refuses existing work/protocol; the runner consumes an exclusive `work/attempt.json` marker before spawning the installed CLI, even if that spawn fails. No retry, restage, fallback model, extra extension, or promotion is performed by either script.

The runner invokes `process.execPath` plus the installed CLI path with the exact argument vector and prompt in `protocol.json`. Flags include `--offline --no-approve --no-extensions --extension ./packages/harness --no-mcp --no-skills --no-prompt-templates --no-context-files --tools evidence_extract_claims --mode json --model openai/gpt-6.1-sol`; `--session-dir` directs session artifacts into ignored work. `--offline` disables catalog/network housekeeping, **not** the explicitly authorized model request.

## Frozen boundaries

| Item | Decision |
| --- | --- |
| Paper | Existing `_tmp_/papers/wes-4-369-2019.pdf`; no copy created |
| Title | Native page-1 text: *A vortex-based tip/smearing correction for the actuator line*; PDF metadata title is empty |
| Identity | `S-M0-LIVE`, actual PDF-byte SHA-256, exact admitted source-byte revision |
| Selection | Page 1 only is sent by the native extraction service to the nested model; Poppler may inspect other pages locally for mechanical misplacement detection |
| Workspace | Canonical repository root; original PDF and isolated ledger remain contained there |
| Ledger | `experiments/m0-extraction/work/research`; source admitted only through `FileLedger.commitTransaction` |
| Model | Parent-supplied runtime `openai/gpt-6.1-sol`, same frozen CLI selection; nested tool-result provenance must confirm it |
| Budgets | 150,000 ms outer CLI timeout, 25,000 ms nested timeout, default PDF/extraction caps, bounded stdout/stderr capture |
| Attempts | **One CLI invocation**, no runner retry or restage; not a guarantee of exactly one backend request |

Inherited agent/provider transport retries and model tool-call multiplicity are **not strictly controlled**. No private configuration is read or changed by these scripts; the CLI inherits the environment, including an existing `PI_CODING_AGENT_DIR`. JSON-visible tool starts/results and agent/summarization retries are counted. Provider transport retries may be invisible. Multiple observed extraction calls make the evidence incomplete rather than silently selecting a favorable result. The runner does not kill a process merely for making multiple tool calls; the outer deadline still applies. A provider-registration failure is retained as missing proof; never automatically enable other extensions or substitute a model.

## Evidence and interpretation

All live artifacts remain ignored under `work/`: raw `stdout.jsonl`, `stderr.txt`, parsed `events.json`, `exit.json`, session files, isolated drafts, and sanitized `summary.json`. The terminal prints only the sanitized summary or a fixed failure message, not provider error blobs. Treat raw artifacts as private: they can contain selected paper text or sensitive provider diagnostics. Do not commit them or paste them into reports.

The runner checks the frozen protocol/PDF hash, zero pre-existing drafts, and baseline before launch; afterward it compares admitted entities, events, transaction counts, and durable ledger byte hashes. Derived index timestamps and intentional `claims/draft/` files are excluded from the byte comparison. It also compares stored drafts to the tool result. An assistant promise, exit code zero, or tool-call proposal is insufficient: execution requires correlated lifecycle evidence; successful proof additionally needs matching frozen arguments/provenance and stored results/checks. A timeout or absent provenance is missing/incomplete proof, not semantic failure. Empty returned candidates are reported as zero, not invented or discarded.

## Blind assessment — blocked by absent claims

Neither judge was invoked: no live extraction candidates exist to assess. Do not substitute the mock-model test output or handcrafted claims as real extraction evidence. The following remains the frozen evaluation procedure after a separately authorized successful live case.

Do not invoke judges during preparation. After the single live run, assess **every returned claim** against page 1 with both existing blind judges using `supported`, `refuted`, or `inconclusive`. Do not expose mechanical check outcomes or author expectations. Record exposure, disagreement, unavailable outputs, and the denominator; keep locator validity separate from semantic support. These are development judgments, not human truth or claim-level scientific validation. No minimum accuracy threshold or expected number of claims has been supplied or invented. Judge packet construction and execution remain a later parent-owned step.

## Local preparation checks

No inference is needed for these commands; run each with an outer timeout of at most 30 seconds:

```sh
node --check experiments/m0-extraction/prepare.mjs
node --check experiments/m0-extraction/run-live.mjs
node experiments/m0-extraction/prepare.mjs
git diff --check
```

The preparation command is single-use and has already been run for the retained case. No production runtime code was changed. This operational preparation has no meaningful model-free RED/GREEN extraction test; structural checks and actual native-PDF preparation are not live inference evidence.

## EOF diagnosis and separately frozen successor

The original `protocol.json`, `result.json`, `prepare.mjs`, and consumed `work/` remain unchanged. Read-only inspection of the installed Pi runtime shows that non-TTY startup awaits stdin `end` before proceeding to JSON mode. The callback-based `execFile` capture left that pipe open. A model-free subprocess that waits for EOF reproduced the timeout; the shared runner now calls `child.stdin.end()` immediately after spawn. Argument boundaries, exact stdout/stderr and exit status are regression-tested against the previous capture behavior. No timeout retry was added.

The owner selected **"Corregir y ejecutar un nuevo caso — recomendado"** (`authorize-stdin-fix-and-new-frozen-m0-case`): "Reproducir sin inferencia, corregir y verificar EOF; después hacer un nuevo intento acotado con el mismo proveedor/modelo y evaluar las claims con los jueces ciegos. Preservar el intento original." This bounded unit fixes EOF and only prepares [m0-live-2](../m0-extraction-2/README.md); it does **not** launch inference or judges. Passing the EOF regression establishes the local startup mechanism, not provider availability or live extraction success.

Model-free regression command:

```sh
node --test experiments/m0-extraction/run-live.test.mjs
```

## Key Learnings

- Source revision hashes identify admitted source bytes; PDF asset hashes identify actual PDF bytes. Neither is inferred from DOI.
- JSON mode can exit zero after an assistant error: inspect lifecycle events and stored drafts, not prose alone.
- One CLI invocation bounds operational retry by the runner, not inherited provider behavior; retain that limitation in every report.
- A noninteractive one-shot CLI can wait for EOF even when its prompt is supplied in argv. Close its stdin explicitly; JSON silence alone does not diagnose provider failure.
