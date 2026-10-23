# M5 — demand-driven extensions + remote compute
Objective: ARCHITECTURE.md §21.4 M5 / OQ4 / OQ9 — extend only where demand is demonstrated, with permissions, budget and provenance. Branch: `feat/m3-calibrated-figure` continued (unpushed); no push/PR/merge.

**Status (2026-10-23): closed as not activated.** See L6. Nothing below is withdrawn; M5 is closed without a remote provider because its activation conditions are not met.

## Specs

- **S1** — Owner: "continuamos con m5", then "todos" to the three proposed fronts: (1) local formula backend for the M2b failure, (2) remote-compute contract tested against a simulated backend, (3) a further real case from the owner.
- **S2** — Remote compute: Run submitted only inside an explicit Grant (operations, cost, wall-time, read paths, network, secret names, expiry); policy refusal is a recorded `blocked` Run, not an exception; Run persisted with external handle, recoverable by a new process; no blocking poll; terminal states immutable; unknown handle ⇒ `failed(handle_unknown)`, never `done`; grant expiry cancels remotely; interrupted submit ⇒ `failed(submit_interrupted)`.
- **S3** — Boundary: no real remote destination, credential or session is authorized; nothing remote was contacted. Only `SimulatedBackend` exists.
- **S5** — Owner: "sihaz lo q entiendas" to the proposal: UniMERNet base, pinned revision, ≤3 GiB download, ≤6 GiB disk, one CPU inference, no network during inference. Downloaded 1,302,913,570 bytes; no other network use.
- **S4** — Front 3: owner said the cases in `_tmp_/papers/` are all theirs and I may choose. Demand must still be observed, not assumed.

## Tasks

- **T1** | S2,S3 | parent, test-first | done — `packages/compute`: RED (missing module) → GREEN 12/12; `pnpm test` exit 0 (core 45, compute 12, ledger 77, library 154), typecheck 0, biome clean (pre-existing warning only)
- **T2** | S1 front 1 | done as documented partial — owner "sihaz lo q entiendas" authorized one UniMERNet base probe (≤3 GiB download, ≤6 GiB disk, one CPU inference). One inference exit 0; frozen comparator 5/6 exact, terminal punctuation fails ⇒ overall fail; reference possibly defective (no comma in crop), NOT corrected. Python unittest 21/21
- **T3** | S1 front 3 | done — owner: cases may be chosen from `_tmp_/papers/`, all are theirs. Survey: no OCR demand (52 PDFs, 2,187 pages, no scans); the one unreadable format is a `.pptx` ⇒ stdlib extractor, 8/8 tests, LibreOffice corroboration 13/13 slides, table 24/24 cells vs render

## Log

- **L1** — T1 done. Limits: simulated backend only; reconciliation against a real provider's semantics (queue loss, partial outputs, billing lag) untested; Run is not yet linked to the ledger `run` entity or to `buildHandoff`; ids are count-based (single writer assumed); cost units are abstract; secret *values* are never handled here, only names; agent-authored tests, no independent verifier.
- **L2** — T2 done. `experiments/m2b/{formula_unimernet_base,formula_compare_base,test_formula_compare_base}.py`, `unimernet-base-probe.md`, results JSON. Limits: comparator written after seeing output; second attempt on the same crop after a recorded failure (replication of one crop, not a general result); no independent verifier; render/validity not_run. Next product decision: whether to version a corrected reference (owner).
- **L3** — Owner "si haz lo q entiendas": `reference-v2.json` created (v1 untouched, sha eb818ff0…), only `terminal_punctuation[0]` `","`→`""` with before/after/author/reason/caveat. Comparator `--reference-v2`: v1 fail (5/6), v2 pass (6/6). Outcome-aware agent correction, no independent review; render/validity still not_run.
- **L4** — Run↔ledger link (owner "si"): `buildHandoff` now has `runs.{active,failed}` (active = queued/running with handle, failed = failed/blocked/cancelled with reason; done runs are results, not pending) and Markdown section; `toRunEntity` in compute emits a ledger `run` entity file (hash matches `revisionHash`, secret names only). RED (missing `runs`) → GREEN; ledger 78, compute 13, all suites exit 0, typecheck 0, biome clean. Limit: compute does not commit the entity itself and the handoff shows the last state committed, which may lag the backend.
- **L5** — Front 3 closed. `experiments/m5-pptx/` (extractor, tests, README, results). Remote-compute demand is NOT demonstrated: no real long job was identified and no remote destination is authorized; `packages/compute` stays validated only against the simulated backend. Picture/plot digitization of the deck's 23 images is future M3-path work, not done. Agent-authored, no independent verifier.
- **L6 — Closed as not activated (2026-10-23).** Owner handoff (`odd/handoff-system-ready.md`, front 1): close M5 as "not activated", do not implement Slurm.
  - **No demand.** L5 found no real long job, and no remote destination, credential or session is authorized. A Slurm or other remote provider would be built for a need nobody has shown.
  - **Gate order.** ADR-0003 allows broader extensions and remote execution only after demonstrated demand and after the preceding reuse gate. That gate is M4's human reuse test (#58), which is still open.
  - **What stays.** `packages/compute` (simulated backend, Run↔ledger link) and the PPTX extractor remain as delivered and tested. They are not evidence of remote-compute value.
  - **Reopen when** a real job exceeds local resources and the owner authorizes a destination, operation, credential and budget, and #58 has passed.
  - #35 (Slurm provider) is labelled `status:deferred` with a pointer here.
