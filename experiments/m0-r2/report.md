# M0 round-2 report — verdict: cautious continuation, budget fragile

Papers (from the user's `_tmp_/papers` store, frozen in `papers.json`): Shen 2005 (Wiley,
two-column, 566×737 pt), Meyer Forsting 2019 (Copernicus, single-column), Cui 2023 (Elsevier,
two-column). Protocol: [`protocol.md`](protocol.md), frozen before any round-2 output. Procedures:
`locator-validity.adr-0006` v2 and `semantic-support.m0-r2` v1, both frozen before the run
(commits `64cd7cc`, `ad84eeb`). Data: `results/<slug>-{observations,checks,comparison}.json`,
`review/<slug>-blind-output.json`, `time-log.md`.

## Limits first

- **The references are author expectations, not independent human references** (round-1
  amendment 3 carries over). The same agent lineage drafted the cases and the expectations; the
  blind reviewer is a fresh subagent with a different prompt, blind by instruction (each
  reviewer self-reported its files; one listed a directory name — disclosed in its read list).
- **Three papers, four diagnostic cases each.** This estimates nothing about papers or
  disciplines in general.
- Two of three articles exceeded the frozen 300 s budget, for recorded plumbing reasons, not
  extraction or review cost (see `time-log.md`).

## Gate

| Criterion | Result |
| --- | --- |
| All cases expressible as Locator + Check | **Yes.** 12/12 PDF locators authored; no expressiveness gap appeared |
| Zero locator false rejections | **Yes.** 0 of 9 valid locators rejected; all 3 constructed misplacements detected (`elsewhere` → `fail`) |
| No `pass` contradicting a frozen `fail` | **Yes.** The only disagreement goes the other way (see finding 3) |
| Time within the frozen budget | **1 of 3** (cui2023 232 s; meyerforsting2019 696 s, shen2005 623 s — causes recorded) |

## Findings

### 1. The structural-address contract crossed layouts only after a coordinate fix

On meyerforsting2019 the quote search misclassified valid locators (`elsewhere` with similarity
1.0): GROBID boxes are **CropBox-relative**, poppler `-bbox-layout` words **MediaBox-relative**;
this paper's CropBox is inset by (8.5, 8.5) pt. Round 1 never saw it because Jeon's crop equals
its media box. The fix (per-page offsets from `pdfinfo -box`, zero on uncropped PDFs) is in
`scripts/check_locators.py`. **A new portability gap was found and closed inside the round** —
exactly the kind of silent assumption a second layout family was meant to expose.

### 2. The verbatim gate keeps failing where the structural rule holds

Across the three papers the frozen naive verbatim baseline rejected 3 of 9 valid quoted locators
(hyphenation splits such as "vor- ticity", "one dimensional"), while the structural rule rejected
none. Consistent with round 1: the quote is evidence, never an admission gate.

### 3. One definitional disagreement, and it is informative

shen2005 E-SH3 (the constructed misplaced locator): the frozen expectation said `pass` (round-1
convention: judge a misplaced link against the quote), the fresh blind reviewer returned
`inconclusive` under `semantic-support.m0-r2` rule 3.4 ("the located portion cannot be resolved →
inconclusive"). The reviewer followed the frozen procedure; the expectation carried a round-1
convention that the procedure superseded. Locator validity (`fail`, misplaced) was agreed by
both. **Resolution:** rule 3.4 governs; the round-1 convention for misplaced links is obsolete.
No expectation was edited after the fact; the disagreement stands recorded in
`results/shen2005-comparison.json`.

### 4. The budget criterion is dominated by orchestration, not science

Warm GROBID extraction costs 2.7–29 s; the blind reviews a few minutes. The overruns came from
plumbing: a coordinate bug, a wrong import path, two worker launches that failed at model level,
and cross-article coordination waits. A 300 s whole-pipeline budget is feasible (cui2023, 232 s,
clean run) but fragile to any harness hiccup; the honest gate reading is **conditional**.

## Corrections verdict (S7)

The three round-1 corrections hold on new layouts: per-media-type structural selectors closed the
expressiveness gap (E-006's JSON Pointer, resolved by execution, in the round-2 rerun); declared
scopes dissolved the X5 conflict without manufacturing agreement; `mentions` no longer conceals
contradiction (E-005 `fail` + recorded `refutes`); computed-output semantics stayed separate from
methodology (E-006 `pass` while methodological `fail` stood). Full rerun data:
`experiments/m0-lite/results/checks-r2.json` and the round-2 section of
`experiments/m0-lite/results/report.md`.

## What this does not license

No population reliability claim, no scientific-validity claim, no claim that agent-authored
references measure truth. A pass permits, at most, cautious continuation of the roadmap (M1
integrity work) with the coordinate finding and the rule-3.4 resolution folded into the
procedures.
