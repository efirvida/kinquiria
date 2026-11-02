# ADR-0043 — Notebook provenance, run outputs, jobs and environment state are drawn and not built

**Date:** 2026-11-01
**Status:** Proposed (mockup only; nothing in the app builds these elements yet)
**Implementation:** `docs/design/mockups/notebook.html` and `docs/design/mockups/notebook.css`. Parity rows in `tests/ui/parity-allowlist.json` are **pending**: `pnpm --filter @kinquiria/workbench-app build` fails on this branch for reasons unrelated to this record (see Consequences), so the parity gate cannot run and this work is not "done" under `AGENTS.md` §2.
**Supersedes:** —
**Related:** [ADR-0013](0013-desktop-workbench.md); [ADR-0042](0042-execution-environment-and-isolation-provenance.md); [ADR-0044](0044-local-python-kernel-for-the-notebook.md); [`docs/design/identity.md`](../design/identity.md) (run badge, notebook cell context menu); [notebook mockup spec](../../odd/tasks/notebook-cell-provenance-mockup.md); [research note](../research/2026-11-claude-science-reverse-engineering.md)

## Context

The owner designed the development environment as a notebook with agentic assistance, and asked for four
mechanisms learned from the reverse-engineering of Claude Science, keeping our document-first model:

- per-cell provenance and use (`wall`, CPU, peak RSS, files read and written, the failing line of an error);
- run outputs captured with the run and promoted by an explicit act, with their content hash;
- a lane for long-running jobs (state, deadline, grace, harvest, opening results);
- an honest environment state in the cell: `name · digest`, `unpinned`, or `host toolchain only`.

The app does not produce any of it yet. `docs/design/identity.md` already specified the run badge and the
"Keep output as artifact" command; this record extends those two rather than replacing them.

## Decision

Draw every one of these elements in the mockup, present and unbuilt: `aria-disabled`, with the reason in
words as the `title`, so the gap is visible to a reader instead of being hidden. The table below names each
added element by its accessible name; those are the only allowed differences until their servers exist.

| Region | Element (accessible name) | State drawn |
| --- | --- | --- |
| Notebook side panel | `Jobs` card, with a running job (deadline, grace, provider, logs path) and a finished job (harvest, archive) | Present; `Open outputs` disabled |
| Code cell | Run badge `Run <id>` with state, environment chip `<name> · <digest>`, and cell usage (`wall · CPU · peak`) | Present; values are sample data |
| Code cell | Group `Files this run touched`, each file with its `read` or `written` role | Present; sample data |
| Code cell (failed) | Error line naming `cell line N` with `Go to line N` | Present; `Go to line` disabled |
| Kept output | Group `Outputs captured with this run`, one row per file (name, kind, size, 8-character content hash) and `Keep as artifact: <file>` | Present; `Keep as artifact` disabled |
| Cell environment | `unpinned` and `host toolchain only` as states of the environment chip | Present; recorded, not alarmed |

Nothing else changes: no existing control, region, copy or behaviour is removed, and no deliberate
difference is introduced.

## Alternatives considered

- **Build the app first and let the mockup follow.** Rejected: the mockup is the specification of the
  interface (`AGENTS.md` §1); drawing it first is what lets the owner reject it cheaply.
- **Omit what the app cannot do.** Rejected: omission is the failure mode the owner's rule forbids. An
  element drawn unavailable is information; an absent element is a lie.
- **Draw richer states (retry, cancel, live progress).** Rejected: nothing in the request or in the
  existing specification asks for them.

## Consequences

### Positive

The four mechanisms can be read and judged before any server exists, and each gap carries its own words.
The parity gate will fail on exactly these items until they are built, which is the intended pressure.

### Negative

- Parity cannot pass on this record alone. Until `tests/ui/parity-allowlist.json` gains one row per element
  above, the `notebook` screen is an unlisted difference and the gate is red for the right reason.
- **The parity gate cannot run at all on this branch right now.** `pnpm --filter @kinquiria/workbench-app
  build` fails with type errors in `renderer/views/library/taxonomy*.ts`, `vocabulary-map.ts`,
  `manuscript/OpenTabs.tsx` and a missing `./NodesList` module — all from another work in progress, none
  from this record. The rows above stay pending until that build is green.
- Sample values (0.3 s, 96 MiB, `e7f3a91c`, `C-004`) are illustrative and must not be read as measurements.

## Amendment (2026-11-02): notes and references from cells and outputs

The owner asked for notebook blocks, figures and tables to become notes and references, using the mechanism the
project already has (anchored notes, ADR-0013; library references, ADR-0005). The maquette now draws the controls,
each present and `aria-disabled` with its reason:

| Region | Element (accessible name) | State drawn |
| --- | --- | --- |
| Cell toolbar | Make a note from this cell (copy: "Make a note") | Unavailable: making a note from a cell is not built |
| Under a figure output | Make a note from this figure | Unavailable: making a note from an output is not built |
| Under a figure output | Make a reference from this figure (copy: "Make a reference") | Unavailable: a reference from an output needs it kept as an artifact first |
| Under a table output | Make a note from this table | Unavailable: making a note from an output is not built |
| Under a table output | Make a reference from this table | Unavailable: a reference from an output needs it kept as an artifact first |

"Make a reference" is new copy in this project; the house copy for notes is "Make a note", already used in the
agent and styleguide maquettes. The reference path depends on "Keep as artifact" (unbuilt, above): a kept output is
what `{{figure:ID}}` and `{{table:ID}}` resolve to in the manuscript build (`packages/writing/src/build.ts`).

