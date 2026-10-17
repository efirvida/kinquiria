# Handoff — M0 corrections and multi-article round 2

Paused at the user's explicit request: "escribe un handoff para esta sesion continuarla en otro momento".
Repository: `/home/efirvida/Desktop/dev/gentle-science`. Branch: `docs/preimplementation-design-review`.

## Resume here

Read Engram context, search project memory for `odd/m0-dogfood/tasks`, read the full observation, then reconcile `odd/tasks/m0-dogfood.md` and this handoff with Git. The visible todo had T7 done, T8 in progress, T9–T12 pending. The durable tracker still says T8 pending: no T8 source changes have been made. Resume T8, not T7.

## Authorization and constraints

User's latest implementation request, verbatim:

> aplica las correcciones, y puedes seleccionar varios articulos del mismo store de articulos que te di para hacer las pruebas, hazlo todo tu usando un presupuesto de maximo 5min por articulo

- Apply the proposed corrections and run several articles selected from `_tmp_/papers`; the agent handles references and reviews too. Do not ask the user to write reference judgments.
- Maximum 300 seconds per article. The recorded interpretation is whole-pipeline wall time: extraction, case drafting, checks, and blind review. No round-2 article clock has started yet. Record real start/end timestamps; do not replace wall time with zero human time or pretend an over-budget run passed.
- Work-unit commits authorized; no push or PR. No Python environment changes, cloud processing, or additional model downloads. GROBID via the existing podman image is authorized.
- PDFs and full-text derivatives stay in gitignored private directories. `_tmp_/`, `__pycache__/` and `.codegraph/` are not experiment deliverables; leave the pre-existing untracked `.codegraph/` alone.
- Agent-authored expectations are not independent human ground truth. Blind reviewers must not see references, mapping or revealing case-design notes.

## Completed state

Git was clean except untracked `.codegraph/` when paused.

- `2b40830`: first M0 results, verdict REVISE. Report: `experiments/m0-lite/results/report.md`.
- `949a6fb`: references frozen before first outputs, explicitly author expectations.
- `0e318df`: T7 complete, structural selectors per media type plus ADR-0006 amendment.

T7 changed `packages/core/src/locator.ts`, tests and ADR-0006. `FRAGMENT_SPEC` now includes PDF RFC 3778, JSON Pointer RFC 6901, CSV RFC 7111 and plain text RFC 5147. `FragmentSelector.conformsTo` uses the union; `PDF_FRAGMENT_SPEC` remains. A quote alone still is not a structural address. Evidence: RED missing export compile error, GREEN 45/45 core tests, root typecheck exit 0, Biome clean, diff check clean. Test output was filtered by shell pipelines; future checks should preserve raw exit status. T7's independent risk-tier assessment/review-mode check was not recorded, so do not claim that verification was performed.

First M0: Jeon, Lee, Lee & Bathe 2015, *The MITC3+ shell element in geometric nonlinear analysis*, DOI 10.1016/j.compstruc.2014.09.004. Nine cases, eleven links, 33 CheckRecords validated. ADR-0006 procedure v2 rejected 0/8 valid quoted locators, caught X1's wrong page; verbatim gate falsely rejected 5/8. Failures were hyphenation/math/subscripts/page breaks, not column order. X3 reproduced an invalid linear-beam result exactly. X4 old-revision check did not carry over. References and blind review agreed 21/24; three semantic disagreements motivated the current corrections.

## Remaining tasks

### T8 — semantic-support procedure and claim scope (next)

No edits yet. Last lookup found:
- `docs/decisions/0001-scoped-versioned-checks.md`: Decision line 12, Consequences 40, Compliance 54.
- `packages/ledger/src/index.ts`: optional `falsifiableBy` at line 43, near ClaimRecord.

Planned correction, not yet implemented:
1. Optional declared `scope` on ClaimRecord.
2. ADR-0001 amendment and an explicit reviewer procedure (suggested file `experiments/m0-lite/semantic-procedure.md`).
3. Judge every evidence relation under the same declared scope.
4. `mentions` must not conceal contradiction: report the contradiction and propose a `refutes` link rather than treating subject overlap as successful support.
5. For computed output, semantic support asks whether the output states the asserted result; physical/method validity is assessed separately. Exact reproduction is also separate.
6. `refutes` requires contradiction under the declared scope, not under a different interpretation.

