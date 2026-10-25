# M0 round-2 protocol (frozen before any round-2 output)

**Frozen:** 2026-10-17, before any round-2 extraction, case drafting, check or review output.
**Inherits:** the round-1 protocol (`odd/tasks/srh-m0-spike.md`, amendments 1–3), ADR-0006
procedure `locator-validity.adr-0006` v2 (structural selectors per media type), the ADR-0001
amendment and `../m0-lite/semantic-procedure.md` (`semantic-support.m0-r2` v1).
**Question:** do the round-1 corrections hold on several papers with diverse layouts, under a
frozen per-article time budget, with the agent doing the whole audit?

## Papers (selected from the user's store `_tmp_/papers/`)

| Slug | Source file | sha256 (prefix) | Pages | Layout | Why |
| --- | --- | --- | --- | --- | --- |
| shen2005 | Wind Energy - 2005 - Shen - Tip loss corrections… | `dd7d7c8b…` | 19 | Wiley 2005, 566×737 pt, two-column | Older typesetting; different page size; handoff candidate |
| meyerforsting2019 | wes-4-369-2019.pdf | `3ed20dd2…` | 15 | Copernicus WES, single-column | Very different layout family; handoff candidate |
| cui2023 | 1-s2.0-S0045794922001936-main.pdf | `a0818ec9…` | 19 | Elsevier CompStruct 2023, two-column | Same journal family as round 1 but a different paper; handoff candidate |

Excluded from the store: `.pptx` slides, a 139 MB book, non-paper documents. Full texts stay in
gitignored `experiments/m0-r2/private/<slug>-paper.pdf` (hashes in `papers.json`).

## Per-paper case design (4 links each, frozen in advance)

1. **V1, V2 — two valid quoted claims.** Real supporting passages, correct structural address.
2. **X1 — misplaced locator (constructed).** A real quote recorded with a wrong page number.
3. **X2 — non-entailing overstatement.** Correct locator; the claim asserts more than the passage.

Ambiguous claim terms get a declared scope in the reference file, written before judging
(ADR-0001 amendment). Claims are agent-authored and so are the expectations: they remain author
expectations, NOT independent human references (round-1 amendment 3 carries over).

## Procedures (no new freezes mid-run)

- **Locator validity:** decided mechanically by `packages/core` `decideLocatorValidity` from
  observations produced by `scripts/check_locators.py` (GROBID sentence coordinates for the quote
  search, poppler-independent authoring). No verbatim gate.
- **Semantic support:** one fresh blind reviewer subagent per paper, judging under
  `semantic-support.m0-r2` v1 with the declared scopes; permitted files only (blind input, run
  output if any, the procedure, the paper PDF/TEI); self-reports what it read.
- **References:** frozen per paper before that paper's check/review outputs; never edited after.

## Budget (the frozen gate criterion)

- **300 seconds wall-clock per article**, covering extraction, case drafting, reference freezing,
  checks and blind review. Shared setup (GROBID container start, script preparation) happens
  before per-article timing starts and is not charged to any article.
- Real start/end timestamps are recorded per activity in `time-log.md`. Wall time is not replaced
  by zero-human-time claims. If the budget expires, work on that article stops: partial evidence
  is kept and reported as incomplete, never silently extended.
- The recorded interpretation from round 1 stands: whole-pipeline wall time per article.

## Honest-reporting boundaries

One paper per slug, four diagnostic cases each: this estimates nothing about papers or
disciplines in general. Blindness is instructed, not enforced. A pass does not permit a
population reliability claim; it permits, at most, cautious continuation of the roadmap.
