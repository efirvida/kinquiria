# M2a bibliographic ingestion — COMPLETE (T1–T10)

Objective: satisfy the architecture's M2 library half — real import/resolution through a single
ingestion boundary, structured reference graph queries served by a rebuildable derived index, and
the §22.2.3 acceptance matrix proven through the public interface. Version-bound evidence tracing
already exists in M1 and is only exercised, not rebuilt.
Branch: `feat/m2-bibliographic-ingestion` (from `main` @ `2098e3f`); delivery: work-unit commits on
the feature branch, one slice per task (~200-450 authored lines where the task allows), slice
boundary and cumulative total recorded in each task line before the following commit; no push unless
the user asks. Mirror: Engram `odd/m2-bibliographic-ingestion/tasks`.

Scope split recorded for delivery: M2a (this document) is bibliography + reference graph. M2b
(`odd/tasks/m2b-bounded-extraction.md`, not started) covers the two §10.7.5 cases — one native PDF
table and one bounded formula → LaTeX. Both are M2 per the roadmap table; splitting keeps each
reviewable slice under the review-workload rule.

## Specs

- **S1 — One normalizer before admission.** User, verbatim: "en el caso de la bibliografia deeria
  haber un normalizador, porque por ejemplo importar dos bib de autores diferentes pueden mal
  identificado el mismo articulo, no deberia importarse como articulos diferentes." Every route —
  BibTeX, RIS, CSL-JSON, a recorded provider response and references extracted from a document —
  passes through ingest → normalize → resolve → canonical admission (§22.2.2). No adapter inserts
  directly into canonical state.
- **S2 — Reimport never inflates canonical state.** User, verbatim: "al igual que la extraccion de
  referencias desde los articulos debe ser capaz de agregarse sin repeticion a la base de
  conocimiento." Replaying the same input/position adds no Source, Author, Authorship, KeywordLabel,
  CitationEdge or CitationMention; an explicit import-attempt record may be added. The replay key is
  built from stable import/input/position values, not from time. A genuinely distinct mention (other
  position or other document) is retained even when it resolves to the same edge.
- **S3 — Authors and keywords follow the same identity rules.** User, verbatim: "lo mismo pasa con
  las palabras claves, autores etc...". Name equality never merges people; ORCID and documented
  aliases carry provenance; incompatible identifiers stay unresolved/pending. Keyword labels keep raw
  text and source vocabulary; label→concept mappings are explicit and attributed, never implicit
  synonym expansion in queries.
- **S4 — Queryable reference graph without reparsing prose.** User, verbatim: "2- una arquitectura
  analitica tambien para tracear referencias que no sea parsear un documento, digamos usar una db o
  json, un yaml para poder enlazar referencias a muchos articulos en un mismo espacio de trabajo de
  forma eficiente." Records are portable JSON entities plus append-only events; queries read a
  rebuildable projection, never paper text or prose. Four relations stay separate (§22.2.1):
  CitationMention (raw, may be unresolved), CitationEdge (resolved citing→cited, implies no support),
  EvidenceLink (claim-level epistemic relation with locator, already in M1) and Collection membership.
- **S5 — Identity contracts.** `Source` is an internal stable ID; DOI/arXiv/ISBN/ORCID are typed,
  normalized assertions with origin and validation status, never the primary key; citekeys are
  import-scoped aliases. Work/version/asset are distinct with explicit version relations; preprint,
  publication and correction are related, never collapsed, and an Asset keeps the exact consulted
  bytes hash. An exact identifier with materially incompatible metadata is a visible conflict, not a
  dedup, and never silently overwrites accepted fields.
- **S6 — Ambiguity and rejection are visible and inert.** No identifier, similar title, ambiguous
  identifier or provider disagreement produce pending candidates or conflict records; canonical
  Sources, Authors, Authorships, KeywordLabels and CitationEdges — and their counts — stay unchanged.
  Raw payload, reason, candidates and provenance are retained and queryable.
