# M0-lite report — verdict: REVISE

Paper: Jeon, Lee, Lee & Bathe (2015), `sha256:8006f7eb…082a`. Protocol: [`odd/tasks/srh-m0-spike.md`](../../../odd/tasks/srh-m0-spike.md) with amendments 1–3. Data: `checks.json` (33 check records, all valid under `validateCheck`), `comparison.json`, `locator-observations.json`.

## Limits first

- **The references are author expectations, not independent human references** (amendment 3). The agent that built the cases wrote them. Locator validity still tests a mechanical check against constructed ground truth. Semantic support and methodological assessment come from a blind reviewer subagent, so they are not compared against themselves. They are compared against the author's reading, not against a researcher's.
- **The time criterion is not evaluable**: the researcher set no budget and delegated the reference work.
- The reviewer's blindness was instructed, not enforced. It reported reading only the permitted files (`review/blind-files-read.txt`).
- This is one paper and nine diagnostic cases. It estimates nothing about other papers or disciplines.

## Gate

| Criterion | Result |
| --- | --- |
| All nine cases expressible | **No.** X3's link to a run output cannot be a `Locator`: the contract requires a PDF `FragmentSelector` (gap 1) |
| Zero locator false rejections | **Yes.** v2: 0 of 9 valid locators. Frozen v1: 0 rejections; its one miss (E-005, similarity 0.59) was `inconclusive`, not `fail` |
| X1 misplacement detected | **Yes.** Quote found with similarity 1.0 on page 12, locator says page 11 → `fail` |
| No `pass` contradicting a frozen `fail` | **Yes.** All 3 disagreements go the other way (expected `pass`, observed `fail`) |
| Time within the frozen budget | **Not evaluable** |

A bounded contract problem with a plausible repair, so the verdict is **Revise**, not Go. Nothing indicates No-go: the contract held the audit, apart from gap 1, and gave no misleading assurance.

## Findings

### 1. ADR-0006 does what the verbatim gate could not

| Gate | Valid quoted locators rejected | Misplaced locator (X1) |
| --- | --- | --- |
| Naive verbatim gate (reverted spike's rule) | **5 of 8** (E-001, E-005, E-007, E-008, E-011) | rejected |
| ADR-0006, procedure v2 | **0 of 8** | rejected as misplaced |

The 62.5% false-rejection rate is close to the spike's 75%, **but the cause is not column order**. On this paper `pdftotext` default mode keeps column order for 72% of sentences (amendment 2). The verbatim gate broke on:

| Locator | Where the verbatim match breaks | Cause |
| --- | --- | --- |
| E-001 / E-007 | `compu- tational` | The copied quote keeps the line-end hyphen; `pdftotext` had already joined the word |
| E-005 | `M max 2 p M 0` | Math font encoding |
| E-008 | `a 4 and b 4` | Subscripts |
| E-011 | `The iterations…` | Page break with the running header in between |

### 2. Gap 1: locators only reach PDFs

Evidence that lives in a run output (`results/x3-run.json`) cannot be located. Candidate repair: make the structural selector depend on the asset's media type. W3C `FragmentSelector` already admits other specifications, for example RFC 6901 JSON Pointer for JSON and RFC 7111 for CSV.

### 3. Semantic support needs sharper definitions

The blind reviewer disagreed with the author on 3 of 12 semantic judgments. Each disagreement exposes an undefined point, not a reviewer error:

- **`mentions` can hide a contradiction (E-005).** The passage mentions the load case and also implies the opposite of the claim. The author scored the stated relation (`mentions` holds: `pass`). The reviewer scored the content (it contradicts: `fail`). The contract does not say which reading is right.
- **Semantic support of a computed output blends into method (E-006).** The output does state 37.7, which the author read as `pass`. The reviewer judged the number physically impossible and marked semantic support `fail` as well as methodology. The dimensions were separate in the record but not in the judgment.
- **Claim scope decides refutation (E-009).** "Has an internal node" refutes a topological reading of "3-node element" but not the effective one. X5 was meant to keep support and refutation side by side; the refutation itself is contested. The claim needs a declared scope.

### 4. Revision binding worked as specified

For X4, the locator check recorded on revision v1 did not carry over to v2 (`0 of 1` applicable → `not_run`). The re-run on v2 passed.

### 5. Reproduction is not validity

X3's script reproduced its output exactly (`execution-reproduction: pass`). The blind reviewer independently judged the method invalid, citing the paper's own Eq. (32) (`methodological-assessment: fail`). A `pass` on one dimension did not leak into the other.

## Proposed revisions (not applied)

1. ADR-0006: a structural selector per media type (JSON Pointer, CSV fragments) instead of PDF only.
2. Semantic-support procedure: a `mentions` link whose content contradicts the claim must be reported, and a `refutes` link recorded; semantic support of a computed output is judged on what the output states, with physical plausibility left to methodological assessment.
3. Claim record: an optional declared scope, so that support and refutation are judged against the same reading.
4. The researcher states a time budget; ideally an independent person writes the references for a rerun of X3 and X5.

Per the protocol: amend, freeze again, rerun only the affected cases (X3, X5).

## Round 2 — corrections applied to the affected cases (T9)

The corrections were applied as proposed and frozen before any round-2 output: structural selectors per media type (commit `0e318df`), the ADR-0001 amendment with the declared claim scope and the semantic-support rules, and the frozen reviewer procedure [`../semantic-procedure.md`](../semantic-procedure.md) (`semantic-support.m0-r2` v1, commit `64cd7cc`). The case amendment and amended expectations are [`../cases/amendment-r2.json`](../cases/amendment-r2.json) and [`../references-r2.json`](../references-r2.json) (commit `eedd336`); round-1 inputs and outputs are preserved unmodified.

**Declarations frozen before judging.** C-005 is scoped to the physical vertical tip deflection under `M_max = 2πM₀` (so the paper can refute it, which is the point of X3); C-006 is scoped to the element as used in practice, after element-level static condensation (the practitioner's reading the paper itself states).

**Results** (`results/checks-r2.json`, `results/comparison-r2.json`; 7 CheckRecords, all valid under `validateCheck`):

| Judgment | Expected (frozen) | Observed | Note |
| --- | --- | --- | --- |
| E-005 semantic support | fail | **fail** | The contradiction is no longer absorbed by `mentions` |
| E-012 (`refutes`, new) semantic support | pass | **pass** | The reviewer independently proposed the refutes link (rule 3.3) |
| E-006 locator validity | pass | **pass** | JSON Pointer `/output/w_tip` resolved by execution (→ 37.699112); structural only. Gap 1 is closed |
| E-006 semantic support | pass | **pass** | Output states the asserted result; methodology stays `fail` (round 1), reproduction stays `pass` — dimensions stayed separate |
| E-008 semantic support | pass | **pass** | Under the declared effective-practice scope |
| E-009 `refutes` semantic support | fail | **fail** | No contradiction under the declared scope; the round-1 simultaneous support/refutation dissolves without manufacturing agreement — the scope decides it |

The reviewer (`jd-judge-b` subagent `mvcehs4y-2-gyj4`) was fresh and differently prompted, read only the permitted files (self-reported in `review/blind-files-read-r2.txt`), and agreed with the frozen expectations 6/6. The reviewer's J01 limitation set independently notes that `πL` is exactly the linear Euler–Bernoulli result and kept that out of the semantic judgment, which is precisely the separation the corrections were meant to enforce.

**Not claimed:** the references remain author expectations (amendment 3); blindness was instructed, not enforced; one paper, six re-judged link/dimension pairs. The round-2 multi-article runs with the 300-second budget are pending (T10–T12).
