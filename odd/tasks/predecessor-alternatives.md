# The predecessor's rejected alternatives, before it is deleted (#33)

The discontinued predecessor project is at `/home/efirvida/Desktop/dev/sciwriter-ai`. Read it only; never modify it. Its `docs/decisions/ADR-001` to `ADR-009` (about 2,900 lines) hold design decisions whose lasting value is **the alternatives they rejected, with the reasons**.

## Allowed edit surfaces

docs/predecessor/**
odd/tasks/predecessor-alternatives.md

## Deliverable

Write `docs/predecessor/rejected-alternatives.md`:

- **Header note:** the source project is discontinued, its code is not reused, and the source path and the predecessor's last commit (`git -C /home/efirvida/Desktop/dev/sciwriter-ai log -1 --format='%h %ad' --date=short`) are recorded.
- **One section per ADR:** what it decided, in one or two sentences, then **every rejected alternative** with its reason, faithful to the source and paraphrased tightly. When an ADR states no reason, write "no reason given". Do not invent reasons.
- **A final short table** mapping each alternative, where relevant, to this project's equivalent decision (`docs/decisions/0001`–`0016`, `ARCHITECTURE.md`), or "no counterpart". Only map what you checked.
- Plain English, no marketing tone; cite the source file and heading for each section.

Do not commit. Fill `## Observed` with the counts (ADRs read, alternatives extracted) and anything you could not determine. Return a summary of at most 800 tokens.

## Observed

- Read all **9 ADRs**, ADR-001 through ADR-009, in the read-only predecessor checkout at `/home/efirvida/Desktop/dev/sciwriter-ai`.
- Recorded predecessor last commit: **`c9375f1 2026-09-22`**, using the specified command.
- Wrote `docs/predecessor/rejected-alternatives.md` with **36 alternatives**. Count includes explicit non-adoptions, inapplicable candidates and prohibited approaches outside formal options lists; repeated discussion within an ADR is counted once. Deferred ideas and ADR-003's corrected bug claim are documented separately, not counted. Per-ADR counts: **4, 5, 0, 7, 4, 1, 1, 6, 8**.
- Read this project's **16 ADRs (0001–0016)** and the opening architecture sections used by the crosswalk. Every counted alternative appears in that crosswalk, with qualified differences or “no counterpart”.
- Could not determine reasons for the full RAG-Anything stack non-adoption, LycheeMem package non-adoption or PostgreSQL-specific exclusion beyond the source's broader database-replacement rationale; these say “no reason given”. ADR-003 has no explicit rejected-design list. ADR-004 contradicts itself about mem0 OSS storage requirements; both claims are retained without resolving them.
- Documentation-only work: no meaningful RED/GREEN behavior test applies; no test runner was specified. Verification uses source comparison, crosswalk coverage and working-tree/diff inspection. No predecessor files were modified and no commit was made.
