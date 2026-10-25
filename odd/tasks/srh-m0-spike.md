# srh-m0-spike — M0-lite: dogfood the contract on one real paper

Locator: `odd/tasks/srh-m0-spike.md`. **Status: executed; verdict REVISE** ([report](../../experiments/m0-lite/results/report.md)), with the limits of amendment 3. Materials live in [`experiments/m0-lite/`](../../experiments/m0-lite/README.md). Tracker: [`odd/tasks/m0-dogfood.md`](m0-dogfood.md).

## Why this replaced the 12-case study

The previous M0b asked for blind and exposed reviews, counterbalanced operators, and an equal-output comparison between a manual workflow and "the system". That is a multi-person study. Its comparison arm also needed a system that does not exist before M1. A gate that cannot be run never opens, and the project keeps producing documents instead of evidence.

M0-lite asks a smaller question that one researcher can answer: **can the contract of ADR-0001 and ADR-0006 express a real audit, without false assurances and without false rejections, at a cost the researcher accepts?** The comparative study is deferred, not dropped (see [Deferred](#deferred)).

## Milestones

- **M0a — guarantee contract.** Settled in design: [ADR-0001](../../docs/decisions/0001-scoped-versioned-checks.md) (four dimensions, four outcomes, no global `verified`) and [ADR-0006](../../docs/decisions/0006-structural-locators.md) (structural locators, asymmetric quote evidence), expressed as types and validators in `packages/core`. M0b can falsify it.
- **M0b — dogfood falsification.** The nine frozen cases below, on one real paper, with frozen human references and a time log.

## Materials

| Item | Decision |
| --- | --- |
| Paper | Jeon, Lee, Lee & Bathe, *The MITC3+ shell element in geometric nonlinear analysis* (Comput. Struct. 146, 2015), see `experiments/m0-lite/asset.json`. Two-column and technical, so it stresses page, figure/table and text locators |
| Asset | The exact PDF bytes, identified by SHA-256. The PDF and its full-text derivatives stay out of git (publisher copyright); the repository keeps hashes and retrieval instructions |
| Extraction | GROBID `0.9.1-crf` via podman, pinned by image digest, producing TEI with coordinates. `pdftotext` is run on the same pages only as the spike's baseline |
| Ledger | Hand-written JSON using `packages/core` contracts: `Locator` (W3C selectors) and `CheckRecord`. No ledger implementation |
| Scripts | Kept in `experiments/m0-lite/scripts/`, with their executed version, inputs and outputs. Nothing is deleted after running |

## Roles and order

1. **Author (agent).** Drafts the claims, evidence links, locators and challenge variants. A constructed challenge is labelled as constructed, never attributed to the paper.
2. **Reference (researcher).** Before any check output exists, the researcher records the expected outcome per case and dimension, with reasons, in `references.json`, and freezes it with a commit. Later amendments keep the original and the reason.
3. **Checks.** Locator validity runs mechanically (GROBID coordinates + fuzzy quote search + `decideLocatorValidity`). Semantic support, reproduction and methodology are recorded by the researcher in `CheckRecord`s, so the question is whether the format holds them, not whether an agent automates them.
4. **Comparison.** Check outputs against the frozen references, case by case.

## Nine frozen cases

Two valid controls, the six challenges named in the review, and one case that directly targets the spike's failure.

| ID | Case | Expected distinction |
| --- | --- | --- |
| C1 | Valid claim; correct locator; the passage supports it | Locator `pass`; semantic support `pass`; other dimensions `not_run` with reasons |
| C2 | Valid claim located only by a figure or table region, no quote | Locator `pass` with the limitation "structural only" |
| X1 | False locator: a real quote pointed at the wrong page (the spike's true positive) | Locator `fail` as misplaced, because the quote is found elsewhere |
| X2 | Non-entailing citation: correct locator, the passage does not imply the claim | Locator `pass`; semantic support `fail` |
| X3 | Reproducible invalid method: a deterministic local script over values from the paper, with a deliberately invalid method | Execution reproduction `pass`; methodological assessment `fail` |
| X4 | Changed version: the asset bytes change after checks were recorded | Old checks stay historical; for the new revision they are inapplicable and `not_run` until re-run |
| X5 | Simultaneous support and refutation: one claim with a supporting and a refuting link | Both links and their checks remain visible; no single status |
| X6 | Overinterpreted null result: "no difference" claimed where the paper shows only absence of evidence | Semantic support `fail` or `inconclusive`, never `pass` |
| X7 | Real claim whose text a plain-text extractor breaks (see amendment 2) | Locator `pass` or `inconclusive`, **never `fail`** |

**Amendment 1 (2026-10-15), before any check output:** the paper changed from Ko, Lee & Bathe (2017), the paper of the reverted spike, to Jeon et al. (2015), because the former was not available locally. Same element family and layout. Consequence: the spike's page-12 measurement cannot be reproduced on the same paper; X7 tests the same failure mode on this one.

**Amendment 2 (2026-10-15), before any check output:** on this paper `pdftotext` default mode does not interleave columns. Over the 189 GROBID sentences of 10+ words (`results/pdftotext-contiguity.json`), 72% survive intact in default mode after NFKC and hyphen normalization (57% without), 75% in `-raw`, 20% in `-layout`; the remaining breaks are formulas, figure text and page breaks. X7 therefore uses a real sentence that crosses from page 9 to page 10, where the running header interrupts it in plain text. The spike's claim that `pdftotext` fails "in any of its four modes" does not reproduce here; normalization, not column order, dominates verbatim matching on this paper.

**Amendment 3 (2026-10-15), before any check output:** at the researcher's request ("haz eso tu por mi"), the agent that authored the cases also wrote `references.json`. These are author expectations, not independent human references. Consequences: locator validity still tests the mechanical check against constructed ground truth; semantic support and methodological assessment are produced by a blind reviewer subagent (no references, no design notes, no knowledge of which cases are constructed), so they are not compared against themselves; the time criterion is not evaluable because the researcher set no budget. The verdict must state these limits. The locator procedure also gained a v2 (sub-sentence quote windows) before any output; v1 still runs unchanged.

If a case cannot be built from this paper, do not substitute it after seeing outputs. Record the gap and amend the protocol with a reason.

## Measurements

- **Time log** (`time-log.md`): minutes per activity (selection, extraction, drafting, reference, checking, reconciliation), plus a one-line "what hurt" for each.
- **Locator errors:** false rejections (a real locator judged `fail`) and missed misplacements, against the references.
- **Expressiveness:** every place where the format could not hold a judgment without a hack, quoted.
- **Extractor baseline:** for X7's page, the longest contiguous fragment of the claim sentence in `pdftotext` and in GROBID output, to reproduce or refute the spike observation with retained materials.

## Decision gate

Before running, the researcher writes down the time they consider acceptable for an audit of this size; it is part of the frozen references.

| Verdict | Rule | Next action |
| --- | --- | --- |
| **Go** | All nine cases are expressible; zero locator false rejections; X1 detected; no `pass` that contradicts a frozen `fail`; time within the frozen budget | M1, with the observed costs as input |
| **Revise** | A bounded contract or tooling problem with a plausible repair, or time over budget with an identified cause | Amend the ADR or the tooling; freeze again; rerun only the affected cases |
| **No-go** | The contract cannot express the audit, or produces misleading assurances with no bounded repair | Stop ledger work and revisit the thesis |

One paper and nine cases are diagnostic. They do not estimate reliability across papers or disciplines.

## Deferred

The comparative study moves to after M1, when a system exists to compare: blind versus exposed review, shared-error cases between agents (former X7), unjustified causality (former X3), and equal-output manual versus system workflows at full lifecycle cost. Its design from the previous protocol is kept in git history (`24e6052`).

## Execution safety

Authorized: reading the PDF from the path the researcher provides, copying it into the gitignored `experiments/m0-lite/private/`, running the pinned GROBID container locally with no network beyond the image pull, and running local scripts. Not authorized: cloud processing, model downloads beyond the GROBID image, or publishing the PDF or its full-text derivatives.

## Tasks

| Task | State | Evidence |
| --- | --- | --- |
| T1 — Obtain the paper and record its hash and retrieval instructions | done | `asset.json` |
| T2 — Run GROBID and the `pdftotext` baseline; retain outputs | done | `extraction/*.json`, `results/pdftotext-contiguity.json` |
| T3 — Draft the nine cases and the reference template | done | `cases/`, `references.json` (blank), `cases/procedure.json` (frozen) |
| T4 — Researcher freezes `references.json` and the time budget | done, delegated | Written by the agent as author expectations (amendment 3); no time budget |
| T5 — Run locator checks; researcher records the other dimensions | done | Locator checks mechanical; other dimensions by a blind reviewer subagent; `results/checks.json` |
| T6 — Compare against references; issue go/revise/no-go | done | **Revise**: `results/report.md`, `results/comparison.json` |
