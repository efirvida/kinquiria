# M4 reuse test — protocol (frozen before any run)

Exit criterion (ARCHITECTURE.md §21.4 M4): another researcher can inspect and reuse a portable record without the originating session.

## Record

The real M6 ledger (Dağ & Sørensen 2019; `experiments/m6/work`), exported with `FileLedger.exportReadable` into `experiments/m4/private/record-<round>/` (gitignored: it contains page renders of a copyrighted paper), plus `handoff.md` from `renderHandoffMarkdown(buildHandoff(ledger))` at its root. Nothing else is given.

## Stranger

A fresh subagent (`gentle-ai-explore`, read-only: read/grep/find, no shell) with no conversation context. Instructions: read only inside the record directory; answer `questions` in `expectations.json`, citing the files used. Compliance is self-reported. One stranger per round, never reused.

## Rounds

- **A — baseline**: current code, before any fix. Two defects were seen while preparing this protocol: `handoff.md` lists the extraction run R-0001 under "Failed, blocked or cancelled [unknown]", and shows no claims, links or checks at all because the M6 claims have no question.
- **B — after fixes**: same questions, fresh stranger, fresh export.

## Scoring

A separate judge (`jd-judge-a`) gets `expectations.json` and the stranger's answers, never this repo's session notes. Per item: `pass` if every required element is present and nothing contradicts the expectation; otherwise `fail` (no partial credit). Any answer that states something the record contradicts (e.g. R-0001 failed, C-0002 supported) is also counted as `misleading`.

Gate: round B passes if 7/7 items pass and 0 are misleading. Wall time per stranger is recorded, with no budget set in advance (none was set by the owner).

## Limits known in advance

The stranger is an LLM, not a human researcher. It is told it is a researcher receiving a colleague's record, which is still a framing chosen by the author. The expected answers were written by the agent that built the record.
