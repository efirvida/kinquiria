# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Logo update: the written name in the lockups now starts with the logo's
  brush K and carries the same dry-brush texture; the icon gains a data curve
  that climbs to the quill. The logo sources stay in the local
  (unversioned) `design/` working folder.
- `ARCHITECTURE.md` — the complete design: requirements, the eight defining
  decisions, eleven principles, the ledger, the library tier, the extension
  architecture and the implementation order by risk.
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
- `experiments/`: one recorded case per milestone (M0 rounds 1–2, M1, M2b, M3,
  M5 PPTX, M6), including failures.

### Notes

- Unreleased experimental prototype. Minimal CLI only; no Pi integration yet. Each
  milestone has run once with open gates; see the Roadmap in `README.md`.
