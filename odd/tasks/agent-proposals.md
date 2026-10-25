# Agent writes as revision-bound proposals, with stale detection (#184)

Implement issue **#184** (ADR-0013 decision 4, ADR-0014 decision 5). A proposal is a record: target, change, author, and the revision (content hash) of every item read or changed. Accept applies the change only while every recorded revision still matches. Otherwise the proposal becomes `stale` and reports which revisions changed. Accept and reject are person actions through the existing confirmation dialog, and the agent only creates proposals. Start with a generic file target (for example a note or manuscript file in the workspace, a text replacement anchored by a quote and its prefix and suffix), designed so that ledger, map and note targets can be added later. Agent tools: `propose_change` (creates a proposal), `proposal_list` (read) and `proposal_decide` (accept or reject, which needs a person). The core contract and validator go in `packages/core`.

## Allowed edit surfaces

packages/harness/**
packages/core/src/**
odd/tasks/agent-proposals.md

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

- **Contract** (`packages/core/src/proposal.ts`): `ProposalRecord` and `ProposalDecisionRecord` with validators that collect every problem.
  - The target must be among the recorded reads, so staleness can always be checked.
  - Paths are safe and workspace-relative.
  - An accepted decision is made by a person and carries the written revision and `agentWritten`.
  - A stale decision lists what changed.
  - RED: TS2307, missing module. GREEN: 7 tests.
- **Store** (`packages/harness/src/proposals.ts`): `proposeChange`, `listProposals` and `decideProposal`.
  - Proposals and decisions are create-only files (`wx`), and a decision never edits its proposal.
  - A replace needs its quote, with prefix and suffix, to occur exactly once.
  - Accept checks every read revision before the dialog **and again after it**. On a mismatch it records `stale` with the changed paths and applies nothing; a stale proposal needs no dialog.
  - Accepted changes are written through a temporary file and a rename.
  - Targets inside the proposals directory, `ledger/journal`, `.git` or `node_modules` are refused.
  - RED: TS2307. GREEN: 11 tests (pending, ambiguous quote, accept, stale on the target, stale on another read file, reject, declined dialog, no person, already decided, create-only, forbidden targets).
- **Tools** (`extensions/proposals.js`): `propose_change`, `proposal_list` and `proposal_decide`, exposed lazily under `manuscript.*` (`PROPOSAL_CAPABILITIES`). RED: module not found. GREEN: 3 tests, including an end-to-end run through the tools.
- **Checks:** full typecheck; core 145/0; harness 262/0; biome at the baseline (4 warnings, 2 infos).

Issue items:
1. A record of the target, the change and every read revision, append-only: yes.
2. Applied only while the revisions match, otherwise stale with what changed: yes.
3. Accept and reject are person actions: yes.
4. Marked as agent-written: yes.

**Not done:** maps, ledger entities and notes with front matter as typed targets (a plain file replacement covers notes and `.tex` today); the review sidecar of ADR-0013 decision 7; any UI.
