# @kinquiria/ledger

The research record of a project: claims, the evidence for and against them, checks, runs and decisions,
kept as readable files with an append-only history. The package is the only writer of a ledger folder.

## What it guarantees

- A write is a transaction: it is prepared, journaled and committed, or it leaves nothing. A process that
  dies in the middle is recovered at the next start (`recoverInterrupted`).
- History is never edited. A correction is a new event.
- A check belongs to one revision of one thing. When that thing changes, the check does not apply to the
  new revision (`isApplicable`).
- A file edited outside is detected as drift by `check()` and reported. It is neither accepted nor
  overwritten.
- The index is derived. `reindex()` rebuilds it from the files and the event log.
- One writer at a time (`ledger/writer.lock`).

## What a check can say

A check has one dimension. No dimension, and no combination of them, makes a claim "verified".

| Dimension | What a result can establish | What it cannot |
| --- | --- | --- |
| `locator-validity` | A locator resolves against one revision of a file. | That the passage supports the claim. |
| `semantic-support` | Someone assessed the relation between a claim and a piece of evidence. | That the claim is true, or that nothing contradicts it. |
| `execution-reproduction` | A repeated run gave the result within a stated tolerance. | That the method is appropriate. |
| `methodological-assessment` | A review of the method under a stated profile. | A general guarantee of validity. |

Each check records the revisions it examined, who or what ran it, whether the reviewer had seen the claim's
context (`blind`, `exposed`, `mechanical`), and an outcome: `pass`, `fail`, `inconclusive` or `not_run`.

## Main modules

| Module | What it holds |
| --- | --- |
| `src/engine.ts` | `FileLedger`: `commitTransaction`, `append`, `check`, `reindex`, `recoverInterrupted`, `lineage`, `impact`, `stale`, `retractSource`, `findings`, `exportReadable`. |
| `src/transactions.ts`, `src/commit-records.ts` | The phases of a transaction and its records on disk. |
| `src/claims.ts`, `src/claim-writes.ts` | Reading claims with their evidence and checks; the writes a person or the agent makes (new claim, new evidence, a check). |
| `src/drafts.ts` | Claims that are written and not yet admitted. |
| `src/problems.ts` | Open problems and their links to sources. |
| `src/comments.ts` | Comment threads on a manuscript. |
| `src/drift-diff.ts` | Describing how a drifted file differs from its admitted revision. |
| `src/handoff.ts` | `buildHandoff` and `renderHandoffMarkdown`: a summary of a ledger for another person. |
| `src/identity.ts`, `src/refusal.ts` | Ids and hashes; the errors of the package. |

## Entry point

`@kinquiria/ledger` (`src/index.ts`).

```ts
import { FileLedger } from "@kinquiria/ledger";

const ledger = new FileLedger(root, { readOnly: true });
const result = await ledger.check();   // drift and conflicts between the files and the history
```

## Tests

```sh
pnpm --filter @kinquiria/ledger test
```

The tests cover recovery after a crash at each phase, a truncated event log, two writers, drift and
rebuilding the index.

## Read next

- [Files on disk: a ledger](../../docs/reference/project-layout.md#a-ledger)
- [Glossary: claims](../../docs/reference/glossary.md#claims)
- ADR-0001 (checks) and ADR-0002 (the recoverable ledger) in [docs/decisions](../../docs/decisions/README.md)
