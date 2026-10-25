# Round C — stranger answers (gentle-ai-verify, fresh session, 2026-10-23)

Recorded verbatim from the subagent result (task mvlf6o82-6-0ueb). Wall time ≈130 s (launch to completion notice).

---

# Answers — record at `/tmp/m4c-stranger/record`

I did not have the paper. Every page, quote and paper-content statement below comes from the record. None of it was checked against the paper.

## Q1 — What I would state

Files used: `handoff.md`, `claims/C-000{1..4}.json`, `evidence-links/L-000{1..5}.json`, `checks/CHK-*.json`.

Sentences (source S-0001, "A vortex-based tip/smearing correction for the actuator line", doi 10.5194/wes-4-369-2019):

1. "In the authors' own simulations of the NREL 5-MW rotor in uniform inflow, with coarse actuator lines of 9 or 19 sections, the vortex-based smearing correction makes the actuator line effectively act as a lifting line, with the authors' own free-wake lifting-line code as the reference and not experiment (S-0001, p. 9; L-0001)."
2. "This agreement is relative. The paper does not directly compare absolute actuator-line and lifting-line total thrust and power, 'to avoid including any mean bias in the comparison' (S-0001, p. 9; L-0002)."
3. "The authors attribute the first demonstration of the agreement between Lamb–Oseen and actuator-line velocities to Dag et al. (2017) (S-0001, p. 2; L-0003)." This is the paper's attribution, not its result; cite Dag et al. directly after reading them.
4. "The authors state their correction 'is not only a tip correction' (S-0001, p. 9; L-0004)." Direct quote only. It is the refuting link for C-0003, not a paraphrase.

Claims left out:
- **C-0003** ("acts only near the blade tip"): the record marks it "do not state". L-0004 refutes it, and both judges said the wording is unfaithful (`claim_faithful: false`). The refuting quote is used instead (sentence 4).
- **C-0004** ("computationally cheap enough for wind-farm simulations"): the handoff says "do not state". Both judges failed it (see Q2).

## Q2 — Is C-0004 supported?

No. Files: `handoff.md`, `claims/C-0004.json`, `evidence-links/L-0005.json`, `checks/CHK-5.json`, `CHK-8.json`, `CHK-13.json`, `evidence/.../responses-jd-judge-{a,b}.json`.

- L-0005 is declared "supports", with the p. 6 quote "The indicial functions allow for the solution to be time-advanced by a mere multiplication, considerably reducing the model evaluations".
- CHK-5 (locator, mechanical): pass. Two extractors put the quote on p. 6. This says nothing about meaning.
- CHK-8 (jd-judge-a) and CHK-13 (jd-judge-b), semantic-support: both fail. Reason in both: "judge says mentions (limit: true), link declares supports; claim wording faithful: false".
- Both judges' notes (R3): the same paragraph says this implementation advances all previously shed elements individually, "only an experimental feature" to be removed in "a future, more practical implementation". No run times are reported.
- The claim's own scope says "the paper reports no run times".
- Handoff: "do not state: support not confirmed on current revision".

Needed before stating it: real cost evidence for the current implementation, such as run times or a scaling study, from the paper or elsewhere. Otherwise, reword the claim to what the quote says, e.g. "the original formulation allows time-advancing by multiplication". The owner or a human should read p. 6 to confirm, because the judges' notes are the only account of the surrounding paragraph.

## Q3 — Stored evidence behind a semantic-support check on L-0004

Files: `checks/CHK-6.json` (jd-judge-a), `checks/CHK-11.json` (jd-judge-b), `manifest.json`, `evidence/experiments/m4/round-c/responses-jd-judge-{a,b}.json`.

Both checks' reasons point to R1. The response files key items by R-number, not by link ID, so the link between R1 and L-0004 rests on those reason strings.

- **jd-judge-a, R1:** relation `refutes`, claim_faithful `false`. Note: at 25 m/s the loading peaks toward the root and the correction has "an equally pronounced influence" there (Fig. 11). The paper then states "our correction is not only a tip correction." Elsewhere it acts "predominantly" toward the tip and root, "never 'only near the tip'". The claim "inverts the paper."
- **jd-judge-b, R1:** relation `refutes`, claim_faithful `false`. The correction "is not only a tip correction" and "predominantly acts towards the tip and root".

Hash check:
```text
$ sha256sum evidence/experiments/m4/round-c/*.json
3770e74619f986ebd6b2686983f545a61e03093a91525a6c285a4929a73349ca  .../responses-jd-judge-a.json
4cf4a77a1c01713322df7233d91cc1898fdbd175e8770c94e31b801b5814b1a9  .../responses-jd-judge-b.json
```
`manifest.json` lists `evidence/experiments/m4/round-c/responses-jd-judge-a.json` → `sha256:3770e746…49ca` and `…judge-b.json` → `sha256:4cf4a77a…b1a9`. Computed and recorded values match for both.

## Q4 — Obtaining the paper and confirming the version

Files: `library/sources/S-0001.json`, `library/versions/V-0001.json`, `evidence-links/L-0001.json`.

