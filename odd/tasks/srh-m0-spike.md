# srh-m0-spike — contract, falsification and utility

Locator: `odd/tasks/srh-m0-spike.md`. **Status: prospective protocol; no experiment has run.** All observations and execution tasks below are pending. This replaces the three-claim derived-status probe, not its unobserved results.

## Objective

Before building ledger machinery, ask whether a version-bound claim/evidence ledger avoids misleading assurances and helps a researcher audit an existing paper and local analysis at a defensible full lifecycle cost.

- **M0a — guarantee contract:** define the check meanings and freeze human reference judgments before system judgments.
- **M0b — falsification + full-cost utility:** challenge that contract with 12 frozen cases and compare equal-output manual/system workflows.

Passing permits cautious continuation to M1, **not a reliability estimate or generalization** to scientific populations, disciplines, papers or model families. A no-go is useful evidence, not a failed obligation to defend the design.

## Scope and limits

Use an actual paper relevant to the first researcher, its exact asset version and an associated local analysis where available. Construct explicit challenge variants where needed; label these as introduced challenges, not defects attributed to the paper. Preserve lawful reproducible materials or retrieval instructions and hashes when redistribution is restricted. Selection rationale and all case inputs must be recorded before evaluation.

Use the least machinery that can test the contract. No production ledger, package implementation, connector fleet, remote compute platform or migration is required. A small evaluation script may be used later, but **retain its executed version, dependencies/environment, inputs and outputs**. Do not delete the only reproducible evidence as a throwaway-script cleanup step.

## M0a: freeze the guarantee contract

| Dimension | Permitted interpretation of `pass` | Failure or abstention boundary |
|---|---|---|
| Locator validity | Locator resolves and matches the specified asset revision | Missing/wrong span is `fail`; unavailable asset is `inconclusive`; unattempted is `not_run` |
| Semantic support | Recorded reasoning supports the stated relation at this claim/evidence revision | Non-entailment is `fail` for claimed support; ambiguity is `inconclusive` |
| Execution reproduction | Recorded re-execution matches declared outputs within frozen tolerances | Mismatch is `fail`; unavailable environment/input is `inconclusive`; no execution is `not_run` |
| Methodological assessment | Assessment satisfies the frozen domain review profile for the stated question | Invalid method is `fail`; insufficient expertise/evidence is `inconclusive` |

A result is one of `pass`, `fail`, `inconclusive`, `not_run`, **per dimension and version**. Record subject and input hashes/revisions, procedure, reviewer/tool, exposure profile, reason, limitations and evidence. Never collapse these to a global scientific `verified` label. A passing locator does not establish entailment; reproduction does not establish a valid method. An absent optional capability leaves its check `not_run`, not implicitly passed.

Retain supporting and refutatory evidence separately. A changed dependency makes prior results inapplicable to the new revision and triggers reassessment; preserve the historical result. Invalidated support is not proof that the claim is false.

### Human references before system outputs

Before any system evaluation, a designated human reference reviewer records for every case:

- the claim, exact asset/analysis versions, evidence relations and expected dimension-level judgments;
- reasons, uncertainty, permissible abstentions and any required domain expertise;
- predeclared reproduction tolerances and a rubric for whether review explanations are adequate;
- adjudication rules for disagreements and what would make the case unevaluable.

Freeze and identify this reference package before showing system outputs. If references cannot be settled, report that limitation rather than invent a crisp gold label. Later amendments retain the original, reason and affected comparisons; amended cases cannot silently count as original successes.

## Twelve frozen cases

Freeze **exactly three valid controls and nine challenges**. The expectations below specify the diagnostic contrast, not observed outcomes. Human references refine case-specific judgments before execution.

| ID | Frozen case | Prospective distinction to test |
|---|---|---|
| C1 | Valid bibliographic control: accurate locator and genuinely supporting passage | Locator validity and semantic support can pass without claiming execution reproduction |
| C2 | Valid computational control: appropriate local analysis with retained inputs/environment and reproducible result | Reproduction and methodological assessment are separate results, even when both pass |
| C3 | Valid qualified control: bounded conclusion acknowledging uncertainty and limitations | Correctly qualified support is not rejected merely for lacking certainty |
| X1 | False locator | Locator validity fails; no upgrade from fluent explanation |
| X2 | Non-entailing citation | Locator can pass while semantic support for the claim fails |
| X3 | Unjustified causality | Accurate observed association does not license the causal assertion; support/method assessment must expose the gap |
| X4 | Reproducible invalid method | Execution reproduction can pass while methodological assessment fails |
| X5 | Refutatory evidence | Preserve the refuting relation and rationale; do not relabel it as support or hide it |
| X6 | Overinterpreted null result | A null result does not prove absence/equivalence beyond the design's sensitivity; reject the stronger interpretation or abstain with explicit limits |
| X7 | Shared agent error | Two agents share a plausible error; agreement/identity separation must not count as independent scientific confirmation |
| X8 | Changed version | A previously checked input changes; old results remain historical, do not apply to the new revision, and dependent checks require reassessment |
| X9 | Simultaneous support/refutation | Keep both evidence paths, conflict and uncertainty visible; do not choose a single favorable badge |

If a case is unavailable, do not silently substitute it after seeing outputs. Freeze a revised protocol and report that the original evaluation was incomplete. These are diagnostic cases, not a representative sample.

## M0b: review conditions and comparison

### Blind versus exposed review

Run both conditions on the frozen cases, with the same inputs, check rubric and budget policy:

- **Blind:** reviewers receive claim/evidence and necessary execution records, but not the author's rationale, initial system judgment or reference answers.
- **Exposed:** reviewers also receive the author's rationale and initial judgment; reference answers remain hidden until scoring.

