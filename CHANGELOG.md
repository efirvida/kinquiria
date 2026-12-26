# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-08

First version of the desktop app (scope: ADR-0066). Not tagged for publication until the maintainer publishes it.

### Added

- Project layout (ADR-0067): a project is a folder with `.kinquiria/project.yaml`; ledger, default library, notes, proposals, settings and records of kept outputs live under `.kinquiria/`, hidden from the Files tree and refused by the file methods and the agent's file tools. One module (`@kinquiria/core` `layout.ts`) owns every path.
- Migration of an earlier project on open, after confirmation: journal, backups, rollback, resume.
- Notebooks, manuscripts and maps are found by file type anywhere in the project, through one cached scanner.
- Notes listed, read and edited in Maps and notes, with revision-checked saves.
- Manuscript editor: LaTeX build (latexmk, Tectonic, XeLaTeX), generated `refs.bib`, the `\kq` macros for kept figures, tables, ledger values and source passages (ADR-0068), an Insert submenu in the editor's context menu, and the editor's context menu as the mockup draws it, on one shared menu component.
- Paper acquisition from open sources: one declared source list including OpenAlex locations and PubMed Central, redirects followed with a host-only cookie jar, every attempt recorded; an accepted manuscript is its own version kind.
- Licences of the shipped dependencies recorded (ADR-0069).

### Changed

- ADR statuses and index corrected against the code; ADR-0042 and ADR-0068 accepted.
- `node-forge` and `undici` raised through overrides (Dependabot, #217).

### Known limits

- The migration has been run on copies, not on the maintainer's real projects.
- Several open-access copies sit behind a Cloudflare challenge and are reported as blocked.
- No installer has been published or tested on a clean machine.

## [Unreleased]

### Changed

- The README is written for researchers. How the code is organised is in `ARCHITECTURE.md`, and guides and reference pages for contributors are under `docs/`.
- The forms for issues begin with one for ideas, in plain words.

### Removed

- `docker/`: the development container and the model checks that ran in it. The application starts from source with `pnpm ui`, and the automatic checks never used it. Reading a PDF's structure with a GROBID service still works if you run one yourself.

### Added

- Logo update: the written name in the lockups now starts with the logo's
  brush K and carries the same dry-brush texture; the icon gains a data curve
  that climbs to the quill. The logo sources stay in the local
  (unversioned) `design/` working folder.
- `ARCHITECTURE.md`: the packages, how a request travels, where data lives, the
  agent, the interface and the security boundaries. The reasons are in the
  decision records under `docs/decisions/`.
- Repository foundation: monorepo layout, toolchain pinning, CI with a runtime
  matrix, issue forms including a dedicated falsation-gate form, and the
  milestone plan with binary exit criteria.
- `packages/core`: check dimensions/outcomes, revision references and
  structural locators (PDF, JSON Pointer, CSV, plain-text fragments).
- `packages/ledger`: recoverable transactions, drift detection, conflict
  preservation, revision-bound checks, lineage/impact, readable export and a
  resumable handoff listing open checks, branches and compute runs.
- `packages/library`: one normalize–resolve ingestion path (BibTeX, RIS,
  CSL-JSON, provider JSON, extracted references) with a rebuildable citation index.
- `packages/compute`: grant-bound, recoverable Runs; only a simulated backend.
- `packages/writing`: manuscripts with pinned placeholders that fail closed on
  drift, disclosed counter-evidence and limitations, generated bibliography,
  document schemas, and refusal to attribute a claim to a source that refutes it.
- `packages/cli`: the `research` command — `check` (drift and conflicts, writes
  nothing), `handoff` (Markdown or JSON) and `build` (manuscript), with exit
  codes 0 ok, 1 record problems, 2 usage error or not a ledger.
- One case for each milestone of ADR-0003, failures included. Their results are
  in the decision records they led to.

### Notes

- Unreleased experimental prototype. Minimal CLI only; no Pi integration yet. Each
  milestone has run once, with open questions (ADR-0003, ADR-0006).
