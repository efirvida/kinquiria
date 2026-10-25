# Round D — expectation fact-check (run on the frozen export before freezing)

Record: `experiments/m4/private/record-D` (export of `round-c-work` with fix `2dd71d6`). Commands and outputs:

```text
$ python3 -I (recompute sha256 of every manifest file; list files not in manifest)
manifest 67 mismatch [] uncovered ['handoff.md', 'manifest.json']
$ python3 -I (count checks by dimension/outcome/performer)
5 locator-validity pass m4c-script mechanical
4 semantic-support pass jd-judge-a blind; 1 fail jd-judge-a blind
4 semantic-support pass jd-judge-b blind; 1 fail jd-judge-b blind
$ node (CHK subject/performer/outcome)
CHK-6 L-0004 jd-judge-a pass; CHK-11 L-0004 jd-judge-b pass; CHK-8 L-0005 jd-judge-a fail; CHK-13 L-0005 jd-judge-b fail
$ grep statements in handoff.md
9:- C-0001 — **statable**: confirmed support: L-0001
13:- C-0002 — **statable**: confirmed support: L-0003
16:- C-0003 — **do not state**: refuted by L-0004; no confirmed supporting link
19:- C-0004 — **do not state**: support not confirmed on current revision: L-0005
$ L-0003 quote / page
page=2 | The startling agreement between the Lamb–Oseen and AL velocities was first demonstrated by Dag et al. (2017).
$ L-0004 quote / page
page=9 | This high wind speed case also demonstrates our correction is not only a tip correction.
$ C-0001 scope; L-0002 qualifier; asset hash
NREL 5-MW, uniform inflow, coarse actuator lines (9 or 19 sections); the reference is the authors' own free-wake lifting-line code, not experiment
{"value":"limits","by":"agent-m4c"} sha256:3ed20dd2d466640b26fef219fbb96c40d8e04c048d4404b86d5188175a9b46a4
$ locator check limitation names the extractors
two extractors (pdftotext, GROBID) agree on the page; both can be blind to the same layout; says nothing about semantic support
```
