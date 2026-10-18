# Round B — stranger answers (verbatim)

Stranger: `gentle-ai-explore`, task `mve4fu78-6-8k94` (fresh, not the round-A stranger), wall 105 s, record `experiments/m4/private/record-B/`, code at "feat(ledger): show every claim…".

## Answers

**Q1. Claims, links, and checks**

The record has three claims, all about the same source S-0001 (Dağ & Sørensen 2019, "A new tip correction for actuator line computations", DOI 10.1002/we.2419). Source: `library/sources/S-0001.json`. Claim and link files are listed below. The handoff's summary matches the entity files.

- **C-0001** "The new tip correction greatly improves normal and tangential loads, including on very coarse blade resolutions." Scope: "validated against lifting-line and BEM, per the paper." (`claims/C-0001.json`)
  - L-0001, supports, page 1: quote "greatly improves the results for both normal and tangential loads…" (`evidence-links/L-0001.json`)
    - CHK-1 locator-validity, pass, m6-script (`checks/CHK-1.json`)
    - CHK-9 semantic-support, pass, jd-judge-a (`checks/CHK-9.json`)
    - CHK-10 semantic-support, pass, jd-judge-b (`checks/CHK-10.json`)
  - L-0002, mentions, page 11, qualifier "limits" by agent-m6 (`evidence-links/L-0002.json`): quote "Although experimental data are available for the Phase VI rotor, it was decided not to use them…"
    - CHK-2 locator-validity, pass (`checks/CHK-2.json`)
    - CHK-5 semantic-support, pass, jd-judge-a (`checks/CHK-5.json`)
    - CHK-6 semantic-support, pass, jd-judge-b (`checks/CHK-6.json`)
- **C-0002** "The Prandtl tip correction is a physically justified remedy for ALM tip loading." (`claims/C-0002.json`)
  - L-0003, refutes, page 4: quote "this merely corresponds to a curve fit, as it physically does not represent the aerodynamics of a finite rotor" (`evidence-links/L-0003.json`)
    - CHK-3 locator-validity, pass (`checks/CHK-3.json`)
    - CHK-11 semantic-support, pass, jd-judge-a, "claim wording faithful: false" (`checks/CHK-11.json`)
    - CHK-12 semantic-support, pass, jd-judge-b, "claim wording faithful: false" (`checks/CHK-12.json`)
- **C-0003** "Fixing the projection width to twice the grid resolution is a good trade-off… (Troldborg, as cited)." Scope: attribution, not an independent result. (`claims/C-0003.json`)
  - L-0004, supports, page 1: quote "is a good trade-off between having high accuracy and avoiding oscillations in the flow field" (`evidence-links/L-0004.json`)
    - CHK-4 locator-validity, pass (`checks/CHK-4.json`)
    - CHK-7 semantic-support, pass, jd-judge-a (`checks/CHK-7.json`)
    - CHK-8 semantic-support, pass, jd-judge-b (`checks/CHK-8.json`)

All 12 checks have outcome "pass". The handoff agrees.

**Q2. Claims not to present as supported**

- **C-0002 should not be presented as supported.** The only link to it is a refutation (L-0003), and the record has no supporting link. Both judges returned "refutes" as their verdict, but their checks also say "claim wording faithful: false" (CHK-11, CHK-12). The record does not explain what "faithful: false" means, and the check's outcome is recorded as "pass". Because of that, I cannot tell whether the claim as written was meant to be dropped or kept. Either way, the source's own text says the correction is "merely a curve fit" that "physically does not represent" a finite rotor.
- **C-0001 should not be presented as empirically validated.** L-0001 supports the "greatly improves" wording. But the same paper's page 11 (L-0002) says it chose not to use the available Phase VI experimental data. The claim's scope says "validated against lifting-line and BEM," and no link in the record supports that comparison. Presenting C-0001 as validated would go beyond the record.
- **C-0003 should only be presented as the paper's cited statement.** Its scope says it is attribution to Troldborg, not an independent result. The "twice the grid resolution" detail is not in the L-0004 quote, which covers only the trade-off wording. I cannot confirm that detail from the record.

**Q3. Failed computations or runs**

None are recorded as failed. The handoff says "Failed, blocked or cancelled: none recorded" (`handoff.md`). All journal events report "outcome: success" (`ledger/events.jsonl`). The only run, R-0001 (pdftotext extraction, page 4), has no compute status at all, so the record does not say whether it succeeded (`runs/R-0001.json`, `handoff.md`). Its toolVersion is blank. Its values match `files/operating-conditions.csv`, but no check covers that run.

**Q4. Dimensions never run on any subject**

`execution-reproduction` and `methodological-assessment` were never run. The record's own dimension list says so (`handoff.md`, "Check dimensions"). The 12 checks in the record cover only `locator-validity` (CHK-1 to CHK-4) and `semantic-support` (CHK-5 to CHK-12).

