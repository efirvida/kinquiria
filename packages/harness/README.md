# @kinquiria/harness

A research orchestrator for Pi, with bounded PDF-to-draft services, fresh-context delegation and blind review panels. Research records remain portable and decoupled from Pi sessions. The standalone extraction service also accepts an injected model function. Delegation integration is deterministically tested and has [partial live E2E evidence](../../experiments/orchestrator-e2e/README.md), **not live acceptance**: loading and code-subject handoff passed; panel/judge and live thinking audit remain unverified.

## Delegation installation and configuration

Build workspace packages before loading the harness. Install the pinned runtime as a **separate Pi package**, not as a vendored dependency:

```sh
pi install npm:pi-subagents@0.82.1
```

In Pi settings, filter that package's model-facing instructional resources, then load this package after it:

```json
{
  "packages": [
    { "source": "npm:pi-subagents@0.82.1", "skills": [], "prompts": [] },
    "/absolute/path/to/packages/harness"
  ],
  "subagents": { "maxThinking": "medium" }
}
```

The optional pinned peer declares compatibility without installing it into this repository. Do not fork, vendor or patch pi-subagents or gentle-pi. gentle-pi is **never** a dependency and is never loaded into the research process. The adapter alone speaks the native runtime protocol and hides its tools and notification instructions from the orchestrator model. Without a loaded peer, runtime delegation returns blocked with the install command.

| Configuration | Default | Meaning |
| --- | --- | --- |
| `GS_MAX_THINKING` | `medium` | `low`, `medium` or `high`; launch thinking is capped, and child raises cannot exceed it. Invalid values refuse delegation. Keep the peer's `subagents.maxThinking` at the same ceiling. |
| `GS_GENTLE_PI` | unset | Absolute installed gentle-pi extension/package path for `code_delegate`'s separate `pi -e` process; absence refuses code delegation. |
| `GS_CODE_MODEL` | `nan/glm5.3-flash` | Explicit model for the separate code subprocess, without a thinking suffix. |
| `GS_CODE_THINKING` | `low` | Explicit code subprocess thinking, capped by `GS_MAX_THINKING`; invalid levels refuse before spawn. |
| `GS_SESSION_KIND` | unset | `code` makes the session a code session: the orchestrator gets a short code-mode prompt, never writes code and delegates it to gentle-pi with `code_delegate` (ADR-0013 decision 17). |
| `code_delegate.timeoutMs` | 180000 | Per-call deadline, 1–600000 ms; timeout kills the spawned process group on POSIX. |

Always-visible tools (not capability search):

| Tool | Input and result |
| --- | --- |
| `delegate` | `posture` scout/reader/analyst/writer/verifier/critic, self-contained `brief`, `thinking` low/medium/high, boolean `background`, optional `model` (in the application, the one of Settings); validated report or run id. Every launch is fresh. |
| `delegate_wait` | `runId`; report, pending state or child's question and request id. For a paused panel, wait on its returned `panelId` after answering the child. |
| `delegate_reply` | `runId`, `requestId`, `message`; answers only that pending owned child question. |
| `review_panel` | verifier/critic `posture`, `brief`, `subjects` revision refs, 2–5 `models` (in the application, the reviewers of Settings); parallel blind reviews saved to files, then judge's comparison and paths, bounded to 6000 bytes on completion (roughly 1.5k tokens). Never pass author rationale or parent transcript. |
| `code_delegate` | `repo`, `researchDir`, `brief`, optional `timeoutMs` and `grounding` (`ledgerRoot`, `libraryRoot`, `notesDir`, `proposalsRoot`, relative to `researchDir`). The gentle-pi process also loads the read-only grounding pack (`extensions/grounding.js`: `workspace_search`, `workspace_read`, `library_retrieve`, `ledger_lineage`, `ledger_findings`, `discovery_search`, plus `propose_change`), bound to the research directory, and a grounding brief appended to its system prompt: take equations, parameters and methods from the sources, cite the source and locator, and say "not found in the project's sources" instead of guessing; separate gentle-pi subprocess; exit code, timeout flag, handoff path and changed paths. Canonical git root must be separate from research, neither inside it nor containing it. Changed paths include pre-existing dirty/untracked files and are not authorship proof. A returned handoff path is a requested output, not proof that a failing child wrote it. |
| `ledger_record_checks` | `workspace`, `ledgerRoot`, 1–160 `checks`; one person-confirmation dialog for the entire batch, then the existing atomic ledger transaction API. No UI/decline means no write. Reviews stay separate. |

