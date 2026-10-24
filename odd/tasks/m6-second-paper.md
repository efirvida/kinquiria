# M6 second paper — repeat on Jost et al. (2018)
Objective: issue #60 — repeat the M6 traceable-writing exercise on a second real paper (DOI 10.1002/we.2196), with a frozen protocol and blind LLM review that can fail. Branch: `feat/m6-second-paper`; no push/PR/merge.

## Specs

- **S1** — Same pipeline as `experiments/m6/` (library, run from a real table, artifact, claims/links, two-extractor locator check, manuscript build, tamper and refuted-attribution demos), parameterized for the new paper; `experiments/m6/` stays frozen.
- **S2** — Protocol, key hash, expectations and fact-check are frozen before any judge sees the blind sheet; the gate is stated in advance and never relaxed.
- **S3** — The set includes a supports, a `mentions` with a declared limitation, a `refutes`, and one planted unfaithful claim (C-0002), so the review can fail.

## Tasks

- **T1** | S1,S2,S3 | done — freeze (phase 1): `experiments/m6-case2/` scripts, `protocol.md`, `expectations.json`, `fact-check.txt`, blind sheet, key, hashes
- **T2** | S2 | done (parent) — blind judges `jd-judge-a`, `jd-judge-b` answered outside the repo (L2)
- **T3** | S1,S2 | done — compare: gate PASS; second build and `research build` (L2)
- **T4** | S2 | in `experiments/m6-human/` (`odd/tasks/m6-human-review.md`); human run pending

## Log

- **L1** — Phase 1 run by the freezing agent. `node experiments/m6-case2/build_case.mjs <pdf> experiments/m6-case2/work` (no `comparison.json`): the first run found GROBID cold, so all five locators were `inconclusive` (second extractor did not confirm); rerun with GROBID warm: 5/5 `pass` (pages 12, 12, 14, 3, 8, both extractors agree). Schema check fails with 3 × `claim_unchecked` as expected; build ok, html/docx/pdf ok; tamper → 3 × `entity_drifted`, no leak; `{{claim:C-0002@S-0001}}` → `attribution_refuted`, no leak; `research build` exit 0, `research check` exit 0. `render_review.mjs` wrote the blind sheet, key and template. `compare_review.mjs` was only syntax-checked (no judge responses exist or were created). No LLM judge run. README results: phase 1 frozen; review pending.
- **L2 — Blind review and second build (parent, 2026-10-23).**
  - **Freeze first.** Protocol, expectations, key and blind sheet were committed as `85fc483` and merged in #86 as `b9fc6c3` (same subject, `docs(m6): freeze the second-paper protocol, claims and expectations before blind review`) before either judge started. `protocol.md` sha256 `f60b9318…132f8`. `git diff origin/main` on `key.json`, `expectations.json` and `protocol.md` is empty after the review.
  - **Judges.** Fresh `jd-judge-a` and `jd-judge-b`, each restricted to its own `/tmp/m6c2-judge/<a|b>/` with `blind-sheet.md`, `responses.template.json` and a PDF copy, told not to read any other path. They cannot write files, so each returned its JSON and the parent saved it unedited as `review/responses-jd-judge-*.json`.
  - **Result.** `node compare_review.mjs`: gate **PASS**; each judge 5/5 links agreed, 5/5 `claim_faithful` matches, C-0002 flagged; judges agree with each other.
  - **Second build.** GROBID warm: locators 5/5 `pass`; note schema check ok, no findings; html/docx/pdf ok; tamper → 3 × `entity_drifted`; attribution of C-0002 → `attribution_refuted`; `research build` exit 0 (0 problems), `research check` exit 0. Temporary CLI output in `/tmp` deleted.
  - **Deviation.** The handoff named `gentle-ai-verify` only for high-risk changes; blind readers here are fresh `jd-judge-*`, as instructed. Docker is not installed: GROBID ran under `podman` with `--pull=never`, bound to 127.0.0.1.
