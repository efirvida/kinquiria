# M3 calibrated-figure corrections
Objective: reproduce and correct M3 evaluation/record defects against current ARCHITECTURE.md §10.7.3/§10.7.5/§21.5; ledger integration (#34 remainder) stays open.
Branch: `feat/m3-review-corrections`, baseline `b882cdd406de1be729c17fb81758e2e7f702227e`; local work-unit commits only, no publishing. Forecast: 200–400 authored lines, single slice. Checks: Python unittest RED/GREEN (`experiments/m3`), differential (digitizer CSV byte-identical to the original run), bit-exact rerun, m2b suite.

## Specs

- **S1 — Authorized milestone.** User: "vamos con M3" (after M2 correction pass closed). Owner authorized read-only `gh issue list/view`; selected "1–5 solo experimento (recomendado)": correct evaluation/record in `experiments/m3` test-first, new separate run; #34 (ledger, `estimated: true`) stays open. No push, PR, merge, GitHub mutation, new dependencies or downloads.
- **S2 — No fabricated observation.** A series value at a level outside its detected range (widened by the bracketing point's u_x) is `not_observed`, never a clamped/extrapolated number. A comparator cell without an observation is `inconclusive`, not pass and not a numeric fail.
- **S3 — Frozen levels only.** Cross-check levels come from the frozen reference (design = `design_pct`; extreme = last vector-truth vertex, per `extreme_rule`), never from digitizer output.
- **S4 — Uncertainty per point and propagated.** Interpolated value uncertainty from the bracketing points (declared conservative linear bound: (1−t)·u0 + t·u1 + |slope|·max(u_x0,u_x1)); deviation uncertainty propagated (declared linear bound 100·(u_b/|s| + |b|·u_s/s²)). Table 6 tolerance uses the cell's own uncertainty.
- **S5 — Exact record.** run.json records input hashes (PDF, reference.json), hashes of every executed code file, environment (Python, numpy, scipy, PIL, pdftoppm, platform), and grants with their enforcement scope. Write grant enforced (out dir must be under `experiments/m3/results`); in-process network denied; pdftoppm subprocess not sandboxed (disclosed).
- **S6 — Immutable history, unchanged thresholds.** S5 thresholds of `m3-calibrated-figure.md` unchanged; `results/run`, `results/invalid` untouched; digitizer untouched (CSV must stay byte-identical, sha256 `0bd2cc7a…`). New runs under `results/run-corrected`, `results/invalid-corrected`. Agent-authored code and references; no human validation claimed.

## Tasks

- **T1** | S2–S4 | parent, test-first | pending — pure evaluation module with tests (RED then GREEN).
- **T2** | S5,S6 | parent | pending — runner record/grants; corrected valid + invalid runs; differential and bit-exact rerun.
- **T3** | S1–S6 | parent + checks | pending — docs (README, roadmap row), suites, local commits.

## Log

- **L1** — Reproduced against `results/run/run.json`: extreme level 202.355 % = max detected beam x (not frozen 202.558 %); shell at that level 2.308 = `np.interp` clamp of last detected shell point (200 %); tolerance `uy = series["beam"][0]["u_y"]` for both series (numerically equal for linear scale, so no value change expected); `deviation_pct` without uncertainty; no environment or reference hash recorded; grants are labels.
