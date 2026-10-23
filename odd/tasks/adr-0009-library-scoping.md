# ADR-0009 — library scoping (#16)
Objective: record ARCHITECTURE.md §22.3–§22.3.1 (OQ16) as an ADR, with alternatives, the reference-identity argument and cross-references.
Branch: `docs/adr-0009-library-scoping`, from `main`. Authorization: owner handoff `odd/handoff-system-ready.md` (front 5), unattended.

## Specs

- **S1** — Context, decision, options with rejection reasons, consequences (#16 criterion 1).
- **S2** — The reference-identity argument stated explicitly: `library_id` in the identity dissolves the "two sources of truth" objection (#16 criterion 2).
- **S3** — §22.3.1 cross-referenced, both ways (#16 criterion 3). Next free number: 0009 (0001 is taken).

## Tasks

- **T1** | S1–S3 | parent | done — `docs/decisions/0009-named-libraries-with-resolution-path.md`; links from `docs/decisions/README.md`, ARCHITECTURE.md §22.3.1 and OQ16 in §22.6

## Log

- **L1** — Documentation only, so there is no RED. Structural check: the ADR follows `0000-template.md`, the README table lists it, and ARCHITECTURE.md links it twice.
  - **Sources.** The predecessor's `ADR-008`/`ADR-009`/`Option F` are cited only through the quotes already in §22.3. No action on the predecessor repository (#33).
  - **Status.** Accepted design intent, not implemented. `git grep` finds no `library_id` or `library://` in `packages/`. The ADR says so, and that multiple libraries wait for demand, which M5 did not show (M5 closed as not activated, L6).