Child reports use the peer's native structured-output channel, followed by strict posture validation. The current generic object schema does not guarantee posture conformance; invalid reports remain failures, not silently repaired data. The child thinking configuration is a unique standalone `GS_CHILD_CONFIG` line inside the native task envelope, which may prepend output instructions.

Children have least-privilege tool lists and do not delegate. Only reader/analyst/writer/verifier/critic load `raise_thinking`; the tool requires a reason and appends our audit, collected into report `thinkingRaised`. Runtime launch metadata and child assertions are not escalation evidence. These permissions are not an OS sandbox.

`/draft` uses writer → blind fidelity panel → judge → person; `/audit-claim` reviews one revision → judge → confirmed checks; `/lit-review` delegates domain work. See [agents](docs/agents.md) and [prompts](docs/prompts.md).

**Original deterministic implementation unit:** actual child launches, model-family separation, supervisor interaction, audit collection across detached processes, integrated writing flows, gentle subprocess/receipt lifecycle, and interactive confirmation were not observed then. The subsequent [E2E experiment](../../experiments/orchestrator-e2e/README.md) observed child launches and a successful code subprocess, but failed to complete the blind panel and live thinking audit; it also exceeded its token budget. It is not acceptance of the full integration. Tests use fakes and local ledger fixtures, without model calls or credentials. In-memory run ownership and panel continuations do not survive reload/resume; temporary report/audit files remain in private system-temp directories for handoff and need operator retention/cleanup. The earlier [runtime spike](../../experiments/agent-runtime-spike/README.md) is not acceptance of this integration.

## Status and sequence

**PDF service and Pi tools implemented; one bounded live extraction and development blind assessment are retained.** Successor [m0-live-2](../../experiments/m0-extraction-2/README.md) exited 0 with 14 stored drafts/checks and unchanged admitted state. Both existing judges returned 14/14 `supported` (28/28 outputs, agreement 14/14, disagreement 0/14); [semantic-results.json](../../experiments/m0-extraction-2/review/semantic-results.json) pins packet/responses and records exposure. Both saw the same packet; runtime-model independence is unproven and rationales are similar. This is not human truth, independent scientific validation or production acceptance. Mechanical outcomes remain 8 pass, 0 fail, 6 inconclusive: all six report resolved addresses but quotes found nowhere, not evidence of absence. No retry, promotion or reclassification occurred during closeout.

The successor `result.json` remains an immutable capture-time snapshot with `semanticSupport: not_run`; later semantic judgments are separate linked evidence. The original [m0-live-1](../../experiments/m0-extraction/README.md) timeout after 150 seconds without output/tools and its zero-claim result remain historical, not the current proof status. A separately authorized EOF fix and new frozen case enabled the successor; no backend substitution is claimed. The service reuses ADR-0001 scoped checks, ADR-0006 structural locators, and ledger `DraftClaims.stage`. Native Poppler tests exercise actual local extraction; injected-model/registration tests remain mocked and are not themselves live inference evidence.

## Pi tools

Build the workspace packages before loading this local package. The `pi.extensions` manifest registers `evidence_extract_claims` and `evidence_verify_locator`; neither installs or imports another Pi SDK. The host accepts their plain JSON schemas.

| Tool | Explicit arguments and effects |
| --- | --- |
| `evidence_extract_claims` | `workspace`, `ledgerRoot`, `pdfPath`, `pages`, `source: {kind: "source", id, revision}`, `requestId`; optional `expectedAssetId`, `restage`, `timeoutMs` (1–25000). Calls `ctx.modelRegistry.streamSimple(ctx.model, ...)` using host credentials, sends only selected page fragments, then delegates strict JSON parsing/checks/draft storage to the service. No configured model → error, never a fallback provider. |
| `evidence_verify_locator` | `workspace`, `pdfPath`, `pages`, `source`, `requestId`, `locator`; optional `timeoutMs`. Local mechanical check only, no provider or writes. The supplied source is context, **not a certification that its revision is current**. It checks the locator's actual asset hash against local bytes. |

### Sandboxed local Runs (#187)

Discover `compute.execute` with `capability_search` and describe it to activate `compute_execute`. The tool requires `workspace`, a dedicated workspace-relative `runsRoot`, `command`, and `wallSeconds` (greater than zero, at most 600). Optional `reads` and `writes` name existing regular files inside the workspace, at most 64 MiB each; pre-create an empty output file before granting it. Optional `networkHosts` lists explicit hostnames, optionally with ports; omitted means **network off**. Wildcards and secret injection are not supported. Run records themselves cannot be granted to the command.