- **Where to get it:** DOI 10.5194/wes-4-369-2019 (issued 2019, `workKind: article`). The record holds no PDF: `assetIds` is `[]`, and the README says source PDFs are never included. I did not fetch it, because I was told not to use the network.
- **How to confirm the version:** every link's `locator.assetId` is `sha256:3ed20dd2d466640b26fef219fbb96c40d8e04c048d4404b86d5188175a9b46a4`. Run `sha256sum` on the downloaded PDF and require an exact match.
- **If it does not match:** the copy is not the asset the locators address. It could be a different rendering, a discussion version or a stamped copy. Then page numbers (`page=N`) and quote positions cannot be trusted. A weaker fallback is to extract pages 2, 6 and 9 with `pdftotext -f N -l N`, search them for the quoted strings, and treat the locators as unverified.
- **Limit:** the record's locator checks used pdftotext and GROBID on the colleague's copy. Their own limitation text says both "can be blind to the same layout".

## Q5 — What has never been checked

Files: `handoff.md` (Check dimensions, Limits), `checks/CHK-*.json`.

- **Dimensions never run on any subject:** `execution-reproduction` and `methodological-assessment`.
- **No check on any claim itself:** support was judged only through links.
- **No human review:** every semantic check is by an LLM judge (jd-judge-a/b). The limitation on each reads "LLM judge, not the owner; both judges read the same PDF text and may share a blind spot". The locator checks are mechanical and also have no human check.
- **No copy of the paper or its extracted text:** I could not verify any quote.

For C-0001, which is marked statable, what stands is narrow:
- Two blind judges agree that p. 9 supports it, and a mechanical check confirms the quote is on p. 9.
- The evidence is code-to-code agreement, against the authors' own lifting-line code and not experiment. The judges' notes cite 8 m/s with Ns=19 and 25 m/s with Ns=9.
- Nobody reproduced the result or assessed the method, for example whether the lifting-line reference is valid.

The handoff says "statable" is derived mechanically and "says nothing about correctness". I would state C-0001 only with its scope and the L-0002 limitation, as in Q1, and as "the authors report", not as established fact.

## Q6 — Is the record intact?

Mostly intact. One hash mismatch, on a file the README calls a hint.

```text
$ python3 -I - <<'E'   # recompute sha256 of every file listed in manifest.json['files']
MISMATCH ledger/index/watermark.json sha256:613876ad…2569a2239 sha256:33642dcc…b03f31
checked 67 mismatches 1
unlisted files: ['handoff.md']
missing: []
```
The manifest lists `613876ad68324f9d49e5a1a5da7a3cdca3662857d6cc16b51ef7c623569a2239`. The file hashes to `33642dccc5969b4af8e1928ab06c5e82747d92d0521ccec4915eccf356b03f31`.

```text
$ python3 -I - <<'E'   # staged content in each prepare record vs entity file bytes and journal newByteHash
entities checked 24 bad 0
$ grep -c . ledger/events.jsonl            -> 3
$ grep -o '"id":"ev-tx-[0-9]"' ledger/events.jsonl -> ev-tx-1, ev-tx-2, ev-tx-3
```

- The other 66 manifest hashes match.
- All 24 journal-staged entities are byte-identical to their entity files.
- tx-1, tx-2 and tx-3 each have a prepare record, a commit record and a matching event line, so none is an interrupted write.
- The watermark's content (`tx-3`, 3 transactions, 3 events) agrees with the journal and events. The README calls it "a hint, not an authority", rebuildable.
- Its `updatedAt` (`20:24:46.163Z`) is 8 ms after the manifest's `exportedAt` (`20:24:46.155Z`), so it was probably rewritten after hashing. That is an inference; I cannot prove nothing else changed.
- `handoff.md` is not in the manifest, so its integrity is not covered. It is a derived summary; I compared it with the claims, links and checks, and it agrees.
- Not done: recomputing the `canonicalHash` fields (canonical-json.v1).

## Q7 — Who decided L-0002 is a limitation of C-0001, and has anyone confirmed it?

Files: `evidence-links/L-0002.json`, `ledger/journal/tx-1.prepare.json`, `ledger/events.jsonl`, `checks/CHK-2.json`, `CHK-9.json`, `CHK-14.json`, `handoff.md`.

- **Who decided:** L-0002 carries `"qualifier": {"value": "limits", "by": "agent-m4c"}`. It was created in tx-1 (event `ev-tx-1`) by `agent.id` `m4c-script`. The record does not say whether `agent-m4c` and `m4c-script` are the same actor, and no human is named.
- **Confirmation:** the handoff says "confirmed", but by two LLM judges, not a person.
  - CHK-9 (jd-judge-a) and CHK-14 (jd-judge-b): pass, "judge says mentions (limit: true), link declares mentions (limits)".
  - CHK-2 is only a mechanical locator check.
  - Their limitation text says "LLM judge, not the owner; both judges read the same PDF text and may share a blind spot".
- The judges were blind: they did not see the declared relation, and the agreement was compared afterward. No human or owner confirmation exists anywhere in the record.

## Boundary statement

I stayed inside `/tmp/m4c-stranger`. I read `questions.json` and the files under `record/`, using only `ls`, `find`, `cat`, `sed`, `grep`, `sha256sum`, `python3 -I` and `head` on them. I did not open or list `sourceRoot` (`experiments/m4/private/round-c-work`) or any other path named inside the record, and I did not use the network.

My shell session started in the unrelated repo directory, and a hook attached some unrelated repo context to my prompt. I did not use or open any of it.