- **S7 — M2 acceptance matrix (§22.2.3).** All fourteen prospective cases are proven as executed
  tests through the public interface, each observing state before/after: canonical counts separated
  from imports/pending/mentions, and provenance reachable by query, not by reading files. Two
  libraries stay independent: federated equivalence is presentation only, with no cross-library write.
- **S8 — Merge/split never retargets silently.** Merges and splits are new events with prior/new IDs,
  mapping, reason, actor and base revisions (M1 `IdentityEvent` reused). A correction never moves
  EvidenceLinks, versions, Assets or locators, and never transfers a historical check: affected
  current uses are reported for explicit rebinding, and the pre-correction binding stays readable.
- **S9 — Honest scope.** Live Crossref/OpenAlex fetch, a persisted SQLite index and `library.yaml`
  configuration are **not** delivered here, and nothing may claim them. Providers are exercised from
  recorded response fixtures through the same adapter boundary; the index is a rebuildable in-memory
  projection behind an interface a persistent backend can replace; policies are explicit typed
  arguments with defaults. No dependency is added. Structural/whitespace checks plus the test suite
  are the evidence; no claim about matching accuracy on a population or about scientific validity.

## Tasks

- **T1** | S5 | inline, test-first | done | commit `647f252` — `packages/library` created with `records.ts`: `Source`, `SourceVersion`, `Asset`, `Author`, `Authorship`, `KeywordLabel`, `Concept`, `Collection`, `CitationMention`, `CitationEdge`, `PendingRecord`, `ImportRecord` plus collected-problem validators (internal-id rule reused from M1, locator structure from core, ORCID canonical form, work/version/asset separation, mention↔edge separation, explicit-only concept equivalence). library 27/27, core 45/45, root typecheck/biome/diff-check exit 0. Slice boundary note: 1394 authored lines in this commit (records + their tests + tracker are one unit); delivery strategy = per-task slices, boundary recorded here as the commit hook requires
- **T2** | S1,S5 | inline, test-first | done | commit `819a197` — `normalize.ts`:
  `biblio-normalize.v1` rule set returning `{raw, value, rule}`; DOI resolver/`doi:`/bare forms with
  sentence-punctuation trim, arXiv prefix+version strip (new and old style), ORCID hyphenation with
  ISO 7064 MOD 11-2 check digit, ISBN/ISSN digits without cross-length conversion, PMCID/PMID/OpenAlex
  strict forms, RFC 3986 URL normalization; `normalizeTitle` display form, `titleKey` and
  `personNameKey` comparison keys documented as candidate signals only; `normalizeYear` refuses
  ambiguous dates; every unconforming value stays raw. library 53/53, core 45/45, root
  typecheck/biome exit 0. Slice boundary: 441 authored lines in this commit, 1849 cumulative since
  `origin/main` across 3 commits (contracts slice + tracker)
- **T3** | S1,S2 | inline, test-first | done | commits `cd83e1b`, `e1930ce` — ingestion boundary,
  BibTeX, RIS, CSL-JSON, recorded provider and extracted-reference adapters. Original RED/GREEN
  evidence and slice boundaries: L6–L7. Resume run: adapter tests pass.
- **T4** | S1,S5,S6 | inline, test-first (delegation fell back) | done | commit `341e48d` —
  `resolve.ts`: `ExistingSource`/`CandidateMatch`/`ResolvePolicy`/`ResolutionDecision`; normalized
  identifier comparison with literal fallback for unnormalizable values, reuse gated by title
  compatibility, `metadata-conflict` and `ambiguous-identifier` pendings, candidate generation from
  equal title key or two shared author keys plus the same declared year, explicit
  `admitWithoutIdentifier` policy, deterministic candidate ordering. `SourceVersionRecord` gained an
  optional declared `issued` date (additive contract change, pinned in `records.test.ts`). library
  97/97, core 45/45, root typecheck/biome exit 0. Slice boundary: 524 authored lines in this commit
  (plus the small `issued` change), 3733 cumulative since `origin/main` across 9 commits
