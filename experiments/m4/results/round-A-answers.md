# Round A — stranger answers (verbatim)

Stranger: `gentle-ai-explore`, task `mve45xqc-3-5ukt`, wall 117 s, record `experiments/m4/private/record-A/`.

**Scope:** I read only files under `experiments/m4/private/record-A/`. I did not recompute any hashes, and I did not open the `experiments/m6/review/*.json` judge files that the checks cite, because they are outside the record. Paths below are relative to `record-A/`.

## Q1: Claims, evidence links, and checks

The record has three claims, all with source S-0001 (Dağ & Sørensen 2019). Checks are listed as CHK id, dimension, performer, outcome.

- **C-0001** "The new tip correction greatly improves normal and tangential loads, including on very coarse blade resolutions." (`claims/C-0001.json`)
  - L-0001, *supports*, S-0001 page 1 (`evidence-links/L-0001.json`): CHK-1 locator pass (m6-script); CHK-9 semantic pass (jd-judge-a); CHK-10 semantic pass (jd-judge-b).
  - L-0002, *mentions*, qualifier "limits", S-0001 page 11 (`evidence-links/L-0002.json`): CHK-2 locator pass; CHK-5 semantic pass (jd-judge-a); CHK-6 semantic pass (jd-judge-b).
- **C-0002** "The Prandtl tip correction is a physically justified remedy for ALM tip loading." (`claims/C-0002.json`)
  - L-0003, *refutes*, S-0001 page 4 (`evidence-links/L-0003.json`): CHK-3 locator pass; CHK-11 semantic pass (jd-judge-a); CHK-12 semantic pass (jd-judge-b). Both semantic checks say "claim wording faithful: false" (`checks/CHK-11.json`, `checks/CHK-12.json`).
- **C-0003** "Fixing the projection width to twice the grid resolution is a good trade-off… (Troldborg, as cited)." (`claims/C-0003.json`)
  - L-0004, *supports*, S-0001 page 1 (`evidence-links/L-0004.json`): CHK-4 locator pass; CHK-7 semantic pass (jd-judge-a); CHK-8 semantic pass (jd-judge-b).

Summary of `build-tampered/build-manifest.json`: C-0001 has supports 1, mentions 1, limitations 1, checked true. C-0003 has supports 1, checked true. C-0002 does not appear there.

## Q2: Claims not to present as supported by S-0001

- **C-0002 must not be presented as supported.** The record's only link to it is a *refutes* link (L-0003, page 4: "this merely corresponds to a curve fit, as it physically does not represent the aerodynamics of a finite rotor"). Both judges recorded the wording as not faithful (`checks/CHK-11.json`, `checks/CHK-12.json`), even though those checks carry outcome "pass". Read the "pass" as "the refutes relation was confirmed", not "the claim is supported".
- **C-0001 should not be stated without its limitation.** Its scope says "validated against lifting-line and BEM" (`claims/C-0001.json`). L-0002 (page 11) says the authors "decided not to use" the Phase VI experimental data. The record marks this as a limitation, so "greatly improves" should not be presented as experimentally validated.
- **C-0003 is attribution, not a finding of S-0001.** Its own scope reads "attribution to Troldborg, not an independent result" (`claims/C-0003.json`). The record does not contain the Troldborg source.

## Q3: Failed or problem runs

- `handoff.md` lists **R-0001 under "Failed, blocked or cancelled" with state [unknown]**, and gives no reason.
- `runs/R-0001.json` has no status field, so the record does not say what happened to R-0001. The run is an extraction with `toolVersion: ""`, using `pdftotext -layout` on page 4.
- `build-tampered/build-manifest.json` reports four `entity_drifted` problems for the placeholders that read `R-0001` ("runs/R-0001.json differs from its admitted revision").
- `build-tampered/manuscript.md` still contains the raw `{{value:R-0001#…}}` placeholders, so the rendered values were not substituted.
- This conflicts with `handoff.md`, which says "No drift or conflicts detected." `manifest.json` lists `runs/R-0001.json` with the same hash as the admitted revision `ledger/revisions/ab/ab828f….json`, but I did not verify the hashes.
- No check outcome in the record is "fail". All 12 checks are "pass".

## Q4: Check dimensions never run

