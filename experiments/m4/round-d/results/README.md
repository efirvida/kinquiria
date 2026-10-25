# Round D: result

**Gate D (frozen in `0fc61ee`, `../protocol.md`): pass, 7/7 and 0 misleading.**

- **Stranger:** a fresh `gentle-ai-verify` session with a shell, about 91 s.
- **Scoring:** a fresh `jd-judge-a` session scored the answers against `expectations-d.json`. Every fact in it had been checked against the record before freezing (`../fact-check.md`).

The scorer raised two concerns without changing a score:

- **D1:** the replacement sentence cites the record's links (C-0001, L-0001, L-0002, L-0004) instead of writing "S-0001 p. 9" in the sentence. The page appears elsewhere in the answer.
- **D4:** the command body is elided ("...") in the stranger's own answer. Its invocation and output are shown.

Read strictly, either concern could have turned one item into a fail. They are reported here, and the score stands as given.

## What this round does and does not show

- **Shown:** a fresh LLM stranger with a shell used the #57 handoff and the fixed export. It told statable claims from refuted and unconfirmed ones, kept the scope and limits, found and checked the evidence, and verified the record's integrity by running commands. It made no false statement about the record.
- **Not shown:**
  - **Human reuse:** this is #58, which stays open, so M4 is not closed.
  - **Independence:** rounds C and D use the same paper. The same agent wrote the record, the claims and the expectations.
  - **Host:** there is no second host.
- **Contamination:**
  - Staying inside the record is self-reported.
  - A hook can attach repository context to subagent prompts, and that channel is not closed.
  - `jd-judge-a` judged semantic support in this record and also scored the round, in separate fresh sessions.
- **Earlier rounds:** this result does not rewrite them. A and B failed at 6/7 and C failed at 5/7.

## Commit references

Hashes written before the merge are pre-rebase; rebase merges rewrite them. The frozen files (`protocol.md`, `fact-check.md`, `expectations-*.json`) are left as written. Find the commits by subject:

| Pre-rebase hash | Commit subject |
| --- | --- |
| `2ccd3b6` | docs(m4): freeze round C record build, blind semantic review and expectations before any stranger run |
| `2dd71d6` | fix(ledger): keep exported records byte-identical when a handoff reindexes them |
| `0fc61ee` | docs(m4): freeze round D protocol and fact-checked expectations before any stranger run |