- **T5a** | S1,S2,S6 | inline, test-first | done | commit `9ed8adf` — `admission.ts`: `admitImport`
  writes one M1 transaction per import (content-independent identity from import id + payload hash +
  adapter version + policy + base state, so a replay is an idempotent retry), creates import/source/
  version/author/authorship/keyword records, keeps pending entries as inert `decision` records,
  seeds id counters from disk, reuses authors only by declared ORCID, and aborts the whole import
  when a produced record is invalid. library 110/110, core 45/45, root typecheck/biome exit 0.
  Slice boundary: 985 authored lines in this commit, 4775 cumulative since `origin/main` across 11
  commits
- **T5b** | S4,S6 | inline, test-first (implementation preceded the test) | done | commit `86ea3df` —
  `admitReferences`: a resolved reference writes a `CitationMention` (raw text, declared position,
  optional structural locator, `edgeId`) plus one `CitationEdge` per (citing version, cited source,
  `cites`), reused instead of duplicated both within one import and against `state.edges`; a
  reference that does not resolve becomes a pending record and creates no source, mention or edge;
  counts report `mentions`/`edges`. `CitationMentionRecord` gained the optional `edgeId` (pinned in
  `records.test.ts`). library 118/118, core 45/45, root typecheck/biome exit 0. Slice boundary: 337
  authored test lines plus the admission refactor in this commit, 5354 cumulative since `origin/main`
  across 13 commits. Honest note: the implementation was written before its test on this slice, so
  the RED was the compile failure of the in-progress module, not a missing-module RED
- **T6** | S4 | inline, test-first | done | commit `49c6cc8` — `catalog.ts`: `CatalogState`,
  `loadCatalogState`/`loadLibraryState` (validate on read, report unreadable files, sort by id),
  `LibraryCatalog.open` with `source`, `versionsOf`, `outgoingCitations`, `incomingCitations`,
  `unresolvedMentions`, `pendingReferences`, `byIdentifier` (normalized), `byAuthor` (comparison
  key), `byKeyword` (exact label, no synonym expansion), `inCollection`, `provenance` and a canonical
  `snapshot`. library 124/124, core 45/45, root typecheck/biome exit 0. Slice boundary: 604 authored
  lines in this commit, 5975 cumulative since `origin/main` across 15 commits
- **T7a** | S7 | inline, test-first | done | commit `c97919b` — cases 1, 2, 3, 5, 6 (similar title and
  shared identifier), 7 in `acceptance.test.ts`: before/after canonical counts separated from
  imports/pending/mentions, aliases per import, reuse resolutions on the import record, candidate ids,
  conflict detail and untouched accepted fields. `ImportRecord` gained `resolutions`, `provider`,
  `coverage` and `aliases` (pinned in `records.test.ts`). library 133/133, core 45/45, root
  typecheck/biome exit 0. Slice boundary: 393 authored test lines plus the contract additions, 6545
  cumulative since `origin/main` across 17 commits
- **T7b** | S3,S7 | inline, test-first | done | commit `f94a51a` — cases 4, 8, 9, 10 and 13 in
  `acceptance-identity.test.ts`: pending record kept as history while the later resolved reference
  links one source with a locator; two same-name authors stay separate, same ORCID reuses one person,
  incompatible ORCID keeps another; similar labels stay apart with no synonym expansion and no
  concept directory; a disagreeing provider stays a pending conflict without overwriting the accepted
  title and a zero-result response records `coverage.returned: 0` with the graph untouched; a rejected
  admission mutates nothing and a colliding import id is reported. The CSL adapter now reads a single
  declared author ORCID. library 138/138, core 45/45, root typecheck/biome exit 0. Slice boundary:
  366 authored test lines in this commit, 6970 cumulative since `origin/main` across 18 commits
- **T7c** | S5,S7 | inline, test-first | done | commit `2d031dd` — cases 11 and 14: explicit
  version attach and federated presentation across two independent libraries; all four tests pass
  in the resume baseline. Slice: 483 authored additions, 30 deletions. No original RED claim.
