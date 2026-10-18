# M3 — one calibrated figure → table → local analysis
Objective: ARCHITECTURE.md §21.4/§21.5 M3 — one calibrated figure → table → local analysis, capturing exact code/inputs, uncertainty and cost; compare under declared tolerances; keep one reproducible-but-methodologically-invalid case.
Branch: `feat/m3-calibrated-figure` from `dd22d23`; delivery: decided at T5 (forecast < 800 authored lines → single PR); no push/PR/merge before owner authorization is renewed. Runners: Python unittest (`experiments/m3`), pnpm test/typecheck/lint.

## Specs

- **S1** — Owner: "seguimos con el orden de prioridad que tu decidas q es lo mas coherente" (after question: close M2 with declared limitation and go to M3, or reopen the formula). Decision: M2 closed with the formula case recorded as FAIL (M2b L21); start M3. Standing owner instruction (2026-10-18): do not ask what the agent can resolve; agent does its own visual validation.
- **S2** — Case: `_tmp_/papers/1-s2.0-S0141029625005462-main.pdf` (Eng. Structures 334 (2025) 120155), PDF page 5, Fig. 5 (shell vs beam displacements, PTS load case, z=80.5 m) and Fig. 6 (rotations), with Table 6 (design/extreme values for the same series). Figures are vector in the PDF. Freeze PDF sha256 and the chosen panel before extraction.
- **S3** — Independent references, frozen BEFORE digitizing: (a) vector truth = path coordinates read from the PDF content stream via the panel's axis ticks (not used by the digitizer); (b) Table 6 values as an in-paper cross-check (sparse, only two load levels per series). The digitizer works only from a rasterized crop. Neither reference is human-approved; both are labelled as such.
- **S4** — Pipeline: rasterize crop (hash, page/bbox, dpi) → calibration from ≥2 axis tick points per axis with declared linear scale and pixel-to-data transform → series extraction (beam, shell) with per-point uncertainty (pixel quantization + calibration residual) → CSV table → local analysis (relative deviation shell vs beam at declared load levels, comparable to Table 6 "Deviation" rows). Analysis runs locally with declared grants: read crop and tables, write only under `experiments/m3/results`, no network.
- **S5** — Predeclared comparators (set before any extraction, not tuned afterwards): calibration residual ≤ 0.5 px at tick points; extracted series vs vector truth: max abs error ≤ 1.0% of axis span; Table 6 cross-check: extracted value at the design and extreme levels within the digitization uncertainty plus the rounding of the table (last printed digit); reported deviation within 1.0 percentage point of Table 6 deviation. Uncertainty must be reported per point, not a flag. Failures are recorded, not relaxed.
- **S6** — Reproduction: re-running the recorded code and inputs on a clean checkout reproduces the CSV and analysis bit-exactly (declared comparator: sha256 of CSV); separate from correctness vs truth and from the method-validity check below.
- **S7** — Methodologically invalid case kept: same pipeline with a deliberately wrong calibration (swapped/log-assumed axis) that reproduces bit-exactly but fails S5; must be recorded as reproducible-but-invalid, never merged into the pass.
- **S8** — Budget: ≤ 60 s CPU per run; no new dependencies, models or downloads (numpy, scipy, PIL, poppler only). Cost (wall, CPU, RSS) recorded per run. Agent-authored references and agent-authored code share an author: disclose; do not claim human validation.

## Tasks

- **T1** | S2,S3,S5 | parent | done — `experiments/m3/vector_truth.py` + `reference.json` frozen (PDF sha256 faeff309…a05; panel Fig.5 left u_x; tick fit residual <0.004 %/7e-5 m; Table 6 consistent with vector truth: beam 1.28→1.30@~100 %, end 2.313≈2.31, shell 2.326≈2.33). Levels declared, see L2.  Original: freeze PDF hash, panel, vector-truth extraction and Table 6 values; commit protocol before any digitizer exists.
- **T2** | S4,S5,S8 | parent, test-first | pending — calibration + series extraction + uncertainty, unit tests on a synthetic plot with known truth.
- **T3** | S4,S5 | parent | pending — run on the real crop, compare, record pass/fail honestly.
- **T4** | S6,S7 | parent | pending — reproduction check and invalid-calibration case.
- **T5** | S1–S8 | parent + checks | pending — suites, limits, evidence, delivery shape.

## Log

- **L1** — Owner: "continuamos con la implementacion" → "seguimos con el orden de prioridad que tu decidas q es lo mas coherente". Reconciled: main == origin/main `dd22d23`, M2b closed, formula FAIL recorded. Chose M3. Candidate search: M0 papers are raster-only (no vector truth); `1-s2.0-S0141029625005462` pages 4–11 are vector; Fig. 5/6 + Table 6 give a vector truth and an in-paper cross-check. No cv2/fitz/pdfplumber installed; none authorized.

- **L2** — T1 done. Disclosure: Table 6 'design' load % is not printed; declared design level = 99.773 % (where vector beam truth = 1.28; shell there 1.3156 vs Table 1.32), extreme = last series point 202.558 %. Chosen from vector truth and the table, not from any digitizer output (none exists yet). Series: beam 11 vertices (markers every ~20.26 %), shell 27 vertices. Panel selected by agent from page visual; Fig.5 other panels (u_y,u_z) and Fig.6 out of scope.
