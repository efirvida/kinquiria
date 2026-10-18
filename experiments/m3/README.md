# M3 — one calibrated figure → table → local analysis

Case: Eng. Structures 334 (2025) 120155, PDF page 5, Fig. 5 left panel (u_x vs load level, beam vs shell, PTS load case) and Table 6.
Spec, predeclared comparators and log: `odd/tasks/m3-calibrated-figure.md`.

- `vector_truth.py` — independent reference from the PDF's vector paths (never read by the digitizer); frozen in `reference.json` before any digitizer existed.
- `digitize.py` — raster-only: axes, tick calibration (least squares, residual in px), ring-contrast marker detection, per-point uncertainty (0.5 px quantization ⊕ calibration residual ⊕ declared 1 px localization, not measured).
- `run_case.py <pdf> <out> [--invalid]` — runs the frozen case, evaluates the comparators, records hashes, grants and cost.
- Results: `results/run` (valid calibration), `results/invalid` (deliberately wrong log10 y calibration).

## Outcome (honest)

| Comparator | Result |
|---|---|
| Calibration residual ≤ 0.5 px | pass (max 0.40 px x, 0.30 px y) |
| Max error vs vector truth ≤ 1 % span (0.02 m) | pass (beam 0.0052 m, 10/11 markers; shell 0.0022 m, 16/27 vertices) |
| Table 6 cross-check (design 99.77 %, extreme = last point) | **fail**: design pass (beam 1.280, shell 1.314, dev −2.57 %); extreme shell 2.308 vs 2.33, because the shell end marker is hidden under the beam square, so the last detected shell marker is at 200 %, not 202.6 % |

Overall verdict: **fail** (2 of 3). Comparators were not relaxed. Reproduction from a clean worktree is bit-exact (CSV sha256 `0bd2cc7a…`). The invalid case reproduces bit-exactly but fails all three comparators (calibration residual 127 px). Cost per run: 0.6–1.7 s wall, 0.5–1.4 s CPU across reruns, ~208 MiB RSS (latest run.json: 1.75 s wall, 1.36 s CPU).

## Limits

- Reference and code are agent-authored; no human validation. The panel and the design load level (99.77 %, the level where vector beam = Table 6's 1.28) were chosen by the agent.
- Co-located beam/shell markers cannot be separated; one series loses the point. Digitizing recovers marker centers only, not line vertices.
- Detector parameters (marker size 18 px, stroke 3 px, threshold 0.5) were set after a first run that failed on detection (see tracker L3); only the detector and the comparison target for markers changed, not the thresholds of S5.
- A reproducible run is not evidence the method is valid; the invalid case demonstrates the two are separate.
