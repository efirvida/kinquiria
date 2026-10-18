# M6 — traceable writing
Objective: ARCHITECTURE.md §16 / §21.4 M6 — manuscript assertions, numbers and figures trace to scoped evidence and artifacts; uncertainty and counter-evidence are not hidden. Branch: `main`; no push/PR/merge.

## Specs

- **S1** — Values, claims, citations, tables and figures enter a manuscript only through pinned placeholders bound to ledger revisions; a drifted or missing binding fails closed and never prints a value.
- **S2** — Counter-evidence (`refutes`), context (`mentions`) and declared limitations are rendered inline and listed in the build manifest; a ledger change proposes a diff, never a silent edit.
- **S3** — Locator validity (mechanical) is kept apart from semantic support (owner judgment); the schema check stays failing while semantic support is unchecked.
- **S4** — Real-paper exercise on Dağ & Sørensen (2019), agent-authored; the PDF is not in the repo.

## Tasks

- **T1** | S1,S2 | test-first | done — `packages/writing` (placeholders, generated bibliography, schemas, artifact build). `pnpm test` exit 0 (writing 33/33), typecheck 0, biome clean (pre-existing warnings only)
- **T2** | S4 | done — `experiments/m6/`: html/docx/PDF build on the real paper, tamper test (`entity_drifted`), fail-closed wrong field path, recorded gaps
- **T3** | S2 | done — mention disclosure, source attribution, `bare_number` no longer counts rendered values, declared limitation qualifier, two-extractor locator check (pdftotext + local GROBID, 4/4 agree)
- **T4** | S3 | **pending owner** — `experiments/m6/review/blind-sheet.md` (key hash-fixed, `work/review-key.json` unopened). `responses.template.json` is empty: no semantic-support judgment exists for any claim

## Log

- **L1** — Closed as a documented partial. Mechanics and fail-closed behaviour are verified; the scientific question (does each quote support its claim, is each limitation really one) is untested because the owner has not answered the blind sheet. Nothing in the repo asserts semantic support.
- **L2** — Limits: one paper, one session; claims, quotes, scopes and the limitation qualifier chosen by the agent; both extractors may share a blind spot and the page was derived from pdftotext; unreachable-GROBID path not exercised; no comparison with writing the note by hand; no independent verifier.
- **L3** — To complete T4: owner fills `responses.template.json` as `responses.json`, then the key is opened and compared. Until then the M6 exit criterion about semantic support stays open.
