# M5 — demand-driven extensions + remote compute
Objective: ARCHITECTURE.md §21.4 M5 / OQ4 / OQ9 — extend only where demand is demonstrated, with permissions, budget and provenance. Branch: `feat/m3-calibrated-figure` continued (unpushed); no push/PR/merge.

## Specs

- **S1** — Owner: "continuamos con m5", then "todos" to the three proposed fronts: (1) local formula backend for the M2b failure, (2) remote-compute contract tested against a simulated backend, (3) a further real case from the owner.
- **S2** — Remote compute: Run submitted only inside an explicit Grant (operations, cost, wall-time, read paths, network, secret names, expiry); policy refusal is a recorded `blocked` Run, not an exception; Run persisted with external handle, recoverable by a new process; no blocking poll; terminal states immutable; unknown handle ⇒ `failed(handle_unknown)`, never `done`; grant expiry cancels remotely; interrupted submit ⇒ `failed(submit_interrupted)`.
- **S3** — Boundary: no real remote destination, credential or session is authorized; nothing remote was contacted. Only `SimulatedBackend` exists.
- **S4** — Front 3 has no concrete case yet; demand is not demonstrated, so nothing is built for it.

## Tasks

- **T1** | S2,S3 | parent, test-first | done — `packages/compute`: RED (missing module) → GREEN 12/12; `pnpm test` exit 0 (core 45, compute 12, ledger 77, library 154), typecheck 0, biome clean (pre-existing warning only)
- **T2** | S1 front 1 | open — formula backend; requires checking what is installable/authorized offline
- **T3** | S1 front 3 | blocked — waits for a concrete owner case

## Log

- **L1** — T1 done. Limits: simulated backend only; reconciliation against a real provider's semantics (queue loss, partial outputs, billing lag) untested; Run is not yet linked to the ledger `run` entity or to `buildHandoff`; ids are count-based (single writer assumed); cost units are abstract; secret *values* are never handled here, only names; agent-authored tests, no independent verifier.
