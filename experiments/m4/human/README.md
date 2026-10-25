# M4 human reuse test (#58)

Preparation for a human reuse test of a portable record. The protocol, frozen hashes and rehearsal R1 are in [`protocol.md`](protocol.md); the task log is `odd/tasks/m4-human-reuse.md`. The packet, the expectations and the rehearsal answers are private (`experiments/m4/private/human-H/`) until the human run is scored. Status: the human run has not happened; #58 is open.

## Commit references

Hashes written before the merge are pre-rebase; rebase merges rewrite them. The frozen files (`protocol.md` and its amendment) and the task logs are left as written. Find the commits by subject:

| Pre-rebase hash | Commit subject |
| --- | --- |
| `af0cbb6` | feat(cli): add research check, handoff and build over an existing record |
| `6a50dfd` | docs(m4): record minimal CLI spec, RED/GREEN and acceptance on real records |
| `79b3e66` | docs(m4): freeze human reuse packet, protocol and expectation hashes before any run |
| `7097abb` | fix(cli): exit quietly with the command's code when the reader closes stdout |
| `33496ad` | docs(m4): record rehearsal R1 and freeze human packet v2 before any human run |