An interactive person confirms the exact command, paths, hosts and timeout for **each** invocation. Declining or running without a person changes nothing. Linux requires bubblewrap, socat, ripgrep and the runtime's seccomp helpers; missing dependencies, dependency warnings or sandbox setup failures never fall back to host execution. Other platforms currently refuse. The adapter serializes the runtime's global configuration across its instances and kills the process group on timeout or excessive output.

Runs are saved through the existing compute grant/service/store path, including failed attempts after submission. A Run retains the exact shell command hash, input file hashes, output file hashes (or an explicit capture limitation), stdout/stderr and exit code. Logs are capped at 1 MiB combined. Its `envDigest` hashes the captured platform, architecture, kernel, Node version, sandbox version, shell bytes and fixed child environment. This is **not** a lockfile or a complete scientific environment snapshot; it does not establish reproduction. Runs remain local readable records, not automatically admitted ledger entities; execution reproduction is still a separate revision-bound check.

The read-only toolchain baseline is `/usr`, `/bin`, `/lib`, `/lib64`, the dynamic-loader cache, CA certificates and sandbox seccomp helpers. There is no implicit workspace or home read grant and no inherited child credentials. Writable files are also readable. These boundaries apply to `compute_execute`, **not** to Pi's other built-in tools or delegated code processes, which this unit does not replace. Local execution is synchronous and timeout-bounded; it does not offer a resumable background process or in-flight cancellation tool.

### Lazy exposure (#28)

The two tools above are registered but **not declared to the model at startup** (`defaultActive: false`). `extensions/capabilities.js` declares `capability_search` (lists namespaces, or capabilities by `namespace`/`query`) and `capability_describe`, which returns a capability's manifest and parameter schema and activates its tool with `pi.setActiveTools`. Manifests live in `src/manifests.ts`; adding a capability means adding an entry there. Observed on Pi 1.4.0 without a model: 749 declared bytes at startup instead of 2762, constant as capabilities are added. Token cost and a model actually calling `capability_describe` are not measured. Details: [odd/tasks/capability-registry.md](../../odd/tasks/capability-registry.md).

Tool and active-turn cancellation plus a ≤25-second deadline reach both the service and nested model. Host `executionMode: "sequential"` serializes these calls with other tools in that session; it is **not a cross-session/process lock**. External concurrent writers remain unsupported. Provider error text is not echoed because it can contain sensitive request configuration. Nested usage is returned for host accounting.

Extraction provenance (provider/model ID, request/source/pages, output/token/candidate caps, timeout and PDF limits) is retained in tool-result `details`, which Pi persists in its session transcript. It contains no keys, headers or endpoint configuration. These are requested bounds, not a claim that every provider honors identical sampling/token semantics. Provenance is not added to portable draft JSON; retain/export the session result alongside drafts when needed. `--no-session` deliberately disables that persistent provenance route. Mechanical results stay in the drafts, independently of the session.

### One real extraction after freezing the case

Freeze the PDF hash, admitted source revision, pages, request ID and budgets **before** running this command. From the repository root, with workspace packages already built, substitute only those frozen values in the prompt:

```sh
<npm global>/gentle-pi/node_modules/@earendil-works/pi-coding-agent/dist/cli.js \
  --offline --no-approve --no-extensions --extension ./packages/harness \
  --no-mcp --no-skills --no-prompt-templates --no-context-files \
  --tools evidence_extract_claims --mode json \
  'Call evidence_extract_claims exactly once with {"workspace":"/absolute/frozen-case","ledgerRoot":"research","pdfPath":"paper.pdf","pages":[1],"source":{"kind":"source","id":"S-1","revision":"FROZEN_SOURCE_REVISION"},"expectedAssetId":"sha256:FROZEN_PDF_HASH","requestId":"frozen-case-1","timeoutMs":25000}. Do not retry or restage. Report the result without a scientific verdict.'
```

This uses the configured default model; optionally select the frozen model with `--model provider/id`. The same Pi agent directory must be selected via `PI_CODING_AGENT_DIR` if your configured host uses a nondefault directory. Authenticate beforehand through Pi `/login`, or provide the selected provider's documented environment variable (for example `OPENAI_API_KEY`); never put credentials in the prompt/CLI arguments. `--offline` disables automatic catalog activity, **not** the authorized inference request. The outer agent still decides whether to call the tool: inspect JSON tool execution/results, record usage/errors, and do not count an assistant promise as execution. This is an invocation template, not permission to rerun the consumed case. When launching headlessly through a parent process, close the child's stdin to supply EOF. Observed live evidence and the completed T3 development assessment are retained in [m0-live-2](../../experiments/m0-extraction-2/README.md); all registration tests remain **MOCK**.

## PDF-to-draft quick path

