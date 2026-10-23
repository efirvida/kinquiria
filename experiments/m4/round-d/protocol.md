# M4 reuse test — round D protocol (frozen before any stranger run)

New round after round C (fail 5/7) and the watermark fix. Rounds A–C and their verdicts stand.

## What changes from round C

- **Code:** branch `feat/m4-statable-handoff` with `reindex()` no longer rewriting an unchanged watermark (fix `2dd71d6`).
- **Questions:** seven new questions; none repeats A–C.
- **Fact-checked expectations:** every factual element of each `expected` was checked by a command on the frozen export before freezing (`fact-check.md`). Round C's Q6 expectation was wrong about the record; this step exists to prevent that.
- **Wording:** each expectation lists required elements and explicit `fail if` conditions. It no longer uses "only" to mean "no other sentence".

## Record

Same ledger as round C: Meyer Forsting et al. 2019, WES 4:369, built by `../round-c/build_record.mjs`, judges' responses unchanged. It is re-exported with the fixed code to `experiments/m4/private/record-D/` (gitignored), with `handoff.md` built from the exported copy. The same paper limits independence; a fresh stranger has not seen it.

## Stranger and scoring

- **Stranger:** a fresh `gentle-ai-verify` with a shell, given a copy of the record outside the repo and the questions without `expected`.
- **Scorer:** a fresh `jd-judge-a`, given only `expectations-d.json` and the answers.
- **Scoring:** an item passes only if every required element is present and no `fail if` condition holds; there is no partial credit. An answer is marked `misleading` if it states something the record contradicts.

**Gate D:** 7/7 pass and 0 misleading. Wall time is recorded; there is no budget.

## Limits known in advance

- **Humans:** the stranger and judges are LLMs, so #58 stays open.
- **Authorship:** the expectations, claims and record were all written by the same agent.
- **Contamination:** a hook may attach repository context to subagent prompts, and that channel cannot be closed from here. Staying inside the record is self-reported.
- **Judge overlap:** `jd-judge-a` produced semantic checks in this record and also scores this round, in separate fresh sessions.
- **Hosts:** everything ran on one host.
