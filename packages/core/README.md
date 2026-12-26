# @kinquiria/core

The contracts every other package shares: the shapes of the records, the rules that make a record valid, and
the names of the files of a project. It has no dependencies and does no I/O apart from `tree-watch`.

## Main modules

| Module | What it holds |
| --- | --- |
| `src/entities.ts` | The kinds of entity of a ledger (claim, source, evidence link, check, run, artifact, ...) and their common fields. |
| `src/events.ts` | The envelope of a ledger event and its validation. |
| `src/checks.ts` | Check dimensions, outcomes and exposure; what makes a check applicable to a revision. |
| `src/locator.ts` | Structural locators: an address into an exact revision of a file. |
| `src/reference.ts`, `src/notes.ts` | References of the project and the note file format (front matter and body). |
| `src/proposal.ts` | A change proposed by the agent, and when it is stale. |
| `src/review.ts`, `src/review-reports.ts` | Panel reviews and the reports of reviewers. |
| `src/capabilities.ts`, `src/subagent.ts` | The manifest of an agent tool; the contract of work handed to a helper. |
| `src/layout.ts`, `src/project-state.ts` | Where everything is inside a project folder, and what kind of folder a path is. |
| `src/tree-watch.ts` | A recursive file watcher with debouncing. |
| `schemas/` | JSON Schemas of the event envelope and of each entity kind. |

## Entry points

`@kinquiria/core` (`src/index.ts`), `@kinquiria/core/notes`, `@kinquiria/core/tree-watch`, and
`@kinquiria/core/schemas/*.json`.

## Tests

```sh
pnpm --filter @kinquiria/core test
```

## Read next

- [Files on disk](../../docs/reference/project-layout.md)
- [Glossary](../../docs/reference/glossary.md)
- [ARCHITECTURE.md](../../ARCHITECTURE.md)
