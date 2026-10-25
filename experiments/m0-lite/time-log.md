# M0-lite time log

Minutes per activity. Researcher time and agent time are kept apart: the gate is about the researcher's cost, and agent wall-clock time is not human effort.

## Researcher

| Activity | Minutes | What hurt |
| --- | --- | --- |
| Paper selection (copying candidates, choosing the substitute) | _to fill_ | |
| Reviewing drafted cases | 0 | Not reviewed |
| Freezing `references.json` | 0 | Delegated to the agent ("haz eso tu por mi"); see amendment 3 |
| Recording semantic/method/reproduction checks | 0 | Done by a blind reviewer subagent and scripts |
| Reconciling results against references | | |

## Agent (wall clock, informational)

| Activity | Seconds | Notes |
| --- | --- | --- |
| GROBID image pull (one-time setup) | 549 | 1.19 GB, `0.9.1-crf` |
| Extraction run (`scripts/extract.py`) | 146 | GROBID 39.5 s of it; the rest is container start and pdftotext |
| Case drafting and locator authoring | not measured | Several iterations: poppler's XHTML is not well-formed XML; a gap-tolerant matcher started quotes at a stray earlier "the"; a transcription difference (`M0` vs `M 0`) cut matches short; a cross-column quote produced one rectangle over both columns |

## Round 2 (affected-case rerun, T9)

Not under the round-2 per-article budget gate: this rerun corrects round-1 findings on the same paper, it is not one of the new articles. Per-activity wall clock was not measured; the mechanical steps (render, resolve, decide) are sub-second scripts and the blind review was one subagent run (`jd-judge-b mvcehs4y-2-gyj4`).
