# ADR-0043 — Notebook provenance, run outputs, jobs and environment state are drawn and not built

**Date:** 2026-11-01
**Status:** Accepted (2026-12-10, acceptance review; the rule is in force; several rows are built). History: Proposed (mockup only; nothing in the app builds these elements yet)
**Implementation (2026-12-10):** built since this record: `Go to line` (`views/notebook/Outputs.tsx`), Keep as artifact per output (ADR-0062), the environment chip with `unpinned` and `host toolchain only` (`KernelCard.tsx`), Make a reference (ADR-0063). Drawn unavailable: the Jobs card (`JobsCard.tsx`). Not checked: files a run touched, and wall, CPU and peak memory.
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

## Amendment (2026-11-03): what the parity gate lists

The build is green again and the gate runs. The notebook view draws every element of the table above. Where a
mockup element needs data the app does not have, the app draws the honest group instead (Jobs says no job is
recorded; the captured outputs say the files a run wrote are not recorded) and the element that would carry that
data is listed in `tests/ui/parity-allowlist.json` with this amendment as its reason:

| Mockup element | Why the app does not draw it |
| --- | --- |
| `Open outputs` of a finished job | No server method lists jobs |
| `Keep as artifact: fit-params.json` and `Keep as artifact: residuals.csv` | The files a run wrote are not recorded; the buttons would name files the project does not have |
| `Go to line N`, drawn unavailable | It is built (ADR-0044 decision 4). The app enables it when the traceback names a line of the cell, so the disabled button is listed as missing and the enabled one as extra |

The two accessible names of a table output (the mockup's caption and the app's cell name) are listed under
ADR-0033 decision 3.

## Amendment: acceptance review (2026-12-10)

**Accepted.** The paragraph that says the parity gate cannot run, and "Keep as artifact is disabled", are out of date. Jobs and run provenance were listed as waiting by ADR-0066 and are now built before the release.

**To build, in this order:**
1. The files a run read and wrote, recorded with the run. Without them a result cannot be traced to its inputs, which is the reason the notebook is in this application.
2. The Jobs lane (ADR-0053 decision 4), so that a run of hours has a state outside its cell.
3. Sample values in a drawn, unavailable element must not look like measurements; the unavailable state says in words that nothing was measured.

Accepted here means the design intent is accepted (README of this folder). By the owner's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.