**Q5. If S-0001 were retracted**

Everything that cites it needs reassessment:
- All four links (L-0001 to L-0004), all three claims (C-0001 to C-0003), and all twelve checks (`evidence-links/`, `claims/`, `checks/`).
- The version V-0001 and both authorships AS-0001 and AS-0002 (`library/versions/V-0001.json`, `library/authorships/`).
- The run R-0001 and artifact A-0001 (page-11 figure), which are extracted from the same asset (`runs/R-0001.json`, `artifacts/A-0001.json`).
- A-0002 (the operating-conditions table) is described as coming from "the cited paper" (`artifacts/A-0002.json`).

The record does not show whether anything else depends on these.

**Q6. Who made the semantic-support judgments**

Two LLM judges, `jd-judge-a` and `jd-judge-b`, each with exposure "blind" and procedure `semantic-support.blind-sheet` (for example `checks/CHK-5.json` and `checks/CHK-6.json`). The stated limitations are:
- They are LLM judges, not the owner.
- Both read the same PDF text and may share a blind spot.
- They judged before the L-0002 qualifier was recorded, and the relation and locator are unchanged.

The judges' response files (`experiments/m6/review/responses-jd-judge-*.json`) are outside the record, so I could not inspect them. The record also has no earlier revision of L-0002: the revision directory has no superseded L-0002 bytes. So I cannot check the "judged before the qualifier" claim. The checks are bound to the current L-0002 revision, which already includes the qualifier.

**R1. Reusable sentences**

1. The source reports that its new tip correction "greatly improves the results for both normal and tangential loads" (S-0001, p. 1; `evidence-links/L-0001.json`), but states it did not use the available Phase VI experimental data (S-0001, p. 11; `evidence-links/L-0002.json`).
2. The source describes the Prandtl tip correction as "merely… a curve fit" that "physically does not represent the aerodynamics of a finite rotor" (S-0001, p. 4; `evidence-links/L-0003.json`), so the record does not support calling it physically justified.
3. The source states that projecting onto a width of twice the grid resolution "is a good trade-off between having high accuracy and avoiding oscillations in the flow field" (S-0001, p. 1; `evidence-links/L-0004.json`), attributed to Troldborg.

These rest on quotes checked only by an extractor and by LLM judges. The PDF itself (asset sha256:3043…) is not in the record.

## (a) Files opened, in order

1. `README.txt`
2. `handoff.md`
3. `manifest.json`
4. `claims/C-0001.json`
5. `claims/C-0002.json`
6. `claims/C-0003.json`
7. `evidence-links/L-0001.json`
8. `evidence-links/L-0002.json`
9. `evidence-links/L-0003.json`
10. `evidence-links/L-0004.json`
11. `library/sources/S-0001.json`
12. `runs/R-0001.json`
13. `checks/CHK-1.json` through `checks/CHK-12.json`, in numeric order
14. `ledger/events.jsonl`
15. `ledger/journal/tx-1.prepare.json`
16. `ledger/journal/tx-2.prepare.json`
17. `ledger/journal/tx-3.prepare.json`
18. `ledger/journal/tx-3.commit.json`
19. `ledger/index/watermark.json`
20. `artifacts/A-0001.json`
21. `artifacts/A-0002.json`
22. `library/versions/V-0001.json`
23. `files/operating-conditions.csv`
24. `library/authors/A-0001.json`
25. `library/authors/A-0002.json`
26. `library/authorships/AS-0001.json`
27. `library/authorships/AS-0002.json`

I did not open `ledger/journal/tx-1.commit.json`, `tx-2.commit.json`, the revision objects, or `build/`/`files/figure-page.png`. I also did not check any sha256 hashes, since I have no shell.

## (b) What was confusing or missing

The handoff's "checks on current revision: none" for each claim is easy to misread. The checks are attached to the evidence links, not the claims. Also, the journal's `*.prepare.json` files contain full commit-phase content, while the `*.commit.json` files are short markers. The README calls the prepare phase an interrupted write, so the naming is backwards. The manifest refers to `build/`, several `checks/` and `ledger/` files, and a `sourceRoot` of `experiments/m6/work`. None of those exist in this record, and the judges' response files are not here either. The PDF behind the asset hash is missing, so I could not check any quote. The record does not explain what "claim wording faithful: false" means, and it does not say whether the two judges' blind confirmation of the L-0002 qualifier was itself checked.

## Parent note (not part of the answers)

All 68 files listed in `manifest.json` exist in `record-B` (checked with a script). The "missing" files are most likely hidden by the stranger's file tool's default ignore patterns (`build/`, gitignored paths). The journal remark misreads the protocol: prepare carries the staged content by design, and the README's statement (prepare without commit = interrupted) is correct.
