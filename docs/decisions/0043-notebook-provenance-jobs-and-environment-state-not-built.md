# ADR-0043 — Notebook provenance, run outputs, jobs and environment state are drawn and not built

**Date:** 2026-11-01
**Status:** Accepted (2026-12-10, acceptance review; the rule is in force; several rows are built). History: Proposed (mockup only; nothing in the app builds these elements yet)
**Implementation (2026-12-10):** built since this record: `Go to line` (`outputs/Outputs.tsx`), Keep as artifact per output (ADR-0062), the environment chip with `unpinned` and `host toolchain only` (`KernelCard.tsx`), Make a reference (ADR-0063). Built later: the files a run touched, its time, processor and memory, and the jobs (2026-12-26, ADR-0053). Not built: a list of the runs of a notebook.
**Supersedes:** —
**Related:** [ADR-0013](0013-desktop-workbench.md); [ADR-0042](0042-execution-environment-and-isolation-provenance.md); [ADR-0044](0044-local-python-kernel-for-the-notebook.md); [`docs/design/identity.md`](../design/identity.md) (run badge, notebook cell context menu)

## Context

The maintainer designed the development environment as a notebook with agentic assistance, and asked for four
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
  interface ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)); drawing it first is what lets the maintainer reject it cheaply.
- **Omit what the app cannot do.** Rejected: omission is the failure mode the maintainer's rule forbids. An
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

The maintainer asked for notebook blocks, figures and tables to become notes and references, using the mechanism the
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

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Note (2026-12-18): the files a run read and wrote are built

The first item of the acceptance review is built. Decisions, each reversible:

- **How they are seen.** An audit hook (PEP 578) installed in the ipykernel process records Python's `open` events and the destination of `os.rename`/`os.replace`. Nothing is wrapped and no cell source changes. The kernel starts watching before each cell and reads the list when the cell ends, whether it succeeded, failed or was interrupted. A cancelled run keeps no record, as it keeps no use.
- **What is kept.** Only paths inside the project (resolved, so a link out of the project is outside), stored relative to it with `/`. Never the interpreter's own folders (`sys.prefix`, `site-packages`, the standard library) and never `__pycache__`. Each file appears once per role; an open that can change the file (write, append, create, truncate, update) is `written`, any other is `read`. Size and modification time are read when the run ends; a file that was not there has neither. The list holds 100 files; `dropped` counts the rest.
- **Where it is stored.** `run.files` of the cell's `metadata.kinquiria.run`, `{ via: "python-audit-hook", entries, dropped? }`, beside the run's use; the `notebook.run.done` event carries it. A kernel that does not observe files (or a run stored before this note) has no `files`, and the cell says "files read and written not recorded".
- **Limits, said in the record.** `via` names the way the files were seen, and the group's title says what it cannot see: a file that a subprocess or native code opens is not listed. A hash of content is not taken (a large data file would be read twice); size and time say whether a file changed.
- **The interface.** `notebook.html` draws the group; `notebook-run-files.html` (a draft, not yet reviewed by the maintainer) draws what it does not: the size and time in a file's title, the way the files were seen in the group's title, a run that opened none ("no project files read or written"), a file that was not there, and a cut list ("and N more not listed"). Its parity rows are the same shell rows as `notebook`.

Not checked: the exclusion of an interpreter that lives inside the project (the pixi environments of ADR-0061 are inside the project folder in some layouts) against a real environment; Windows.


## Amendment (2026-12-27): the analyses run from the beginning, and what comes out is compared with what was kept

A kept result says which code, files and versions made it. It did not say whether they still make it. A run of everything does: every script and notebook that made a kept figure or table runs again from the beginning, and what comes out is put beside what was kept. Decisions, each reversible:

- **In a copy.** The project is copied to a folder of the application (sharing the blocks of the disk where the file system can), and the analyses run there in processes of their own. No file, notebook, console or kept result of the person changes, and they go on working. The copy is deleted at the end, also when it is stopped. It is not a sandbox: the code runs with the person's permissions, as in a console, and a script that names a folder outside the project by its whole path writes there.
- **What runs, and in which order.** The analyses that made a kept result, and those that wrote what they read the last time they ran, before them. Those files are taken out of the copy first, so a file that nothing writes any more is found out. Data that is kept as it came is never taken out.
- **What is compared.** A figure by its pixels, or its drawing when it is an SVG, without the identifiers a library puts anew each time. A table by its values: two numbers are the same within one part in 10⁹. Of a table that differs, how many values and by how much at most. No tolerance is offered: a difference is shown, and the person says whether it matters.
- **What is not.** A result that a newer one from the same place replaced, and one that no analysis of the project made. The page says how many.
- **What it means.** "The same" says that the code, data and environment of today give what was kept. It does not say that the analysis is right. "Different" is not an error yet: a random draw with no seed, data that changed and other versions of the packages all give one, and the page says when the versions are others.
- **Only the last one is kept**, in `.kinquiria/results-check/`, with what came out in place of each result that differs.
- **The agent** reads the last one (`results_check`) and can ask for a new one (`run_results_check`), which the person allows; the permission can last for the session. It is told that a difference is to be explained before it is called an error.
- **The interface** is `analysis-results.html`, a page of Analysis.

Not covered: a notebook that asks the person for input fails there; an analysis run from outside the application has no record of its files, so what it needs is not found out.

## No list of the runs of a notebook (2026-12-30)

Each output says its run, when it was and what it read and wrote, and what goes on is in the jobs ([ADR-0053](0053-kernel-lifecycle-and-long-runs-are-configurable.md)). A list of every past run would be long, of cells that were changed since, and nobody could go back to one of them. What a person wants to keep is kept as an artifact, with its run.