- **T8** | S8 | worker (context backstop), test-first | done | commit `518bb29` (903 additions,
  12 deletions including tracker; cumulative 8828 authored lines/22 commits since origin/main),
  after `3a17284` (S2/S3/S5 corrections, 488 additions/11 deletions including tracker; cumulative
  7937 authored lines across 21 commits since origin/main). Append-only decisions, stable replay
  event IDs, group-preserving inverse corrections, numeric event ordering, historical bindings
  preserved, affected uses explicit. Focused 55/55; final library154/ledger73/core45, typecheck,
  biome and diff-check exit 0. Independent verification + blocker-only recheck complete (L15–L16).
  Risk: item 1 (identity decisions over existing bindings). Cohesive identity slice exceeds the
  ~400-line guideline (~900 with preservation fixtures), retained without compressing tests.
- **T9** | S9 | worker (context backstop), passive docs | done | `packages/library/README.md`,
  stale `packages/ledger/src/index.ts` header corrected; actual APIs, S2/S3/S5 behavior and S9
  limitations documented. Structural readback and biome/diff-check exit 0. Included in final
  `c23e886` final docs/close slice (190 additions, 11 deletions including tracker).
- **T10** | S9 | inline | done | S1–S9 evidence/verdict below, independent verification and
  correction evidence L15–L16. Commit `c23e886` final docs/close slice; M2b is the next implementation unit,
  not part of this closure. No push/PR/merge performed.

## Verification verdict

| Spec | Observed evidence | Verdict |
| --- | --- | --- |
| S1 | BibTeX/RIS/CSL/provider/extracted-reference adapter suites, normalizer/resolver/admission tests; T3 reconciled to commits | Met |
| S2 | Same operation replay plus cross-attempt mention reuse; distinct positions/documents retained; counts and IDs asserted | Met |
| S3 | Homonyms remain distinct, ORCID reuse/conflict pending and provenance/count preservation; keyword separation | Met within delivered single-author ORCID adapter scope |
| S4 | Structured catalog queries, rebuild snapshots, ordinary output differential; optional authorship-state field accepted for S3 | Met |
| S5 | Internal IDs, version/asset distinction; new assertions declared/normalized, recorded providers not externally verified; legacy missing status remains readable | Met, no legacy migration claimed |
| S6 | Ambiguity/rejection visible; unchanged canonical entities/counters on rejected operations | Met |
| S7 | All fourteen labeled cases execute, supplemented by independent replay/ORCID/chained reversal probes | Met for bounded examples, no population-accuracy claim |
| S8 | Exact bindings/assets/locators/checks preserved; affected uses queryable; chained inverse and numeric order independently exercised | Met |
| S9 | Actual API docs, recorded-provider/in-memory/typed-policy limitations, no dependencies; M2b explicitly excluded | Met |

Final parent seam run: library **154/154**, ledger **73/73**, core **45/45** (272 total),
0 failures; typecheck, biome CI and diff-check exit **0**. Biome has **1 warning and 2 infos**
(pre-existing, including unused `asBytes` in versions); not a warning-free claim. Documentation
uses structural verification, not invented RED. Initial baseline and correction RED runs failed
as recorded; all functional blockers were corrected. Native assessment could not classify
untracked files, so the explicit item-1 independent-verifier plan was followed; no native review
approval claimed. No required runtime check remains pending. Numeric rollover was independently
probed, not added as a committed regression. Live provider integration and M2b remain outside scope.

## Log

- **L18 — Delivery authorization.** User, verbatim: "haz los pr y mezcla, para segui m2b en otra
  sesion?". Confirmed GitHub target `efirvida/gentle-science`, current gh session and push/PR/merge
  operations. Selected "Un único PR — menos recomendado" and "Sí, crear y aplicar status:approved
  a #9". Delivery strategy changes to `single-pr`; no chain or size label applies. Owner accepts
  the ~9000-line review load rather than child PRs; retain work-unit commits and disclose checklist
  exceptions honestly. Use `Refs #9` without closing the broader epic (its config criterion is not
  delivered here). Required Node 22/24 CI must pass before merge; branch-protection API returns
  HTTP 403 (private-repository plan restriction), not proof of configured protections. Handoff:
  `odd/handoff-m2b.md`; M2b implementation explicitly deferred to another session.