1. Admit a source through the existing ledger workflow. Supply its current byte revision, a PDF path, selected pages, and an existing ledger root, all inside the caller workspace.
2. Call `extractPdfClaims` with an authorized host-owned `model(input, signal)` returning JSON text. The model receives **only selected page text**, an output budget and the schema instruction, never paths, unselected text or credentials.
3. Inspect returned `ClaimDraft` records and their optional `locatorCheck` in `claims/draft/`. **Nothing is promoted:** no admitted claims, checks, evidence links, events or transactions are appended.

```ts
import { extractPdfClaims } from "@kinquiria/harness";

const drafts = await extractPdfClaims({
  workspace: "/project", ledgerRoot: "research", pdfPath: "papers/paper.pdf",
  pages: [2, 3], source: { kind: "source", id: "S-1", revision: currentByteHash },
  runId: "reading-1", model: authorizedHostExtraction, signal,
});
```

The injected function returns exactly `{"candidates":[{"text":"claim", "page":2, "quote":"exact quotation", "relation":"supports"}]}`. Only `supports`, `refutes`, and `mentions` are accepted. No extra keys, paths, commands, markdown fences or nonselected page numbers are allowed. Empty candidate arrays are valid. Every candidate is schema-validated before any draft is saved; malformed output rejects the whole payload without partial drafts or admission. Structurally valid candidates are retained even when mechanical checks fail or are inconclusive.

| Boundary | Behavior |
| --- | --- |
| Input | Regular local PDF files only; nonregular inputs (including FIFOs) reject before open. Nonblocking, no-follow open and descriptor validation retain that boundary. PDF ≤20 MiB; ≤100 local pages; 1–10 unique selected pages; ≤2 MiB local text; ≤64 KiB selected text |
| Model output | ≤64 KiB UTF-8 JSON, ≤20 candidates, nonempty claim/quote ≤4000 characters each |
| Execution | Trusted installed `/usr/bin/pdfinfo` and `/usr/bin/pdftotext`; fixed argv, stdin PDF snapshot, no shell; bounded buffers, SIGKILL deadlines and cancellation |
| Time | Native extraction ≤10 seconds overall; service ≤25 seconds overall. Callers may lower caps, never raise them |
| Containment | PDF and ledger paths must stay in the workspace; symlink components/subtrees and escaping journal change paths are rejected before subprocess/model/staging. Existing ledger traversal ≤10,000 entries, each prepare journal ≤2 MiB |
| Pins | Actual PDF SHA-256 in locator and check asset input; admitted source byte revision and exact draft evidence revision in check pins. Optional `expectedAssetId` rejects mismatched PDF bytes before model use |
| Mechanics | Generated locators are RFC3778 `page=N` plus exact quote. NFKC/whitespace-normalized page match → pass; quote elsewhere locally → fail; nowhere → inconclusive. No semantic verdict follows |
| Existing locators | `checkPdfLocator` rejects invalid structures; unsupported regions, positions, multiple fragments/quotes or prefix/suffix semantics are explicitly inconclusive, never silently page-only passes |
| Restaging | Host `runId` determines candidate IDs by ordinal. Collisions reject unless `restage: true`; that replaces corresponding drafts and checks, not unrelated trailing drafts. Admitted identities cannot be restaged |

`readPdf` retains all bounded page text **locally** to detect misplacement; only `selected` goes to the model. The PDF is read as a bounded byte snapshot and hashed, then rehashed after the provider returns. Source revision/integrity and path containment are checked again before staging. This is not a general sandbox or concurrent-writer guarantee: externally racing filesystem edits remain unsupported. Draft saves use the existing ledger boundary, not an atomic batch; cancellation/I/O errors during staging can leave inspectable partial drafts, never partial admission.

`DraftClaims.stage(claim, evidence, checkFactory?)` preserves the old two-argument behavior. The optional factory receives the stage-generated pins and must return a valid matching locator-validity check before the draft is saved. Ordinary restaging drops the old recorded check. Existing explicit `promote` remains separate and retains all its checks: an asset hash input here is not automatic asset admission and cannot bypass promotion's current-input requirement.

The shared roadmap is **M0a guarantee contract; M0b dogfood falsification; M1 identity/idempotence + durable integrity; M2 imports/resolution/graph queries, native tables and bounded formula extraction; M3 one calibrated chart-to-table/local-analysis chain; M4 handoff/reuse; M5 demand-driven extensions + remote compute; M6 traceable writing**. Each milestone has run once (see the Roadmap in the root `README.md`); the bounded M0 real-model case and packet-only semantic assessment are now retained separately from deterministic tests. Production human-reference, representative reliability and manual/system utility evaluation remain outstanding.

