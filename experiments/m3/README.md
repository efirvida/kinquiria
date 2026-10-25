# M3 — one calibrated figure → table → local analysis

Case: Eng. Structures 334 (2025) 120155, PDF page 5, Fig. 5 left panel (u_x vs load level, beam vs shell, PTS load case) and Table 6.
Spec, predeclared comparators and log: `odd/tasks/m3-calibrated-figure.md`.

- `vector_truth.py` — independent reference from the PDF's vector paths (never read by the digitizer); frozen in `reference.json` before any digitizer existed.
- `digitize.py` — raster-only: axes, tick calibration (least squares, residual in px), ring-contrast marker detection, per-point uncertainty (0.5 px quantization ⊕ calibration residual ⊕ declared 1 px localization, not measured).
- `evaluate.py` — comparator evaluation (pass / fail / inconclusive), separate from the digitizer: frozen levels, no extrapolation, uncertainty propagated to the deviation.
- `run_case.py <pdf> <out> [--invalid]` — runs the frozen case, evaluates the comparators, records input/code hashes, environment, grants and cost. `<out>` must be under `results/`.
- Results: `results/run` and `results/invalid` (original 2026-10-18 runs, kept as recorded); `results/run-corrected` and `results/invalid-corrected` (after the correction pass, `odd/tasks/m3-review-corrections.md`).

## Outcome (honest)

| Comparator | Result |
| --- | --- |
| Calibration residual ≤ 0.5 px | pass (max 0.40 px x, 0.30 px y) |
| Max error vs vector truth ≤ 1 % span (0.02 m) | pass (beam 0.0052 m, 10/11 markers; shell 0.0022 m, 16/27 vertices) |
| Table 6 cross-check (design 99.77 %, extreme = last point) | **fail**: design pass (beam 1.280, shell 1.314, dev −2.57 %); extreme shell 2.308 vs 2.33, because the shell end marker is hidden under the beam square, so the last detected shell marker is at 200 %, not 202.6 % |

Original verdict: **fail** (2 of 3). Comparators were not relaxed.

### Correction pass (2026-10-23)

The original extreme cross-check was not a measurement. The level came from the digitizer (max detected beam x, 202.35 %) instead of the frozen reference (202.558 %), and `np.interp` clamped the shell series at its last detected marker (200 %), reporting 2.308 as if observed. The tolerance reused the first beam point's uncertainty for both series, and the deviation had no uncertainty.

| Comparator | Corrected result |
| --- | --- |
| Calibration residual ≤ 0.5 px | pass (unchanged) |
| Max error vs vector truth ≤ 1 % span | pass (unchanged) |
| Table 6, design 99.773 % | pass: beam 1.2802 ± 0.0064, shell 1.3139 ± 0.0063, deviation −2.57 ± 0.96 pp (Table 6: 1.28, 1.32, −2.72) |
| Table 6, extreme 202.558 % | **inconclusive**: beam 2.3166 ± 0.0052 pass (2.31); shell `not_observed` (detected range ends at 199.96 %); deviation not computable |

Corrected verdict: **inconclusive**. The digitizer was not changed: CSV and crop are byte-identical to the original run (`0bd2cc7a…`). Thresholds are those of the original S5. The interpolation uncertainty bound adds an x-propagation term defined after the original run was seen; every cell's outcome is the same with or without it. A clean-worktree rerun reproduces `digitized.csv` and `analysis.json` bit-exactly for both cases (`890ba173…`, invalid `64b9efdf…`). The invalid case still reproduces and fails every comparator. The deviation's own uncertainty (±0.96 pp) is about as large as the predeclared 1 pp tolerance, so that comparator barely resolves anything here. Reproduction from a clean worktree is bit-exact (CSV sha256 `0bd2cc7a…`). The invalid case reproduces bit-exactly but fails all three comparators (calibration residual 127 px). Cost per run: 0.6–1.7 s wall, 0.5–1.4 s CPU across reruns, ~208 MiB RSS (latest run.json: 1.75 s wall, 1.36 s CPU).

## Limits

- Reference and code are agent-authored; no human validation. The panel and the design load level (99.77 %, the level where vector beam = Table 6's 1.28) were chosen by the agent.
- Co-located beam/shell markers cannot be separated; one series loses the point. Digitizing recovers marker centers only, not line vertices.
- Detector parameters (marker size 18 px, stroke 3 px, threshold 0.5) were set after a first run that failed on detection (see tracker L3); only the detector and the comparison target for markers changed, not the thresholds of S5.
- A reproducible run is not evidence the method is valid; the invalid case demonstrates the two are separate.
- Uncertainty bounds are declared linear (calibration errors treated as correlated), not validated; the 1 px localization term is still declared, not measured.
- Interpolation across a wide detection gap (shell has none between 102.7 % and 186.7 %) carries no curvature term; no frozen level falls in it.
- Grants: the write path is enforced under `results/`, network is denied in-process only, and the `pdftoppm` subprocess is not sandboxed.
- No ledger Run/Artifact and no `estimated: true` on claims (#34 stays open).
