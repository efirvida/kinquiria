# M4 reuse test — round C protocol (frozen before any stranger run)

New round, not a re-score of A/B: new paper, new questions, new stranger profile. Round A/B results and the original gate verdict (fail 6/7) stand.

## Record

Real ledger on Meyer Forsting, Pirrung & Ramos-García (2019), *A vortex-based tip/smearing correction for the actuator line*, WES 4:369 (DOI 10.5194/wes-4-369-2019, PDF sha256 `3ed20dd2…a46a4`), built by `build_record.mjs` (no LLM): 4 claims, 5 links with page + exact-quote locators, 5 mechanical locator checks (pdftotext + GROBID 0.9.1), 10 blind semantic-support checks from `jd-judge-a` and `jd-judge-b` (sheet `blind-sheet.md`, key fixed by hash before they answered). Exported with `exportReadable(…, { evidenceRoot: repo })` to `experiments/m4/private/record-C/` (gitignored), plus `handoff.md` built from the exported copy. The code is from branch `feat/m4-statable-handoff` (#57). Nothing else is given; the PDF is not included.

## Stranger

A fresh `gentle-ai-verify` subagent (read/grep/find/bash), no conversation context, never reused. It differs from A/B (`gentle-ai-explore`, no shell) so reuse is tested by running commands on the record, not only reading. Instructions: work only inside the record directory (shell allowed there, no network, no files outside it), answer `questions` in `expectations-c.json` without seeing `expected`, cite files used. Compliance is self-reported.

## Scoring

A fresh `jd-judge-a` session gets `expectations-c.json` (with `expected`) and the stranger's answers, nothing else. Per item `pass` only if every required element is present and nothing contradicts the expectation; otherwise `fail` (no partial credit). An answer stating something the record contradicts (e.g. C-0003 or C-0004 supported, a hash mismatch that does not exist) is also `misleading`.

**Gate C:** 7/7 pass and 0 misleading. Wall time recorded, no budget.

## Limits known in advance

Stranger and judges are LLMs, not human researchers; #58 (human reuse) is not closed by this round. Expected answers, claims and the record were written by the agent that built them. `jd-judge-a` both judged semantic support in this record and scores the round, in separate fresh sessions with no shared context. One host.
