# ADR-0066 — The first version is one journey on Linux, and everything else waits

**Date:** 2026-12-07
**Status:** Accepted (scope approved by the maintainer on 2026-12-07; the settlements in "Contradictions settled" were made under the maintainer's standing instruction and can be reversed one by one) Amended 2026-12-10: the release waits for every accepted record (see the last section).
**Supersedes:** — (it settles parts of ADR-0013 d.5, ADR-0062 d.4 and ADR-0047 d.1, named below)
**Related:** [ADR-0003](0003-incremental-validation-roadmap.md), [ADR-0013](0013-desktop-workbench.md), [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md)

## Context

The repository had no definition of a first version. On 2026-12-07 a review found: 3,327 package tests passing, 54 mockup pages of which 23 are built, 28 are built with controls drawn unavailable and 3 are not built, 80 open issues, 24 ADRs still Proposed, no installer, and several paths never run in a real Electron window or against a live model. Work in the last month added breadth (Jupyter keyboard model, CSV editor, appearance) while the path from installing the app to finishing a piece of work was never walked end to end. Without a cut, the first version cannot close.

## Decision

### 1. The first version is this journey

On Linux, a researcher:

1. installs Kinquiria from a package and opens or creates a project;
2. connects a model provider with an API key or a local endpoint;
3. imports their library from a `.bib` file and a folder of PDFs;
4. reads and annotates a PDF;
5. discovers literature and accepts candidates into the library;
6. asks a grounded question and gets an answer with citations that open at the passage, and makes a note from it;
7. runs a notebook in an environment the app creates with pixi;
8. edits their LaTeX manuscript in Files and builds it to PDF;
9. works with the agent in a session, and accepts or refuses what it asks to change.

The first version is done when the maintainer walks this journey on the packaged app with their own project and their own `.bib` file, and nothing in it loses data, gives a wrong result silently, or needs a terminal. Version `0.1.0`.

### 2. What stays out

Out of the first version, with the decisions that own each item:

- Ledger page, claims, checks and evidence in the UI (ADR-0056 d.9, Reader Claim/Checks/Evidence tabs, Review and Claim dock tabs).
- Manuscript review layer: comments, tracked changes, ghost proposals, SyncTeX, PDF preview pane beyond showing the built file (ADR-0034, ADR-0022, ADR-0023).
- Notes page, notes graph, promotion (ADR-0030 d.4–9); reference type renderers and public notes (ADR-0063 steps 3–4).
- Map agent proposals and backlinks (ADR-0033); vocabulary agent; decision probes; cited-keyword half of ADR-0038 d.5 / ADR-0039 d.6.
- Notebook provenance, jobs and environment state (ADR-0043); configurable kernel limits (ADR-0053); Shift+Tab inspector and system clipboard (ADR-0064).
- Files units U4, U5, U7, U9, U10 and A1–A4 (ADR-0060); editor phases 2–4.
- Notifications centre (ADR-0013 d.16), command palette, native context menus, auto-update.
- Enrichment on every entry (ADR-0010 d.2), script-rendered full text (ADR-0028 d.3), ORCID/ROR lookups (ADR-0011), provider plugins (ADR-0013 d.27), subscription sign-in.
- External agents (ADR-0045 then; ADR-0083 since 2026-12-30), systematic review (ADR-0019), watching the literature (ADR-0020), bibliometric charts.
- Windows and macOS.

Every element of these that a mockup draws stays drawn in the unavailable state ([the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)). Nothing is removed from a screen.

### 3. Freeze

Until `0.1.0`: no new mockup page, no new ADR and no new dependency outside this journey. A defect found on the journey is fixed only when it stops a step, loses data or gives a wrong result. Everything else goes to an issue with the label `post-v1`.

### 4. Human gates do not block the release

The human reuse test (#58) and the human review of M6 (#60) validate the scientific thesis of the ledger, which the first version does not expose in the UI. They are done in one session of the maintainer in parallel and do not block `0.1.0`. M0b and M3 stay open.

## Contradictions settled for the first version

Each line names the earlier text it overrides.

1. **Editor.** Monaco is the one editor, in Files and in notebook cells (ADR-0060, its Q1). ADR-0013 d.5 ("CodeMirror 6") and ADR-0062 d.4 ("Monaco is not used in cells") are superseded on this point.
2. **Agent changes ask first.** ADR-0052 is the rule, and the code already follows it (`harness/src/notebook-gate.ts`): `notebook_edit` and `execute_cell` ask, with the remembered choice. Proposals of other kinds follow ADR-0013 d.4. The confirmation as a diff (ADR-0046) waits; the card stays plain text.
3. **A run saves first.** ADR-0051 as written: each run saves the notebook first, and a run that cannot save does not run. The renderer already saves before `notebook.run`; the ADR's note saying otherwise is stale.
4. **A dirty tab is never dropped silently.** Closing a tab with unsaved text asks. The mockup page for the question is a draft, as for `files-text.html`.
5. **Manuscript build.** The Build button runs `latexmk` when it is on `PATH`, and Tectonic when it is not and Tectonic is. The app does not install a TeX toolchain in the first version (ADR-0013 d.12 waits); without either, Build says so in words, and Welcome's TeX line says what was found. The Pandoc path in `packages/writing` stays for `research build` only.
6. **OpenAlex without a key.** The request goes unsigned, with reduced limits, and Settings > Sources says so. ADR-0047 d.1 ("refuse without a key") is not applied in the first version; its open question 1 (where the key lives) is answered by the credentials store of ADR-0013 d.14.
7. **Grounded answers search first.** ADR-0029 d.2 is met by the server's label, which exists (`workbench-server/src/grounded.ts`): a grounded turn that answered without calling retrieval is shown with the "Not from the selected sources" line, never as a cited answer. No harness-side block is added.
8. **Note tags.** Tags are text, suggested from keywords and themes (ADR-0056 amendment of 2026-11-03). ADR-0030 d.2 (tag by id) waits with the Notes page.
9. **PDF text extraction.** Node-native extractors only; the calls to system `pdfinfo` and `pdftotext` are removed or made optional, so the package needs no Poppler.
10. **Binaries.** pixi is fetched on first use after the person confirms (ADR-0061); Python and ipykernel come from the pixi environment; the embedding model is fetched after consent (ADR-0018) and lexical retrieval works without it; GROBID is optional and never required by the journey.
11. **Stale records.** ADR-0005 (resolver), ADR-0040 (versions), ADR-0048 (conda wording), ADR-0053 and ADR-0060 (unit state) are corrected to what the code does, and the index in `README.md` is brought up to date, as part of closing.

## Options considered

### Option A — Finish every mockup before releasing

- **Pros:** the app matches the whole design.
- **Cons:** 28 partial and 3 unbuilt pages, many waiting on mockups of the maintainer and on the ledger thesis gates.
- **Rejected because:** it has no end date and repeats the pattern that left the journey unwalked.

### Option B — Release the command-line record tools only

- **Pros:** already passing; small.
- **Cons:** not what a researcher uses day to day; ignores the workbench, where most of the work went.
- **Rejected because:** it does not test whether the workbench is usable.

### Option C — One journey on one platform (selected)

- **Pros:** a finite list; the unknowns (packaging, real window, live agent, real files) are met first.
- **Cons:** visible unavailable controls on most screens; no ledger in the UI, which is the project's thesis; Linux only.
- **Rejected because:** not rejected.

## Consequences

### Positive

A closed list of work. The riskiest unknowns come first. Earlier decisions that disagreed now have one answer each.

### Negative

The first version shows many controls as unavailable. The ledger, the reason the project exists, is reachable only from the command line. A person on Windows or macOS cannot use it. The TeX toolchain is the person's to install.

### Neutral

Nothing out of scope is dropped; it waits behind `post-v1`.

## Compliance

**Implementation:** none when this was written. This record fixes a scope; what is built is said in the record of each item.

## Amendment of 2026-12-07 — the manuscript step is the whole path from `\cite` to the PDF

The maintainer pointed out the same day that the manuscript editor is not finished: the build ran a TeX tool and nothing else. Settlement 5 and the silence of this record about citations and values are replaced by this, for the first version:

1. **Tectonic is the default compiler, managed by the application.** It is fetched on first use after the person confirms, with the consent and task pattern of the embedding model (ADR-0018; corrected 2026-12-08: the application never fetches pixi, ADR-0061 only looks for it), and kept in the application's own folder; Kinquiria does not depend on an installed TeX distribution. Tectonic fetches the LaTeX packages a document needs on demand, so a first build needs the network and says so; without the network only what is cached builds, and the build says that in words. This is ADR-0013's "Tectonic for light installs" made the default, as the maintainer first proposed.
2. **`latexmk` is the alternative** when it is on `PATH`, for documents Tectonic cannot build (it has no shell escape). The person chooses it; the application does not install it.
3. **The build prepares the bibliography.** Before compiling, the build reads the `\cite` keys of the manuscript and of the files it inputs, resolves them against the project's libraries, and writes the generated `refs.bib` beside the manuscript (ADR-0013 d.6). It never overwrites a file it did not generate. A key that resolves to nothing is reported by name; the build still runs.
4. **The key a person types is the key they know.** A source's citation key is the key of the `.bib` it was imported with when it has one, otherwise a key derived from first author and year, made unique in the project. The key is a name for the source in manuscripts and never its identity (ADR-0008). The completion list inserts this key, so what is inserted is what the build resolves.
5. **Ledger values and notes.** The generated `gs-values.tex` with `\gsval{...}` (ADR-0013 d.6) is in the first version after the bibliography works end to end; until it is built, the application does not say that the build writes it.
6. **Still after the first version:** comments, tracked changes, ghost proposals, SyncTeX, LTeX+, texlab and the context menu, as before.

Reversible: each point can be changed by the maintainer; the points were written from the maintainer's words of 2026-12-07 and the maintainer has not read this text.

### Second amendment of 2026-12-07 — the LaTeX setup flow (owner, in their words)

Points 1 and 2 of the amendment above are replaced by this flow, which the maintainer gave:

1. **Detect.** At setup the application looks for a LaTeX environment already on the computer. If one exists, the application says which one it found and uses it.
2. **Propose when there is none.** The application proposes installing one, Tectonic by default, and offers the other main ones. What the application can install by itself without administrator rights is what it installs (Tectonic; a user-level TeX Live such as TinyTeX, if the build of that unit shows it works); for the ones that need the system's installer (a full TeX Live, MiKTeX) it gives the steps and detects the result. Nothing is fetched without the person's confirmation. XeTeX and LuaTeX are engines inside those distributions, not distributions: the engine is a choice of the build, shown where the environment is.
3. **Grammar and spelling always by LTeX.** The language server for grammar and spelling of LaTeX is LTeX. The maintainer named `valentjn/ltex`; its last stable release is 16.0.0 with LanguageTool 6.0 and it is no longer developed, so the application uses its maintained continuation, LTeX+ (`ltex-plus/ltex-ls-plus`, release 19.0.0 in 2026, MPL-2.0), which is what ADR-0013 d.6 already records. It runs offline, as a separate process, and is fetched with confirmation like the other tools. This moves LTeX+ from "after the first version" into it. LTeX checks language; it does not complete `\ref` or `\cite` (that is texlab in ADR-0013, still after the first version).

Written from the maintainer's message. Two things were not in it and are for the maintainer to confirm: LTeX+ in place of the named project, and the reading of "xatex" as XeTeX.

## Amendment of 2026-12-10 — the first version is released when every accepted record is implemented

**Maintainer's decision, 2026-12-10** (*"la v1 no va a salir todavía hasta que no implementemos todos los ADR escritos"*).

1. **The release waits.** `0.1.0` is tagged only when every accepted record of this folder is implemented. The list "What waits" of this record is no longer a list of what is left out: it is what is built after the journey works.
2. **The journey is still first.** The nine steps of the Decision stay the first acceptance, on the maintainer's project, because the rest is built on them.
3. **What exists stays.** Code that this record listed as waiting and that exists (ORCID and ROR lookups, script-rendered full text, backlinks of notes) stays reachable and is part of the first version.
4. **A later record prevails.** Where two records disagree, the later one is the decision, whether or not it is implemented, since it was written as an update of the earlier one. The settlements of this record stand where no later record says otherwise.
5. **New scope still needs a record.** Nothing is built that no record decides; a need with no record is asked of the maintainer first.
6. **The freeze of section 3 changes.** New mockup pages and new dependencies are allowed where an accepted record needs them; a defect is no longer sent to `post-v1` because it is outside the journey.
7. On 2026-12-10 every record that was Proposed was reviewed and accepted, each with an amendment of that date that says what is built and what is to build.

## Amendment of 2026-12-23: pixi

The maintainer decided that the application downloads pixi after the person confirms ([ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md), amendment of the same date). Settlement 10 stands again, and the correction of 2026-12-08 no longer applies.

## Amendment of 2026-12-24: no setting for the LaTeX tool

`tools.texEngine` (Tectonic or TeX Live) is removed. Nothing read it since the second amendment of 2026-12-07: the application finds what the computer has and uses it, and offers Tectonic when there is nothing. The engine inside a distribution is `manuscript.engine`, which stays.
