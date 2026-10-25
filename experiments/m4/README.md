# M4 reuse test — can a stranger use the record without the session?

Protocol and expected answers were frozen in commit "docs(m4): freeze reuse-test protocol…" before any run; `expectations.json` sha256 `dcf09981…dcb59` is the anchor (`protocol.md`, `expectations.json`). The record is the real M6 ledger, exported with `exportReadable` plus `handoff.md` (`node export_record.mjs <ledgerRoot> <round>`; output in gitignored `private/`). Each round used a fresh read-only subagent with no context as the "stranger", and a separate judge scored its answers. Answers are kept verbatim in `results/round-*-answers.md` and scores in `results/scores.json`.

## Result: gate **fail** (6/7 in round B; the frozen gate is 7/7)

| Round | Code | Passed | Misleading | Wall |
| --- | --- | --- | --- | --- |
| A, baseline | "docs: report observed milestone outcomes…" | 4/7 | 1 | 117 s |
| B, after fixes | "feat(ledger): show every claim…" | 6/7 | 0 | 105 s |

Round A showed three real defects, and all were fixed in "feat(ledger): show every claim…":
- `handoff.md` listed the extraction run R-0001 as "Failed, blocked or cancelled [unknown]".
- Claims that are not linked to a question were invisible, so the M6 handoff showed none of the 3 claims, 4 links or 12 checks.
- The M6 tamper demo (`build-tampered/`) lived inside the ledger root and was exported as live state.

The handoff now lists every claim with its links, qualifiers and revision-bound checks. It flags a claim that is refuted and has no support, names the dimensions never run with a short catalogue, and shows runs with no compute status as recorded rather than failed.

R1 (write reusable sentences) failed in both rounds for the same two reasons:
- The stranger reused C-0002's refutation as a sentence.
- It stated C-0001's limitation without the BEM/lifting-line scope.

The handoff shows that scope, so this is not a missing-data defect. The expectation is strict, and the second stranger's sentence about C-0002 is faithful to the source. Both observations were made after seeing the outcome, so they do not change the verdict.

## Other observations (not scored)
- Strangers' file tools hid `build/` (default ignore patterns), so they reported files as missing. All 68 files in `manifest.json` exist in the record.
- A claim's own "checks on current revision: none" line was read as "unchecked", although its links' checks are listed just below it. The wording could point to the links.
- Not in the record: the judges' response files (`experiments/m6/review/`) and the source PDF. The strangers could not check quotes or the judges' raw answers.

## After #57 (product changes, not a new round)
`feat/m4-statable-handoff` addresses the three observations above: a Statements section (C-0001 and C-0003 `statable` with scope/limitation/page, C-0002 `do not state`), the judges' response files copied into the export under `evidence/`, sources with DOI and PDF hash, and reworded empty check lines. Checked by re-exporting the M6 record (`node export_record.mjs experiments/m6/work 57-check`, private). No stranger was run on it: the round A/B result and the gate verdict stand. A round C needs new questions on another paper, frozen first.

## Limits
The strangers are LLMs, not human researchers. They were read-only, with no shell, so reuse was tested by reading and writing text, not by running tools on the record. Both used the same agent profile. Compliance with "read only the record" is self-reported. The expected answers were written by the agent that built the record. There is no second host.