### T9 — rerun affected Jeon cases X3 and X5

Preserve first-round inputs/results; freeze amended expectations before new outputs.
- E-005: passage mentions load case but contradicts claimed deflection. Previously author pass / blind fail.
- E-006: output states 37.699112; add a JSON Pointer locator into the actual run-output asset, with correct asset revision hash. Semantic support can pass under the clarified output rule while methodology fails and reproduction passes.
- E-008/E-009: declare whether '3-node' means practical mesh assembly after static condensation or interpolation formulation. The prior simultaneous support/refutation may dissolve; do not manufacture a conflict.
- Use a fresh blind reviewer with the new procedure and no access to expectations/mapping.

### T10 — freeze round-2 protocol and generalize scripts

No round-2 protocol or script generalization exists yet. Inspect scripts before deciding the smallest change.
- Candidate plan was several papers with diverse layouts (e.g. Cui 2023, MeyerForsting 2020, Shen 2005, a Camarena paper), but exact filenames, availability, article count and selection are NOT finalized. Inspect `_tmp_/papers`; exclude generated/non-paper PDFs.
- Suggested bounded per-paper cases: two real valid quoted claims, one deliberately misplaced locator, one non-entailing overstatement. Seeded sentence sampling was considered to reduce cherry-picking but is not implemented or frozen.
- Existing scripts hardcode the Jeon experiment in places, including page geometry and TEI. Generalize only as necessary, preserving first-round reproducibility.
- Set up shared infrastructure before per-article timing; record exactly what is included/excluded. Do not retroactively alter the frozen 300-second gate.

### T11 — execute round 2 within 300 seconds/article

Record real timings and report overruns honestly. No article run has started. Extraction, drafting, checks and blind review count under the recorded interpretation. Stop adding work for an article when its budget expires; retain partial evidence and report incomplete proof instead of silently continuing.

### T12 — qualified report/verdict

Separate locator validity, semantic support, reproduction, methodology and budget outcomes. Report limitations of agent-authored references and instructed (not enforced) blindness. Do not infer general scientific validity from a handful of papers. Update tracker, mirror and todo after transitions; work-unit commits, no push.

## Existing files and tools

- Tracker/spec/log: `odd/tasks/m0-dogfood.md` (S7–S8, T7–T12); original protocol: `odd/tasks/srh-m0-spike.md`.
- Experiment: `experiments/m0-lite/{asset.json,references.json,cases/,extraction/,results/,review/,scripts/}`.
- Scripts: `extract.py`, `author_locators.py`, `render_cases.py`, `check_locators.py`, `x3_linear_tip.py`, `decide.mjs`, `contiguity.py`.
- `check_locators.py` emits observations; `decide.mjs` imports compiled core and calls `decideLocatorValidity` and `validateCheck`. Inspect build scripts rather than assuming typecheck always rebuilds dist.
- Original blind review task `mv9zvrif-1-5gzu` finished; raw judgments in `review/blind-output.json`, files-read in `review/blind-files-read.txt`. Do not relaunch it as pending work.
- Original/v2 PDF: `private/paper.pdf`, `private/paper-v2.pdf`; v2 metadata-only change. Existing locator checks reused original TEI: verify/prove unchanged relevant content or re-extract before claiming independent v2 extraction.
- GROBID image: `docker.io/grobid/grobid:0.9.1-crf`, digest `sha256:eb306e6d494f6f7e89b35bbaf3b4925afd58c6a5638c775f2a1c35bfd3c5db0d`.

## Process cautions

- Respect mandatory high-risk independent verification when contracts/shared behavior are changed; native review only under the user-owned switch. Do not claim unavailable evidence.
- Existing broader regex fragment validation is syntactic only, not a resolver or media-type compatibility proof. Do not imply it locates actual JSON/CSV/text values without executing a resolver.
- Dependent edits and commands must run sequentially; prior parallel edit/test calls raced.
- Use finite synchronous checks with timeout <=30 seconds, background jobs for long/unknown checks, and retain exit codes (avoid pipelines that mask failures).
- Do not restart implementation until the user resumes; this handoff is the requested stop.