Bibliographic prompts and scout/verifier postures are planned for M2, including one native-table and one bounded formula-to-LaTeX case; calibrated chart digitization, local computation and method review for M3; portable handoff for M4; additional domain assets/extraction backends/remote providers only on demonstrated demand at M5; traceable writing at M6. Broad connectors, specialized viewers, multi-backend execution, sophisticated memory/vector search and simultaneous collaboration are deferred.

## Extraction and ingestion boundaries

Follow [ADR-0004](../../docs/decisions/0004-local-first-scientific-extraction.md): original structured data → geometric heuristics → local OCR/specialist ML → bounded human help → authorized cropped generalist vision. MarkItDown is an optional local Python process/API candidate, not a proven Docling replacement or scientific locator/table authority. Keep the file/stream boundary narrow and dependencies optional; network, plugins and cloud modes need explicit minimal grants. Candidate code/weight licenses and dependencies require evaluation, not a blanket MIT assumption.

Preserve original asset/version/hash, locators and tool/model/settings provenance. Native tables retain raw cells, typed values, headers/spans/units; charts retain estimated points, calibration, axes/scales/series and uncertainty. Equations prefer version-matched TeX/MathML/JATS, otherwise cropped local mathematical OCR such as pix2tex, with raw/normalized LaTeX and symbol context separate. Sandboxed rendering allows no arbitrary TeX shell/network access; rendering success is neither transcription fidelity nor mathematical validity, and SymPy is not compulsory. Record actual CPU/GPU/time, human and monetary costs; local inference may be nondeterministic and is not free compute.

All bibliographic entry paths must use [ADR-0005](../../docs/decisions/0005-canonical-bibliographic-ingestion.md)'s common normalizer/resolver before canonical admission. Harness prompts cannot bypass pending conflicts or silently merge fuzzy matches. Stable internal IDs, not citekeys, anchor canonical records. Reimports preserve original mentions without increasing canonical Sources/authorships/citation edges. CitationEdges, EvidenceLinks and collections remain separate. Query derived SQLite over portable JSON/JSONL records/history; YAML config is not another editable authority, and federation grants no writes. These are prospective contracts, not enforcement provided today.

## Postures, not job titles

Delegate by task kind (ADR-0012), not estimated difficulty: posture tasks go to their posture. The orchestrator handles conversation, planning, synthesis, direct ledger queries and tasks no posture covers. Panels are on demand for important claims and final writing, not every answer. Separation is a precaution, not proof of independent judgment.

| Posture | Intended charter |
| --- | --- |
| `scout` | Bounded read-only exploration with traceable evidence |
| `reader` | Data out of papers and files, each value with its quotation; no shell |
| `analyst` | Bounded calculations and scripts within authorized surfaces and resources |
| `verifier` | Scoped checks with recorded procedure, context/exposure and limitations |
| `writer` | Synthesis without introducing unsupported new claims |
| `critic` | Domain methodological assessment, distinct from locator checks and reproduction |
| `judge` | Read-only comparison of panel files; maps agreement/disagreement, no verdict |

## Review and execution boundaries

Use the four dimensions **locator validity, semantic support, execution reproduction, methodological assessment**, with version-bound `pass`, `fail`, `inconclusive`, `not_run` results. No global scientific `verified` follows from mechanical success or agreement between agents. Preserve support, refutation and uncertainty; changed inputs require reassessment, not automatic falsity.

Software review by gentle is evidence about software, not scientific validity. Domain review belongs with the claim/evidence record and declared profile. Different identities or model families can share errors; retain reviewer exposure and any compromised separation.

Before execution, authorize file/network/secret/resource access and limits. Artifacts retain code actually executed, inputs/outputs, dependencies/environment, tolerances and review profile; proposed code is not an executed run. Preserve iteration alternatives and failures. Promote temporary work explicitly into durable records.

See [ADR-0001](../../docs/decisions/0001-scoped-versioned-checks.md), [ADR-0002](../../docs/decisions/0002-recoverable-portable-ledger.md) and the [M0 protocol](../../odd/tasks/srh-m0-spike.md). The orchestration integration and its deterministic tests are described below; this is not live acceptance evidence.

## Settings name tasks, not agents

Model and thinking settings are named by the kind of work, never by an internal agent: the person configures *code*, not gentle-pi (ADR-0013 decision 17). Today the code task is set with `GS_CODE_MODEL` and `GS_CODE_THINKING`. The workbench's settings will name the remaining tasks the same way (literature search, extraction, writing, verification, method review, comparison of reviews), and the mapping from task to posture stays internal.