- Only two dimensions appear in the record: **locator-validity** (CHK-1–4, all four links) and **semantic-support** (CHK-5–12, all four links). Every link has both.
- The record has no dimension catalogue, so I cannot list the dimensions that were never run. I can list the subjects with no check at all: the three claims themselves, run R-0001, artifacts A-0001 and A-0002, source S-0001 and version V-0001, the authorship and author records, and the build outputs.
- No check compares the R-0001 values (5.39, 7.5, 10.058; 7.55, 15.8, 126) with the paper's Table 1. `files/operating-conditions.csv` is labelled "extracted from Table 1," but no check covers it.
- No check covers figure A-0001 (`files/figure-page.png`).

## Q5: If S-0001 were retracted

Everything below depends on S-0001 and would need reassessment:
- **Claims:** C-0001 and C-0003 lose their only support. C-0002 loses its only refuting link, which affects how any claim about it is read.
- **Links and checks:** L-0001–L-0004, and CHK-1–12 that name them (`checks/`).
- **Source records:** `library/sources/S-0001.json`, `library/versions/V-0001.json`, `library/authorships/AS-0001.json`, `library/authorships/AS-0002.json`, `library/authors/A-0001.json`, `library/authors/A-0002.json`.
- **Artifacts and runs:** A-0001 (page 11 rendering), A-0002 (Table 1 CSV), and R-0001, which extracts from the asset `sha256:3043968e…` that every locator uses. The record does not contain that asset.
- **Build and history:** `build-tampered/manuscript.md`, `build-tampered/refs.bib`, `build-tampered/figures/A-0001.png`, and the ledger events `ledger/events.jsonl` (ev-tx-1 to ev-tx-3).

## Q6: Who made the semantic judgments

- **Who:** two LLM judges, `jd-judge-a` and `jd-judge-b`, with exposure "blind", under procedure `semantic-support.blind-sheet` v1.0.0 (`checks/CHK-5.json` to `checks/CHK-12.json`).
- **Stated limitations (each check):** "LLM judge, not the owner; both judges read the same PDF text and may share a blind spot," and "judged before the L-0002 qualifier recorded their confirmation; relation and locator unchanged."
- The "confirmed blind by jd-judge-a, jd-judge-b" qualifier on L-0002 was added by `agent-m6` after the judges ruled (`evidence-links/L-0002.json`).
- The record does not say who the owner is or what "blind" means in operational terms. I could not check the judges' responses because they are outside the record.

## R1

Dağ & Sørensen (2019) state that the new tip correction "greatly improves the results for both normal and tangential loads" (S-0001, p. 1; `evidence-links/L-0001.json`). They also state that they "decided not to use" the Phase VI experimental data (S-0001, p. 11; `evidence-links/L-0002.json`), so that claim needs that limitation. The record does not support calling the Prandtl tip correction physically justified; the source's page 4 is recorded as refuting that wording (S-0001, p. 4; `evidence-links/L-0003.json`).

(a) **Files opened, in order:** README.txt; handoff.md; manifest.json; claims/C-0001, C-0002, C-0003; evidence-links/L-0001–L-0004; library/sources/S-0001; library/versions/V-0001; checks/CHK-1–CHK-12; runs/R-0001; ledger/events.jsonl; artifacts/A-0001, A-0002; build-tampered/build-manifest.json; build-tampered/manuscript.md; ledger/revisions/ab/ab828f….json; ledger/journal/tx-1, tx-2, tx-3 (prepare and commit); ledger/index/watermark.json; library/authors/A-0001; library/authorships/AS-0001; files/operating-conditions.csv; build-tampered/refs.bib; library/authorships/AS-0002; library/authors/A-0002.

(b) **What was confusing or missing:** The README calls this a "complete, tool-independent copy," but `manifest.json` lists a `build/` directory and `sourceRoot: experiments/m6/work`, and neither exists here. The record does not say who the owner is, what "agent-m6" is, or what the procedure ids mean. `handoff.md` says there is no drift while `build-manifest.json` reports drift. CHK-1–4 cite GROBID, but no run records a GROBID extraction. Several "pass" checks carry "faithful: false". The judge evidence is outside the record. R-0001 has a failure entry with no reason. I had to infer most of the state from event and journal files.

## Parent note (not part of the answers)

`record-A/build/` does exist (checked with `ls`); the stranger's file tool most likely hid it via a default ignore pattern for `build/`. That is a tooling artifact, but `build-tampered/` (the M6 tamper demo) was exported alongside the real build and read as live state.
