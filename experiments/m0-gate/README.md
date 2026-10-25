# M0 gate — lineage reaches a page, and the locator gate on a negative corpus

Issues #27 (gate) and #31 (negative corpus), run on the real M6 record (Dağ & Sørensen 2019). The expectations were frozen in `expectations.json` before running. Re-run: `node run_gate.mjs <dag-pdf> <other-pdf>`, which writes `results.json`.

## Result: **fail** (5/7)

| Check | Outcome |
| --- | --- |
| G1 `lineage(C-0001)` reaches the page | pass: L-0001 page 1, L-0002 page 11 (new in this change) |
| G2 `impact(S-0001)` | pass: C-0001, C-0002, C-0003 |
| G3 page 99 of 13 | rejected: `fail`, address does not resolve |
| N1 wrong page | rejected: `fail`, quote misplaced |
| N2 wrong number (`1.5 m` → `2.5 m`) | **`inconclusive`**, not `fail` |
| N3 wrong paper | **`inconclusive`**, not `fail` |
| P1 control (real quote) | `pass` |

N2 and N3 are not a bug in the code. ADR-0006 maps "quote found nowhere" to `inconclusive` on purpose: extractor blindness is not evidence of absence. Issue #31's wording (2026-10-03) predates ADR-0006 and asks for `fail`. The frozen expectation followed the issue, so the gate fails as specified. The expectation was not changed after the run. The decision about which rule governs is the owner's.

## Limits
One paper, one other paper, and only pdftotext as the extractor. The negative cases were authored by the agent.

## Owner decision (2026-10-18)
**Keep ADR-0006.** "Quote found nowhere" stays `inconclusive`. A wrong number or wrong paper is kept out of the ledger by the promotion rule (draft claims are promoted only when locator validity is `pass`), not by turning `inconclusive` into `fail`. Issue #31 is reworded accordingly. This run stays recorded as a fail against the expectations frozen before it.
