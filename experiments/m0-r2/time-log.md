# M0 round-2 time log

Wall-clock per article, whole agent pipeline (extraction, drafting, reference freezing, checks,
blind review), per the frozen protocol. The 300 s gate is a criterion of the audit, not a
soft target: overruns are recorded with their cause, never absorbed.

Shared setup (not charged to any article): GROBID container start 19 s; the round-2 scripts were
written and the protocol frozen before the first article clock started; the CropBox coordinate
fix to `scripts/check_locators.py` happened during meyerforsting2019's run and is charged there
(it is shared infrastructure, but the protocol charges wall time, so it is charged to the article
whose clock was running).

| Article | Clock | Within 300 s? | Cause of overrun |
| --- | --- | --- | --- |
| meyerforsting2019 | 696 s (+29.4 s extraction charged from the pre-clock smoke run) | **No** | CropBox-vs-MediaBox coordinate bug found in the quote search and fixed mid-run; decide.mjs import path error; first blind-reviewer launches refused/errored (harness gate + one subagent start error) |
| shen2005 | 623 s | **No** | Two `gentle-ai-worker` launches failed at model level (0 tool calls each) before inline execution; parent orchestration waits between steps |
| cui2023 | 232 s | **Yes** | Clean run with the fixed scripts |

Per-step timestamps live in `results/.clock-<slug>` (start) and the conversation/tool records;
`results/<slug>-grobid-run.json` and `-pdftotext-run.json` carry per-tool wall seconds.

## Recorded costs (tool wall seconds, from run records)

| Article | GROBID | Notes |
| --- | --- | --- |
| meyerforsting2019 | 29.4 | cold-ish first call after container start |
| shen2005 | 2.7 | warm container |
| cui2023 | 2.7 | warm container |

## What hurt

1. **Coordinate systems are not portable across PDFs** (meyerforsting2019): GROBID boxes are
   CropBox-relative while poppler's `-bbox-layout` words are MediaBox-relative; this paper's
   CropBox is inset (8.5, 8.5). Round 1 never noticed because Jeon's crop equals its media box.
   The fix (per-page offsets from `pdfinfo -box`) is now in `scripts/check_locators.py`.
2. **Authoring-script adaptation bug**: the adapted `author_locators.py` first emitted one quote
   selector per block instead of one per link; caught by the first observations run (similarity
   1.0 but `elsewhere`).
3. **Reviewer-launch plumbing**: `gentle-ai-verify` is gate-refused without a named high-risk
   item; `jd-judge-a` errored at start; two `gentle-ai-worker` launches errored at model level.
   All work continued inline with `jd-judge-b` as the fresh blind reviewer.
