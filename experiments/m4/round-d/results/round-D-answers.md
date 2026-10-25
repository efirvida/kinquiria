# Round D — stranger answers (gentle-ai-verify, fresh session, 2026-10-23)

Copied word for word from the subagent result (task mvlfp8y2-8-w7gr). Wall time was about 91 s, from launch to the completion notice.

---

I stayed inside `/tmp/m4d-stranger/record`, apart from reading `/tmp/m4d-stranger/questions.json`. I didn't open `manifest.json`'s `sourceRoot` path and didn't use the network. Everything below comes from the record, not from the paper.

The record contains 4 claims (C-0001 to C-0004), 5 evidence links (L-0001 to L-0005), 15 checks, 1 source (S-0001, the paper, doi 10.5194/wes-4-369-2019) and 3 ledger transactions. The paper PDF itself is not included.

## D1 — The co-author's sentence
The sentence is wrong in two ways.

**1. "Pure tip correction" is contradicted.**
- C-0003 ("acts only near the blade tip") is refuted by L-0004 (`evidence-links/L-0004.json`, page 9). The quoted text is: "This high wind speed case also demonstrates our correction is not only a tip correction."
- Both judges agree (CHK-6 and CHK-11). Judge A says the correction has "an equally pronounced influence" toward the root at 25 m/s. Judge B says the authors state it "predominantly acts towards the tip and root". Those two phrases come from the judges' notes, not from the verified quote.
- The handoff marks C-0003 "do not state".

**2. "Matches experiments" is not what the record supports.**
- C-0001's scope says "the reference is the authors' own free-wake lifting-line code, not experiment".
- L-0002 (page 9) says absolute thrust and power for the actuator line (AL) and lifting line (LL) "are not directly compared to avoid including any mean bias in the comparison". Only the effect of the viscous core is compared.
- C-0001 is limited to the NREL 5-MW rotor, uniform inflow, and coarse actuator lines with 9 or 19 sections.

A wording the record supports: "On the NREL 5-MW rotor in uniform inflow, with coarse actuator lines (9 or 19 sections), the vortex-based smearing correction makes the actuator line behave like the authors' own lifting-line code. It is not only a tip correction, and absolute loads were not compared with it or with experiment." (C-0001, L-0001, L-0002, L-0004; `handoff.md`.)

## D2 — Judges disagreeing with a declared relation
Yes, on one link only: L-0005 (claim C-0004, "computationally cheap enough for wind-farm simulations").

| | |
| --- | --- |
| Declared relation | `supports` (`evidence-links/L-0005.json`, page 6, the "indicial functions… considerably reducing the model evaluations" quote) |
| Judge A (CHK-8, fail) | `mentions`, limit = true. In this implementation all previously shed elements are advanced individually, "only an experimental feature". No run times are reported. |
| Judge B (CHK-13, fail) | The same: `mentions`, limit = true. The passage "limits rather than supports". |

The other links agreed with the judges:
- L-0001 and L-0003 are `supports` (CHK-7, CHK-12, CHK-10, CHK-15).
- L-0004 is `refutes` (CHK-6, CHK-11).
- L-0002 is `mentions` with qualifier "limits" (CHK-9, CHK-14).

Both judges also marked the wording of C-0003 and C-0004 as not faithful (`claim_faithful: false`). That didn't change CHK-6 and CHK-11, which still pass on the relation. The sources are `checks/CHK-8.json`, `checks/CHK-13.json` and the two `responses-*.json` files.

## D3 — Check counts
There are 15 checks (`ls checks | wc -l` gave 15, and `events.jsonl` has 3 lines). 13 pass and 2 fail.

| Dimension | Performed by | Exposure | Count | Outcomes |
| --- | --- | --- | --- | --- |
| locator-validity | `m4c-script` | mechanical | 5 (CHK-1 to 5) | 5 pass |
| semantic-support | `jd-judge-a` | blind | 5 (CHK-6 to 10) | 4 pass, 1 fail (CHK-8) |
| semantic-support | `jd-judge-b` | blind | 5 (CHK-11 to 15) | 4 pass, 1 fail (CHK-13) |