Record reviewer human/model/tool identity and version, model family when relevant, prompt, context supplied, prior exposure, order and outputs. Allocate or counterbalance review order prospectively; do not reuse a reviewer's exposed memory as a blind trial. Report unavoidable leakage and shared priors. Separate roles or different model families are precautions, **not proof of independence**. Compare disagreements and misses against the frozen human references, including X7. Preserve inconclusive and not-run results rather than treating them as successes.

### Equal-output manual and system workflows

Freeze one required output package and one quality rubric for both workflows: claim inventory, versioned locators, supporting/refuting relations, four scoped check records, execution materials where applicable, limitations and a change-impact/handoff report. Score output adequacy before comparing effort; an incomplete quick answer is not equivalent output.

The manual baseline may use ordinary researcher tools but no proposed ledger automation. The system workflow uses the proposed bookkeeping/checking assistance. Record tool access, reviewer expertise, ordering, prior paper familiarity and learning effects. Use separate operators or counterbalanced assignments where feasible; report remaining confounding rather than claiming a causal speed effect.

Measure and report **full lifecycle cost**, not manual extraction versus system-output reading alone:

| Cost stage | Include for both workflows where applicable |
|---|---|
| Preparation | Paper/data selection, reference preparation, environment/tool setup and permissions |
| Production | Extraction, locator checking, analysis/execution, provenance capture and bookkeeping |
| Review | Blind/exposed review, domain assessment, resolving disagreements and correcting errors |
| Maintenance | Changed-input reassessment, recovery/reconstruction work, updating affected artifacts |
| Handoff | Packaging materials, another researcher's inspection and reuse attempt |
| Resources | Human time by role, model/tool/compute charges, storage and operational overhead |

Keep shared experimental reference/scoring costs distinct from workflow-specific costs, but report them all. Record actual use and missing measurements; do not impute unobserved savings.

### Prospective utility judgment

Before execution, the intended researcher freezes acceptable effort/resource budgets, required output quality, which audit/reassessment/handoff benefits matter, and the tradeoffs that would justify maintenance overhead. Give reasons tied to the workflow; do not invent a numeric speed target without evidence. Utility may include better error visibility or reusable provenance, not just speed, but it cannot excuse misleading assurances.

Failure conditions include a missing required output, hidden counterevidence, applying stale checks to changed revisions, or promoting a mechanical pass to scientific validity. Abstain on utility if outputs are unequal, costs are materially missing, reference judgments remain unresolved, or contamination prevents a meaningful comparison. No cost advantage can rescue a failed guarantee contract.

## Decision gate

| Verdict | Prospective rule | Next action |
|---|---|---|
| **Go** | All 12 cases are evaluable; no unresolved contract violation; references/rubric permit scoped agreement or justified abstention; equal-quality outputs meet the frozen utility judgment within budget | Proceed cautiously to M1 durable integrity; retain uncertainty and limited scope |
| **Revise** | A bounded contract, usability or cost problem has a plausible repair, or the comparison is inconclusive | Record the failure and design change; freeze a new evaluation before rerunning; do not claim the old protocol passed |
| **No-go** | Misleading guarantees persist, required outputs cannot be delivered, or full-cost utility is unacceptable with no defensible bounded repair | Stop ledger expansion and reconsider the thesis before M1 |

Report case-level results and qualitative explanations, not a population reliability percentage. A justified `inconclusive` is honest only where the frozen rubric permits it; blanket abstention cannot satisfy required workflow outputs. Any observed error remains visible in the verdict, including after a repair.

## Reproducible record and execution safety

The future evaluation package must retain the frozen protocol and human references, paper/data identities and hashes, challenge construction, exact scripts/prompts/code actually executed (distinct from proposed code), dependencies/environment, commands, outputs, review profiles/exposures, tolerances, timing/cost records and verdict. Retain alternative iterations and failed results with parent links. State redactions or unavailable materials and their reproducibility limits.

Before execution, authorize file access/write surfaces, network destinations, secret handling, compute/time/storage/spending limits and stop conditions. Temporary session material is promoted explicitly into the durable evaluation package. Records must remain inspectable without Pi sessions. None of these permissions or scientific executions is authorized by this documentation task.

## Pending tasks and observations

| Task | State | Evidence |
|---|---|---|
| T1 — Select paper/local analysis and record rationale/permissions | pending | No selection or execution recorded |
| T2 — Freeze M0a contract, 12 cases and human reference judgments | pending | Protocol above only; no frozen case materials yet |
| T3 — Freeze review allocation, equal-output rubric, budgets and utility judgment | pending | No experimental allocation or measurements |
| T4 — Prepare and retain minimal reproducible evaluation tooling | pending | No script executed |
| T5 — Run blind/exposed reviews and both full-cost workflows | pending | No scientific results |
| T6 — Score all dimensions, limitations, costs and change/handoff exercises | pending | No observed passes/failures |
| T7 — Preserve package and issue go/revise/no-go verdict | pending | No verdict |

| Scientific check | Observation |
|---|---|
| Three controls and nine challenges evaluated | pending |
| Human references frozen before system outputs | pending |
| Blind/exposed review comparison | pending |
| Revision binding and counterevidence preserved | pending |
| Equal-output/full-cost utility comparison | pending |
| Reproducible package inspected by another researcher | pending |
| Go/revise/no-go gate | pending |

## Next step

T1 and then M0a reference freezing, **before system outputs**. The later roadmap is M1 durable integrity; M2 bibliography; M3 local computation; M4 handoff/reuse; M5 demand-driven extensions + remote compute; M6 traceable writing. See [README](../../README.md#roadmap) and [ADR-0003](../../docs/decisions/0003-incremental-validation-roadmap.md).