- **L17 — Closure.** Runtime commits: `3a17284` bibliographic replay/identity corrections,
  `518bb29` reversible identity integration. Final docs/close slice adds library README, fixes only
  ledger header comments, and records this evidence. Slice boundary: 8828 cumulative authored lines
  before final docs commit; no accumulated feature-branch review candidate or native review claim.
  Final docs commit: `c23e886` (`docs(library): document implemented M2a scope and close feature`),
  190 additions/11 deletions; cumulative 9021 authored lines/23 commits before this evidence-only
  tracker update. Per-task work-unit boundaries are recorded, not presented as one review slice.
  Next implementation: M2b native table + bounded formula→LaTeX, with its own specs/comparators.

- **L16 — Correction evidence and slice plan.** One correction batch resolved all five verifier
  findings: focused RED 49/55 → GREEN 55/55; library 154/154. Independent blocker-only probes
  pass, including chained reversal and numeric ID rollover. Snapshot differences are limited to
  requested S5 validation statuses/derived hashes; optional `loadLibraryState().authorships` is an
  accepted S3 support field (existing fields unchanged, omission supported). Final parent seam:
  `pnpm test`, `pnpm typecheck`, `pnpm exec biome ci .`, `git diff --check`: all exit 0;
  library 154, ledger 73, core 45 passed. Biome reports 1 warning/2 infos, not warning-free.
  Slice plan: bibliographic identity/replay correction (448 additions, 5 deletions, plus tracking),
  then cohesive append-only merge/split integration (~900 lines including inherited tests), then
  docs/feature close. Identity unit exceeds guideline: preservation fixtures and reversible-history
  tests stay alongside behavior; no compressed tests or unrelated files. Risk item 1 on identity
  slice; independent verification completed. No native RDD lifecycle; assess was unassessable due
  to intended-untracked declaration but returned the independent-verifier plan, which was followed.

- **L15 — Independent verification.** Runtime suites green (library 148/148, ledger 73/73,
  core 45/45); typecheck/biome exit 0 (biome warnings/info reported). Verifier reproduced chained
  merge reversal defect and empty-history snapshot output regression, plus unmet existing feature
  requirements S2 (same reference payload/position across attempts duplicates mention), S3
  (conflicting ORCID reuses work without pending), S5 (assertion validation status absent).
  These remain in-scope; one correction batch and blocker-only recheck required before closure.
- **L14 — Resume.** User, verbatim: "continuamos con la implementacion". Git at `2d031dd`,
  branch unchanged. Preserved pre-existing `.codegraph/` and `experiments/m0-r2/extraction/`.
  T3/T7c rows reconciled with committed code and tests; pre-existing T8 work is uncommitted.
  Baseline `pnpm --filter @gentle-science/library test`: exit 1, 144/145 pass. Failure:
  case 12 split expects S-0001 to remain S-0001 but returns S-0002. No fresh RED claimed for
  pre-existing implementation. T8 also lacks proof for EvidenceLink/asset/check preservation.

- **L1 — Request.** User, verbatim: "continua" (sent four times), then answered the decision question
  with: "Mergear #48 y arrancar M2" — "Rebase-merge a main y abro la rama de M2 (ingesta
  bibliográfica + extracción acotada)". Verbatim M2 definition in scope (ARCHITECTURE.md §17):
  "**M2 — bibliografía + extracción acotada** | Ingesta/resolución real, consultas de citas, fuentes
  versionadas, una tabla nativa y una fórmula → LaTeX | Matrices §22.2.3/§10.7.5; locators y
  soporte/refutación separados, sin duplicados por reimport".
