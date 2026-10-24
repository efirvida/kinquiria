# M6 second paper — repeat on Jost et al. (2018)
Objective: issue #60 — repeat the M6 traceable-writing exercise on a second real paper (DOI 10.1002/we.2196), with a frozen protocol and blind LLM review that can fail. Branch: `feat/m6-second-paper`; no push/PR/merge.

## Specs

- **S1** — Same pipeline as `experiments/m6/` (library, run from a real table, artifact, claims/links, two-extractor locator check, manuscript build, tamper and refuted-attribution demos), parameterized for the new paper; `experiments/m6/` stays frozen.
- **S2** — Protocol, key hash, expectations and fact-check are frozen before any judge sees the blind sheet; the gate is stated in advance and never relaxed.
- **S3** — The set includes a supports, a `mentions` with a declared limitation, a `refutes`, and one planted unfaithful claim (C-0002), so the review can fail.

## Tasks

- **T1** | S1,S2,S3 | done — freeze (phase 1): `experiments/m6-case2/` scripts, `protocol.md`, `expectations.json`, `fact-check.txt`, blind sheet, key, hashes
- **T2** | S2 | pending (parent) — blind judges `jd-judge-a`, `jd-judge-b` answer the blind sheet outside the repo
- **T3** | S1,S2 | pending — `compare_review.mjs`, second `build_case.mjs` pass with `comparison.json`, `research build`
- **T4** | S2 | pending — #60 human packet

## Log

- **L1** — Phase 1 run by the freezing agent. `node experiments/m6-case2/build_case.mjs <pdf> experiments/m6-case2/work` (no `comparison.json`): the first run found GROBID cold, so all five locators were `inconclusive` (second extractor did not confirm); rerun with GROBID warm: 5/5 `pass` (pages 12, 12, 14, 3, 8, both extractors agree). Schema check fails with 3 × `claim_unchecked` as expected; build ok, html/docx/pdf ok; tamper → 3 × `entity_drifted`, no leak; `{{claim:C-0002@S-0001}}` → `attribution_refuted`, no leak; `research build` exit 0, `research check` exit 0. `render_review.mjs` wrote the blind sheet, key and template. `compare_review.mjs` was only syntax-checked (no judge responses exist or were created). No LLM judge run. README results: phase 1 frozen; review pending.