`handoff.md` says no check was ever run in two dimensions: execution-reproduction and methodological-assessment.

## D4 — Manifest verification
Command:
```text
python3 -I - <<'E'   # reads manifest.json, sha256 each listed file, compares
...
E
```
Output:
```text
67 files listed; mismatches: 0
not in manifest: ['handoff.md', 'manifest.json']
listed but missing: []
```
- All 67 listed files still match their recorded hashes.
- The two evidence files also match the hashes in the manifest's `evidence` list (checked with `sha256sum`), and all 10 evidence entries have status `copied`.
- The two files not covered are `handoff.md` and `manifest.json`. A manifest can't contain its own hash, and the handoff is a derived summary.
- Tampering with `handoff.md` would not be caught by the manifest.

## D5 — What rests on judgment, and what rests on a declaration
**LLM judgment (10 checks):**
- These are the semantic-support checks CHK-6 to CHK-15. They were made by `jd-judge-a` (CHK-6 to 10) and `jd-judge-b` (CHK-11 to 15), blind to the declared relation.
- Their stated limitations: "LLM judge, not the owner; both judges read the same PDF text and may share a blind spot".
- The pass or fail verdict is a mechanical comparison of the judge's relation against the declared one (the reasons read "R1: judge says… link declares…"). The relation itself is the judge's call.
- The record doesn't say which model the judges were.

**Mechanical (5 checks):** CHK-1 to 5 are quote-in-page checks, done with two extractors (pdftotext and GROBID) that could share a layout blind spot. They say nothing about meaning.

**Declarations nobody mechanically checked:**
- The relation labels (supports, refutes, mentions) and the "limits" qualifier on L-0002 were declared by `agent-m4c`. The judges only compared their own reading against them.
- The claim texts and scopes are also declarations by the author.
- The library metadata, such as the DOI, was entered manually (`origin: manual-m4-round-c`).

## D6 — The Lamb–Oseen / actuator-line agreement
- **Where:** page 2, Sect. 1.1 of S-0001 (`evidence-links/L-0003.json`, claim C-0002).
- **Exact words:** "The startling agreement between the Lamb–Oseen and AL velocities was first demonstrated by Dag et al. (2017)."
- **Attributed to:** Dag et al. (2017). It is not a result of this paper.
- **Checks:** the quote's page was confirmed by CHK-3, and both judges said `supports` (CHK-10, CHK-15).
- **How to cite:** as an attribution made by this paper. For example: "Meyer Forsting, Pirrung & Ramos-García (2019, doi 10.5194/wes-4-369-2019, p. 2) attribute the first demonstration of the agreement to Dag et al. (2017)." This is C-0002's scope, and the handoff marks it "statable".
- **Limit:** the Dag et al. paper is not in the record, so the original attribution is unverified.

## D7 — A PDF whose hash differs from the asset hash
The asset hash is `sha256:3ed20dd2…b46a4`, and every link's `locator.assetId` uses it.

**Still reliable:**
- The record's own integrity, via the manifest hashes (D4) and the ledger.
- What was claimed and declared, and what each judge wrote about the text they read (the `responses-*.json` files).
- The links' quote strings and page numbers, as recorded.

**Not reliable:**
- That your PDF has those quotes on those pages, because CHK-1 to 5 are bound to the original asset revision. You would have to search for each quote yourself.
- The semantic judgments (CHK-6 to 15) as applied to your file. The record doesn't contain the text the judges saw, and the checks don't pin the asset hash. They hold only if your PDF's text matches the original.
- The "statable" and "do not state" statuses in `handoff.md`, since they are derived from those checks.

If the quotes are found verbatim in your version, the page numbers may still differ, and the semantic checks would need to be re-run.