- **L2 — Reconciliation.** M1 (T1–T9) complete on `feat/m1-ledger-integrity`; PR #48 rebase-merged by
  the user's decision (`gh pr merge 48 --rebase`, merged 2026-10-17T19:01:14Z). Local `main` at
  `2098e3f`; `pnpm typecheck` 0, `pnpm test` 0 (ledger 73/73, core 45/45), `biome ci` 0. Branch
  created from that commit. User's earlier instruction "olvida el rdd" stands: no RDD/native-review
  ceremony on this feature. Untracked `experiments/m0-r2/extraction/` and `.codegraph/` left alone
  (pending user decision; pre-existing).
- **L3 — Scope split decision.** M2 covers four deliverables; two of them (native table, bounded
  formula → LaTeX) are extraction evidence with predeclared comparators, not library code, and mixing
  them into one candidate would exceed reviewable slices. Decision: M2a = bibliography/reference
  graph (this document, started now); M2b = the two §10.7.5 cases, started after M2a. Recorded here
  because the roadmap names both under M2.
- **L4 — Baseline reuse.** M1 gives what M2a builds on: `FileLedger.commitTransaction` (prepare →
  publish → commit, base-hash conflict detection), `canonicalJson`/`revisionHash`, drift/recovery,
  `IdentityEvent` merge/split and the check/lineage/impact queries. M2a adds a Library Tier-0 layer;
  it does not fork the ledger protocol.
- **L4b — Delivery strategy.** Per-task slices with the boundary and cumulative authored count
  recorded in the task line before the next commit, as the commit hook requires. T1's single unit
  (records + contract tests) exceeded the ~400-line guideline; T2 landed at 441 authored lines.
- **L13 — T7b evidence.** GREEN: library 138/138 (case 4 pending-then-resolved without duplication;
  case 8 homonyms and ORCID rules through CSL payloads; case 9 label separation with no expansion;
  case 10 provider disagreement pending + zero-result coverage fact with edges and mentions
  unchanged; case 13 rejected admission mutating nothing, then a colliding import id reported). Root
  `pnpm typecheck` 0, `pnpm test` 0, `biome ci` 0. Mid-task corrections: two fixtures reused the same
  default title, and a new identifier with a coinciding title correctly stayed pending per the
  no-auto-admission rule (a candidate blocks automatic admission even when the identifier is new);
  the fixtures now use distinct titles, and the rule is recorded here because it is easy to
  misread. Commit `f94a51a`, 366 authored test lines.
- **L12 — T7a evidence.** GREEN: library 133/133 (case 1: one source, one authorship set, two
  import-scoped aliases, reuse recorded in the second import's resolutions, provenance import ids;
  case 2: replay adds no source/authorship/edge/mention/import; case 3: extracted reference plus
  provider entry for one work → one source, one typed edge, mention locator retained, provider and
  returned count on the import record; case 5: one citekey for two works → two sources, two aliases,
  no overwrite; case 6: similar title pending with candidate [S-0001] and a shared identifier pending
  as ambiguous with [S-0001, S-0002]; case 7: incompatible DOI pending with the accepted title and
  origin untouched). Root `pnpm typecheck` 0, `pnpm test` 0, `biome ci` 0. Mid-task correction: the
  transaction identity first included the base state, so a legitimate replay against a freshly loaded
  state produced a new transaction id and hit create-collisions; the identity is now the import
  operation alone (import id, payload hash, adapter version, policy, route), and a new attempt is a
  new import id. Commit `c97919b`, 393 authored test lines.
- **L11 — T6 evidence.** RED: `Cannot find module './catalog.js'`. GREEN: library 124/124 (sources,
  versions and provenance read from committed files; outgoing/incoming citations with their mention
  positions and cited title; pending references visible and unresolved mentions empty; lookup by
  normalized DOI, person comparison key and exact keyword label; no implicit synonym expansion;
  rebuild produces an identical canonical snapshot; a corrupt source file is reported by path while
  the other sources stay queryable). Root `pnpm typecheck` 0, `pnpm test` 0, `biome ci` 0. Commit
  `49c6cc8`, 604 authored lines.
