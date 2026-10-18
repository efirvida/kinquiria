# M6 — traceable writing
Objective: ARCHITECTURE.md §16 / §21.4 M6 — manuscript assertions, numbers and figures trace to scoped evidence and artifacts; uncertainty and counter-evidence are not hidden. Branch: `main`; no push/PR/merge.

## Specs

- **S1** — Values, claims, citations, tables and figures enter a manuscript only through pinned placeholders bound to ledger revisions; a drifted or missing binding fails closed and never prints a value.
- **S2** — Counter-evidence (`refutes`), context (`mentions`) and declared limitations are rendered inline and listed in the build manifest; a ledger change proposes a diff, never a silent edit.
- **S3** — Locator validity (mechanical) is kept apart from semantic support (owner judgment); the schema check stays failing while semantic support is unchecked.
- **S4** — Real-paper exercise on Dağ & Sørensen (2019), agent-authored; the PDF is not in the repo.
- **S5** — Owner: "vamos a cerrarlo completamente ya ajuste los modelos y los jueces independientes para que puedas cerrar las tareas pendientes" — T4 delegated to independent blind judges instead of the owner.

## Tasks

- **T1** | S1,S2 | test-first | done — `packages/writing` (placeholders, generated bibliography, schemas, artifact build). `pnpm test` exit 0 (writing 33/33), typecheck 0, biome clean (pre-existing warnings only)
- **T2** | S4 | done — `experiments/m6/`: html/docx/PDF build on the real paper, tamper test (`entity_drifted`), fail-closed wrong field path, recorded gaps
- **T3** | S2 | done — mention disclosure, source attribution, `bare_number` no longer counts rendered values, declared limitation qualifier, two-extractor locator check (pdftotext + local GROBID, 4/4 agree)
- **T4** | S3,S5 | done — `jd-judge-a` and `jd-judge-b` answered the blind sheet; key opened afterwards, hash matches. 4/4 agreement with the links, judges identical; C-0002 wording unfaithful
- **T5** | S2,S3 | test-first | done — gaps exposed by T4: `attribution_refuted` (render fails closed), `checked` counts semantic-support checks on links but never locator checks, `claim_check_failed` in schema. RED 3 failing assertions → GREEN writing 36/36; all suites exit 0, typecheck 0, biome clean (pre-existing warnings only)

## Log

- **L1** — First closure (085b224) as a documented partial, T4 pending owner.
- **L2** — T4/T5 done; M6 closed. Real case re-run (GROBID live): locators 4/4 pass, 6 semantic-support checks pass, note schema check ok with no findings, html/docx/PDF ok, tamper refused, attributed C-0002 refused and not leaked. C-0002 removed from the note.
- **L3** — Limits: semantic support judged by two LLM judges, not the owner, reading the same PDF text; L-0002 qualifier rewritten after their answers; one paper, one session; agent-chosen claims and scopes; both extractors may share a blind spot; unreachable-GROBID path not exercised; no comparison with writing by hand; code changes have no independent code verifier.
