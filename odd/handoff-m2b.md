# Resume M2b — bounded table and formula extraction

M2a implementation is complete on `feat/m2-bibliographic-ingestion`; delivery is a single PR to
`main`, selected explicitly by the owner despite the oversized review load. Consult GitHub and
Engram for the final PR/merge commit before starting M2b. This document does not claim delivery
has already succeeded.

## Owner instructions

- "haz los pr y mezcla, para segui m2b en otra sesion?"
- Delivery choice: "Un único PR — menos recomendado".
- Issue approval: "Sí, crear y aplicar status:approved a #9". Reference `Refs #9`, do not close it.
- M2b is for a later session. Do not start extraction implementation during M2a delivery.

## Completed baseline

- Feature specification and evidence: `odd/tasks/m2-bibliographic-ingestion.md` (T1–T10 complete).
- API and limitations: `packages/library/README.md`.
- Final runtime verification: library 154/154, ledger 73/73, core 45/45; typecheck, Biome CI and
  diff-check exit 0. Biome reported one pre-existing warning and two infos.
- Independent verification corrected replay across attempts, ORCID conflicts, assertion status,
  empty-history snapshot compatibility and chained merge reversal. Historical evidence/checks
  retain their exact bindings. Risk item 1 received independent verification.
- No live provider requests, persisted SQLite, `library.yaml` or new dependencies were delivered.
- Pre-existing untracked `experiments/m0-r2/extraction/` is not part of M2a. Preserve it; determine
  provenance and applicability before using any of its results.

## M2b scope, not yet implemented

Source of truth: `ARCHITECTURE.md` §§10.7.3–10.7.5, §17/§21.4 milestone definitions, and the
M2a scope split in its tracker. Read the current sections before proposing tools or writing code.

1. One native PDF table with headers/spans: preserve original/hash, raw and normalized cells,
   units and structural locators; make failures/corrections visible. Do not rasterize by default.
2. One bounded formula → LaTeX: preserve compatible source version or explicit limitation,
   crop/hash, raw and normalized LaTeX and symbol context. Separate render/syntax, transcription
   fidelity and mathematical validity.

Before running each case, predeclare comparators, tolerances and bounded budgets; do not tune
acceptance thresholds against the observed output. Prefer same-version TeX/MathML/JATS, then
local extraction; `pdftotext` is not the equation backend. Tool candidates are not installed or
validated merely because the architecture names them. Do not download models, add dependencies,
use external services or expand permissions without applicable authorization. LaTeX rendering
must obey the architecture's sandbox, resource and no-egress requirements.

## Resume sequence

1. Read Engram context, search `odd/m2-bibliographic-ingestion/tasks`, then read this handoff and
   the feature tracker; reconcile with Git and GitHub delivery evidence.
2. Confirm M2a merged and the tracked tree is clean. Preserve unrelated extraction files.
3. Create a fresh M2b branch from updated `main`; explore available papers, tools and permissions.
4. Resolve only consequential missing inputs. Create the M2b ODD specification/tasks and memory
   mirror before the first implementation write, then execute the two bounded examples.

Suggested next-session prompt:

> Read the project memory, `odd/handoff-m2b.md` and the M2a tracker. Reconcile the merge with Git,
> then continue M2b: one native table and one bounded formula → LaTeX, with predeclared comparators.