- **L10 — T5b evidence.** GREEN: library 118/118 (one edge and one mention for a resolved reference
  with the edge carrying no guessed cited version; two mentions of the same target under one edge in
  one import; edge reuse across a later import against loaded `state.edges`; unresolved reference
  pending with no source/edge/mention; unknown identifier on a reference pending instead of admitting
  a source; locator carried on the mention; replay adding no second mention or edge). Root
  `pnpm typecheck` 0, `pnpm test` 0, `biome ci` 0. Mid-task changes: `LibraryState` gained `edges`,
  admission's commit tail was factored into one `finalize` shared by both routes, and the mention
  contract gained `edgeId` so a later mention can attach to an existing edge without rewriting it.
  Commit `86ea3df`.
- **L9 — T5a evidence.** RED: `Cannot find module './admission.js'`. GREEN: library 110/110 (one
  transaction creating import+source+version+authors+authorships+keywords with clean drift; entry
  outcome ids; declared author order in authorship positions; replay adding nothing and leaving the
  watermark and bytes untouched; a second import with the same normalized DOI reusing the source; two
  entries of one work admitting one source; a name-only match creating a distinct author; ORCID-based
  author reuse; metadata conflict staying pending with a `decision` record and no canonical change;
  identifierless entry pending by default and admitted under the explicit policy; an invalid produced
  record rejecting the whole import with nothing written). Root `pnpm typecheck` 0, `pnpm test` 0,
  `biome ci` 0. Mid-task corrections: (1) id counters were first seeded from the caller's loaded
  state, which let a partially loaded state pick colliding ids — they are now read from the on-disk
  record names; (2) a second attempt reusing an `importId` collided with the first attempt's import
  record, so `importId` is documented as caller-owned and unique per attempt, and the test uses a new
  one; (3) author reuse by comparison key would have merged homonyms, contrary to ADR-0005, so reuse
  now requires a declared ORCID. Commit `9ed8adf`, 985 authored lines.
- **L8 — T4 evidence.** RED: `Cannot find module './resolve.js'`. GREEN: library 97/97 (reuse by
  normalized DOI with compatible metadata and evidence naming the scheme+value; reuse by ISBN and
  arXiv across differently formatted values; DOI match with a materially different title →
  `metadata-conflict` with one candidate and a title detail; one identifier matching two sources →
  `ambiguous-identifier` ordered by id; literal raw comparison for a value no rule normalizes, and
  non-reuse when the raw values differ; title-key candidate; shared-author-keys+year candidate with
  deterministic evidence order; contradicting years → no candidate; nothing to match →
  `pending` with no candidates; explicit `admitWithoutIdentifier` → `admit-new`; frozen input is not
  mutated and two runs agree). Root `pnpm typecheck` 0, `pnpm test` 0, `biome ci` 0. Mid-task
  correction: the first test fixture expected an author+year candidate while the existing source
  declared no year; the rule requires a year on both sides, so the contract gained the optional
  declared `issued` date on `SourceVersionRecord` and the fixture declares it. Commit `341e48d`, 524
  authored lines.
- **L5 — T1 evidence + slice boundary.** RED: `pnpm --filter @gentle-science/library test` failed to
  compile (`Cannot find module './records.js'`). GREEN: library 27/27 (record version pin and
  unknown-major rejection, non-object record, collected multi-problem validation, internal id vs DOI
  rejection, identifier assertions with scheme/value/origin, record-id arrays, work-kind and
  media-type sets, version self-relation rejection, sha256-only asset hash, ORCID canonical form and
  scheme-only orcids, positive authorship position and known role, explicit attributed equivalence,
  mention locator structure via core `validateLocator`, edge with optional-but-never-empty cited
  version, pending reason/candidates, import format/payload/entries). Root `pnpm typecheck` 0,
  `pnpm test` 0 (core 45/45, ledger 73/73, library 27/27), `biome ci` 0. Mid-task corrections: the
  fixture used raw keyword labels where the contract stores label record ids; the ORCID canonical
  check now runs only for orcid-scheme entries so a wrong scheme yields one problem, not two; the
  test's locator fixture was rewritten on the real core `Locator` shape (`assetId` + `selectors`).
  Commit `647f252`. Slice boundary: 1394 authored lines in one commit — records, their contract
  tests and this tracker are a single unit; per-task slices continue, so T2 lands as its own
  commit.
