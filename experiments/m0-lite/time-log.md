# M0-lite time log

Minutes per activity. Researcher time and agent time are kept apart: the gate is about the researcher's cost, and agent wall-clock time is not human effort.

## Researcher

| Activity | Minutes | What hurt |
|---|---|---|
| Paper selection (copying candidates, choosing the substitute) | _to fill_ | |
| Reviewing drafted cases | | |
| Freezing `references.json` | | |
| Recording semantic/method/reproduction checks | | |
| Reconciling results against references | | |

## Agent (wall clock, informational)

| Activity | Seconds | Notes |
|---|---|---|
| GROBID image pull (one-time setup) | 549 | 1.19 GB, `0.9.1-crf` |
| Extraction run (`scripts/extract.py`) | 146 | GROBID 39.5 s of it; the rest is container start and pdftotext |
