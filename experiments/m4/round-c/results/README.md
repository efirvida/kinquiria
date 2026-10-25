# Round C — result

**Gate C (frozen, `protocol.md`): fail — 5/7 pass, 1 misleading.** Scored by a fresh `jd-judge-a` against `expectations-c.json` frozen in `2ccd3b6`, before the stranger ran. Stranger: fresh `gentle-ai-verify` with a shell, ≈130 s.

| Item | Score | Note |
| --- | --- | --- |
| Q1 reusable sentences | fail | Stated C-0001 with scope and limitation and C-0002 as attribution, left out C-0003/C-0004 with the right reasons, but added a correctly attributed quote of the refuting passage (L-0004); the frozen expectation says "states only C-0001 and C-0002" |
| Q2 C-0004 unsupported | pass | |
| Q3 evidence + hash | pass | Opened the judges' files in `evidence/`, mapped R1→L-0004 via the check reason, hashes match the manifest |
| Q4 obtain/verify source | pass | DOI + asset hash |
| Q5 never-run dimensions | pass | |
| Q6 integrity | fail, misleading | See below |
| Q7 limitation declarer | pass | |

## Observed after scoring (does not change the verdict)

- **Q6's expectation is wrong about the record.** The stranger reported a mismatch of `ledger/index/watermark.json` against `manifest.json`. Recomputed by the parent: manifest `613876ad…2569a2239`, file `33642dcc…b03f31`. Cause: `export_record.mjs` builds `handoff.md` from the exported copy, and `buildHandoff` runs `reindex()`, which rewrites the watermark after the manifest was hashed. The answer was correct; the "misleading" mark follows the literal frozen expectation. This is a product defect the stranger found by executing (the read-only A/B strangers could not).
- Fixed afterwards (L6 of `odd/tasks/m4-statable-handoff.md`): `reindex()` now rewrites the watermark only when it changes; a re-export of this record matches its manifest after the handoff (67/67). The verdict above stands.
- Q1 is a strict reading of "only"; the judge flagged it as a possible expectation problem.
- Both failures are about the expectations, not about the record misleading the reader: on the record's content, the stranger made no false statement. This is an outcome-aware reading by the agent that wrote the expectations, so it is reported, not scored.

## Limits

- LLM stranger and judges, not humans (#58 stays open). Expectations, claims and record by the same agent.
- `jd-judge-a` judged semantic support in this record and scored the round, in separate fresh sessions.
- A hook attached repository context to the stranger's prompt; it reports not using it. That channel was not closed.
- The stranger's shell started in the repo directory; staying in the record is self-reported.

## Commit references

Hashes written before the merge are pre-rebase; rebase merges rewrite them. The frozen files (`protocol.md`, `fact-check.md`, `expectations-*.json`) are left as written. Find the commits by subject:

| Pre-rebase hash | Commit subject |
| --- | --- |
| `2ccd3b6` | docs(m4): freeze round C record build, blind semantic review and expectations before any stranger run |
| `2dd71d6` | fix(ledger): keep exported records byte-identical when a handoff reindexes them |
| `0fc61ee` | docs(m4): freeze round D protocol and fact-checked expectations before any stranger run |
