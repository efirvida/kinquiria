# Authors and institutions (#156) and keyword vocabulary queue and undo (#157)

Implement issue **#156**:
- a person's reversible, append-only decision to merge or keep apart two author records, like `bindConcept`;
- ORCID name variants as documented aliases, with their origin;
- ROR resolution of a free-text affiliation as a proposal (injectable HTTP, fixture tests; the ROR API needs no key);
- institution and country tables that use the resolved ids.

Implement issue **#157**:
- a pending-equivalence queue with its review tool (accept, reject, split need a person);
- undo or split of a concept binding, append-only and never deleting history;
- store abstracts at admission (today they are dropped), so later candidates can use them.

Keep every rule of ADR-0005 and ADR-0011: the same name never implies the same person, and equivalence is always explicit.

## Allowed edit surfaces

packages/library/src/**
packages/harness/**
packages/discovery/src/**
odd/tasks/authors-and-vocabulary.md

## Common rules (every unit)

- **Read the issue first:** `gh issue view <N> --repo efirvida/gentle-science` (read only; never comment, edit or close an issue). Its acceptance criteria are the spec, together with the ADRs it cites in `docs/decisions/`.
- **Test-first** for every behaviour: record the RED, then the GREEN.
- Follow the local style of the package you edit: TypeScript in `src/`, tests next to the sources, records that are readable files, append-only, consistent with the existing `records.ts`/`catalog.ts` patterns.
- No network installs. Do not change `pnpm-lock.yaml`. No live model calls, no credentials, no network calls in tests (use the existing injectable HTTP/fakes).
- Anything that changes the scientific record needs a person's confirmation, following the existing pattern in `packages/harness/src/write-tools.ts`. The agent can ask; it cannot decide.
- New agent tools are exposed lazily through `packages/harness/src/manifests.ts` (`capability_search`/`capability_describe`), with honest `limitations`.
- Checks: `node_modules/.bin/tsc --build`; `node --test` on the packages you touched (`packages/<pkg>/dist/*.test.js`, plus `packages/harness/extensions/*.test.mjs` if harness); `node_modules/.bin/biome check .` at the repo root, which must stay at the baseline of 4 warnings and 2 infos.
- Do not commit. Fill `## Observed` in your task file with what was built, the RED and GREEN evidence, and what remains open, with issue items mapped to evidence. Return a summary of at most 1.5k tokens.

## Observed

Done by the orchestrator directly; the worker failed at startup with no tool calls.

**Library** (`packages/library/src/curation.ts`, records and validators in `records.ts`, all written through `finalize`):
- **#157, abstracts:** `SourceVersionRecord.abstract` is stored at admission (trimmed, only when declared). `library_keyword_candidates` now passes the stored abstract to the candidate extractor (RED: the test expected the abstract; GREEN: 17/17).
- **#157, undo or split:** `unbindConcept` writes a `ConceptDecisionRecord`. `loadCatalogState` applies the decisions in order, so `state.concepts` holds the concepts **in force**, and a concept left with fewer than two labels is dropped. The binding record is never changed, and a freed label can be bound again.
- **#157, queue:**
  - `proposeEquivalence` keeps the origin (vocabulary, agent or candidate), refuses already-bound labels and replays an identical pending proposal;
  - `decideEquivalence` accepts through `bindConcept`, recording the concept id, or rejects, and decides only once;
  - `equivalenceProposals` returns each proposal with its status.
- **#156, author decisions:** `decideAuthors` records `same-person` or `different-people` for a sorted pair. The latest decision is in force (`authorDecisionFor`), and the same decision again is a replay.
- **#156, ORCID aliases:** `addOrcidAliases` writes only for an author whose record holds that ORCID, with origin `orcid:<id>`; known variants are skipped. `authorAliasesOf` merges the record's aliases with the added ones.
- **#156, ROR:** `recordAffiliationProposal` keeps every candidate, and `decideAffiliation` needs one of them or `null`. `bibliometrics` now keys institution and country by the ROR decision when the provider gave only text. A proposal alone changes no table.
- RED: TS2305, missing exports. GREEN: 10 tests (`curation.test.ts`). Two fixture assumptions were corrected along the way: "finite-element method" shares a label with "finite element method" by normal form, and display names are stored as "Ada Okonkwo".

**Discovery:** `resolveAffiliationRor` (`packages/discovery/src/ror.ts`) calls ROR API v2 affiliation matching with no key, through the injected HTTP client. RED, then GREEN: 2 tests. The response fixture is **shaped from the ROR documentation, not recorded live**.

**Harness** (`src/curation-tools.ts`, `extensions/curation.js`, lazy under `lit.*`):
- `library_propose_equivalence` and `library_equivalence_queue`;
- `library_decide_equivalence`, `library_unbind_concept`, `library_decide_authors` and `library_decide_affiliation`, which open a person dialog and refuse without UI;
- `library_add_orcid_aliases` and `library_resolve_affiliation`, which need network and no person.

RED: missing exports or module, then GREEN: 5 service tests and 2 extension tests.

**Checks:** full typecheck; core, library, discovery and harness 983/0; biome at the baseline (4 warnings, 2 infos).

**Not done:**
- live ROR and ORCID calls;
- `library_author_proposals` does not yet hide pairs a person already decided;
- co-authorship counts do not yet merge `same-person` pairs;
- inferring keywords from abstracts by an agent (that is #176).