- **L6 — T2 evidence.** RED: `Cannot find module './normalize.js'`. GREEN: library 53/53 (rule
  version pin, raw+value+rule triple, DOI prefix/uppercase/punctuation/`not-a-doi` cases, arXiv
  prefix/version/old-style, ORCID hyphenation + checksum rejection, ISBN 10/13 without conversion,
  PMCID/PMID/OpenAlex forms, URL default-port/fragment/host case, generic scheme with no rule, title
  display vs comparison key folding case/diacritics/punctuation/hyphenation, person-name split for
  comma and trailing-family forms, name key on family+initials with homonym non-merge, year from ISO
  only). Root `pnpm typecheck` 0, `pnpm test` 0, `biome ci` 0. Mid-task corrections: initials are
  folded to lower case so `hyun-min jeon` and `H. M. Jeon` produce one key; the ORCID `X` check-digit
  fixture was replaced with a checksum-valid value (`0000-0002-1694-233X`) because the first fixture
  was invalid and the rule rightly refused it. Commit `819a197`, 441 authored lines.
- **L7c — T4 delegation incident.** Context backstop reached (parent measured past 150k tokens), so
  T4 was handed to `gentle-ai-worker` with the feature document, the S# in scope and three allowed
  edit surfaces. The worker failed at model level ("assistant reported an error") before producing
  any output — the same incident recorded in M0-r2 and M1. Fallback: T4 continued inline by the
  parent, as the earlier features did. No worker output was used and no retry was attempted.
- **L7b — T3b evidence.** RED: `Cannot find module './adapters.js'`. GREEN: library 83/83 (RIS
  format/version/hash/input name, ordered entries with raw text and hash, declared author order,
  field mapping, PY date kept raw, secondary title as container, missing-title record kept,
  unterminated record reported while terminated ones survive; CSL item id as key, author rebuild,
  date-parts year, container, DOI/keywords, missing title, invalid JSON and non-array payload; recorded
  Crossref and OpenAlex payloads with provider id/field mapping and host stripping, zero-result
  coverage fact, unreadable payload; extracted references keeping positions and raw text, no citekey
  problem, missing text, non-array payload; dispatcher routes all five formats). Root `pnpm
  typecheck` 0, `pnpm test` 0, `biome ci` 0. Mid-task correction: the RIS `TY` value was consumed by
  the record opener and never stored, so `entryType` came out undefined; the opener now seeds the tag
  map. Commit `e1930ce`, 771 authored lines. Context backstop reached: the next unit (T4) was
  delegated with a bounded handoff and fell back inline (see L7c).
- **L7 — T3a evidence.** RED: `Cannot find module './bibtex.js'` and `'./ingest.js'`. GREEN: library
  65/65 (format/version/payload hash, source order and 0-based positions, exact raw text and hash,
  `@string` macro expansion, nested braces, bare numbers, quoted values with `#` concatenation,
  declared author order, keyword list split, `@comment`/`@preamble` ignored, unknown entry type
  kept with `entryType`, missing key and empty title reported, malformed tail reported while earlier
  entries survive, empty input). Root `pnpm typecheck` 0, `pnpm test` 0, `biome ci` 0. Mid-task
  correction: the entry-end scan returned `-1` on the entry's own closing brace because it
  decremented before comparing; the closing brace of a braced entry is now detected at depth 0.
  Commit `cd83e1b`, 520 authored lines (boundary + adapter + tests). T3 split into T3a/T3b to keep
  the remaining formats in a second reviewable slice.
