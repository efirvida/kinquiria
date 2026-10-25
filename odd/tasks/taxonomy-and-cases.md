# Versioned theme taxonomy (#174) and tooling for the frozen classification case set (#164)

Implement issue **#174** in full: a taxonomy record with validation, the reserved routes `none`/`other`/`unclear`, versioning, bounded hierarchy, rejected cycles, imports from a controlled vocabulary left pending, readable append-only records, and read tools for the agent. Saving or approving a taxonomy needs a person.

For issue **#164**, build **only the tooling, never the labels**:
- a case-file schema and validator (the packet as a classifier sees it, the candidate set, the reference, who wrote the reference, the date frozen, and the note on where a reviewer could disagree);
- deterministic split by resolved source id, so that one work never lands on both sides;
- freezing by hash, where changing a frozen file means a new version;
- a coverage report: every candidate outcome per family, absent-theme cases, title-only versus with-abstract pairs.

Put the tool and an **example file of two clearly fake cases** in `experiments/classification-cases/`. Do not invent real labels. #164 stays open for a person.

## Allowed edit surfaces

packages/library/src/**
packages/core/src/**
packages/harness/**
experiments/classification-cases/**
odd/tasks/taxonomy-and-cases.md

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

**#174, taxonomy.**
- `packages/library/src/records.ts`: `TaxonomyRecord` (one version), `TaxonomyApprovalRecord` (separate, so a version is never edited), `RESERVED_THEMES` and validators.
  - The validators check shapes, unique theme ids, known parents and cycles, a maximum depth of 6 and at most 500 themes, and that the reserved routes are present exactly as defined. They collect every problem.
- `packages/library/src/taxonomy.ts`:
  - `proposeTaxonomy` gives the next version number and **adds the reserved routes itself**; a proposer defining `none`, `other` or `unclear` is refused. Identical themes are a replay.
  - `approveTaxonomy` needs a name and is idempotent.
  - `taxonomyVersions` returns every version with its status, and `currentTaxonomy` the latest approved one.
  - Both records are written through `finalize`, so the library's recoverable admission is reused (new record kinds `taxonomy` and `taxonomy-approval`).
  - RED: TS2305, missing exports. GREEN: 10 tests (pending v1 with reserved routes, reserved refused, duplicate/parent/cycle/depth, every problem reported, approval makes current, empty approver refused and replay, a change makes v2 while v1 stays readable and current, identical themes are a replay, vocabulary origin stays pending, readable valid file).
- Harness: `src/taxonomy-tools.ts` and `extensions/taxonomy.js`, with `library_taxonomy` (read), `library_propose_taxonomy` (no person needed; pending) and `library_approve_taxonomy` (person dialog listing every theme; refuses without UI). They are lazy under `lit.*` (`TAXONOMY_CAPABILITIES`).
  - The 3 service tests were **written together with the implementation, so no RED was recorded for that layer**. The extension tests did go RED (module missing) before GREEN.
- Checks: full typecheck; library 429/0; harness 270/0.

**#164, tooling only** (`experiments/classification-cases/`):
- `cases.mjs`: validation, coverage, deterministic split by resolved source id, freeze by hash (no refreeze) and verification.
- `example.cases.json`: two cases marked **FAKE**.
- RED: module missing. GREEN: 6 tests.

**No labels were written; #164 stays open for a person.**
