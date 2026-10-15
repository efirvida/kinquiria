# M0 dogfood — rescue the spike evidence, align the skeleton, run a feasible M0
Objective: act on the architecture review's next step (points 1, 3 and 8) without expanding scope.
Branch: `docs/preimplementation-design-review`; delivery: work-unit commits only, no push/PR. Mirror: Engram `odd/m0-dogfood/tasks`.

## Specs

- **S1 — Rescue the spike evidence.** Review point 1: "Recuperen la única evidencia empírica que tienen ... el locator es una **dirección estructural** (página, bloque, bbox) y la cita textual es un payload tolerante, no un gate." Record the reverted spike (`c4403c6`, reverted by `e0eb0cd`) as a preliminary, non-reproducible observation (its script was deleted), not as a validated result.
- **S2 — Locator as W3C Web Annotation selectors.** Review point 2: "No inventen el Locator: usen W3C Web Annotation ... `TextQuoteSelector` (con prefix/suffix, anclaje difuso), `TextPositionSelector`, `FragmentSelector` (página/región del PDF)."
- **S3 — Align the skeleton.** User decision: "Alinearlo (Recommended)" — "Saco `verified`, el gate del oráculo y oracleCoverage; agrego Check/Assessment con 4 dimensiones × 4 outcomes y un Locator con selectores W3C; lo cubro con tests (RED→GREEN)." Review point 4: "Falta la entidad central: `Check`/`Assessment` ... `Claim.stance` y `EvidenceLink.relation` duplican semántica."
- **S4 — Feasible M0.** Review point 8: "Propongo un **M0 de dogfooding**: 1. Elijan un paper que realmente necesiten auditar. 2. Escriban a mano un ledger en JSON con los selectores W3C y checks según ADR-0001. 3. Usen GROBID o Docling para el layout. 4. Incluyan unos 6 casos adversariales: locator falso, cita que no implica el claim, método inválido pero reproducible, versión cambiada, soporte y refutación simultáneos, y un resultado nulo. 5. Midan el tiempo y anoten qué dolió." Paper decision: "Ko, Lee & Bathe 2017 (el del spike)". Human reference judgments are frozen by the user before any system check output.
- **S5 — Extraction with coordinates.** User decision: "GROBID vía podman (Recommended)" — "Imagen de contenedor (unos GB), servicio local; TEI con coordenadas por oración. No toca tu Python." Retain the executed script, image digest, inputs and outputs; the evidence must not be a deleted throwaway.
- **S6 — Delivery.** User decision: "Commit base + work-unit (Recommended)" — "Primero un commit con el trabajo de docs pendiente tal cual; después un commit por cada tarea mía. Sin push ni PR."

## Tasks

- **T0** | S6 | inline | done | commit `24e6052` (baseline of pending docs, as-is)
- **T1** | S1–S2 | inline | done | commit `bcb6964` (amended to include the ADR index row) — ADR-0006 (Proposed) + ARCHITECTURE §12.2/§24.4 + ADR index; `git diff --check` exit 0
- **T2** | S2–S3 | inline, test-first | done | align `packages/core` and `packages/ledger` with ADR-0001/0006; commit `3709039`
- **T3** | S4 | inline | done | M0-lite protocol (9 cases), ADR-0003 amendment, README/architecture/package roadmap lines, `experiments/m0-lite/` layout + gitignored `private/`; commit `54635cd`
- **T4** | S4–S5 | inline | done | extraction on Jeon et al. 2015; run records in `experiments/m0-lite/extraction/`; commit in L9
- **T5** | S4 | inline | pending | draft case materials and the human reference template
- **T6** | S4 | inline | pending | run locator/structural checks after the user freezes references

## Log

- **L1 — Request:** "puedes hacer eso por mi?" — referring to: "**Mi recomendación para el próximo paso:** los puntos 1, 3 y 8. Rescaten el aprendizaje del spike, alineen o borren el esqueleto y hagan el M0 de dogfooding con un paper real."
- **L2 — Decisions (questionnaire):** paper "Ko, Lee & Bathe 2017 (el del spike)"; skeleton "Alinearlo (Recommended)"; installs "GROBID vía podman (Recommended)"; commits "Commit base + work-unit (Recommended)".
- **L3 — Baseline:** pending docs (16 files, +1266/−650, incl. ADR-0001..0005 and two trackers) committed as `24e6052`; `.codegraph/` left untracked. GROBID image `docker.io/grobid/grobid:0.9.1-crf` pull started in background.
- **L4 — GROBID image:** `docker.io/grobid/grobid:0.9.1-crf`, digest `sha256:eb306e6d494f6f7e89b35bbaf3b4925afd58c6a5638c775f2a1c35bfd3c5db0d`, 1,194,980,944 bytes; pull exit 0.
- **L5 — T2 evidence:** RED: `pnpm test` in `packages/core` failed to compile because `locator.js`/`checks.js` did not exist. GREEN: 37/37 pass. The schema-sync guard was added with the change; mutation check (removing `check` from capability.schema.json) made it fail 1/37, restored to 37/37. Root `pnpm typecheck`, `pnpm test`, `biome ci` exit 0. Removed `CLAIM_STANCE`, `DERIVED_STATUS`, `deriveStatus`, `OracleCoverage`; added `check` entity, `CheckRecord`/`validateCheck`, W3C `Locator`/`validateLocator`, `decideLocatorValidity` (ADR-0006 table). Unreleased 0.0.0 contracts with no consumers.
- **L6 — T3 evidence:** kept the M0a/M0b names; M0b redefined as a dogfood on one paper with 9 frozen cases (2 controls; false locator, non-entailing citation, reproducible invalid method, changed version, simultaneous support/refutation, overinterpreted null, two-column real claim). Blind/exposed and manual/system comparison deferred until after M1, old design kept in `24e6052`. `git diff --check` and `biome ci` exit 0; local link probe over 9 changed docs: 51 links, 0 broken.
- **L7 — T4 blocked:** extraction script ready (uncommitted until the run). Needs the researcher to provide the PDF path of Ko, Lee & Bathe (2017).
- **L8 — Paper substitution:** user: "en la carpeta _tmp_ estoy copiando varios articulos que pueden servir de prueba". Ko, Lee & Bathe 2017 not among the 18 PDFs; user chose "Usar Jeon, Lee, Lee & Bathe 2015 (MITC3+ no lineal) — recomendado". Copied to gitignored `private/paper.pdf`, sha256:8006f7eb…082a, 2,312,312 bytes, 14 pages. Protocol amendment 1 recorded before any check output. `_tmp_/` added to `.gitignore`.
- **L9 — T4 evidence:** `scripts/extract.py` exit 0, wall 146 s (GROBID 39.5 s). TEI sha256:4c5937d9…558b: 239 sentences (all with coordinates), 91 paragraphs, 20 figures/tables, 37 formulas, 34 heads. pdftotext 26.01.0 default/layout/raw outputs hashed. Full texts stay in gitignored `private/`. Known wart: the run record stores GROBID's version as the raw JSON string returned by `/api/version`.
