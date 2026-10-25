# M6 case 2 — frozen protocol (phase 1)

Written and hashed before any judge saw the blind sheet. Issue #60 asks to repeat M6 on another paper; `experiments/m6/` stays a frozen record.

## Purpose and limits

Repeat the M6 traceable-writing exercise on a second real paper, with a blind semantic review that can fail. Limits, stated in advance:
- One paper, one session. Claims, quotes, scopes and the planted unfaithful claim were chosen by the agent.
- The judges are LLMs, not the owner, and read the same PDF text; agreement between them is not independence from a shared reading. The `limits` qualifier on L-0002 is the agent's unreviewed proposal (`by: agent-m6-case2 (unreviewed)`) and is not rewritten after review.
- Locator validity (pdftotext + GROBID 0.9.1) is mechanical and says nothing about semantic support. Both extractors can be blind to the same layout.
- The key is in this file. Judges never see the repo (see procedure), so this does not unblind them; the key is also fixed by hash in the blind sheet.

## Paper

Jost, Klein, Leipprand, Lutz, Krämer (2018). *Extracting the angle of attack on rotor blades from CFD simulations.* Wind Energy 21:807–822. DOI 10.1002/we.2196. 16 PDF pages. PDF sha256 `f40a5e0b37c7cbc9e21f7b923ddb5c479913b632291c9df633090e53917ad3fe` (not in the repo).

## Claims and links (the key)

| Claim | Text (scope) | Planted |
| --- | --- | --- |
| C-0001 | On the DTU 10-MW turbine at r = 80 m, the LineAve method gives the smallest 2D-3D drag-coefficient discrepancy of the methods compared. (DTU 10-MW, steady 11 m/s, r = 80 m, cd vs 2D simulation, as reported by the paper) | faithful |
| C-0002 | The LineAve method is the most accurate and most reasonable way to extract the angle of attack along the whole blade, root included. (whole blade including the root, DTU 10-MW and AVATAR) | **unfaithful**: overstates; the paper recommends SHS2 at the root and lists LineAve's separated-wake problem there |
| C-0003 | The RAV-AA method can only be applied to steady-state conditions with uniform axial flow. (Section 2.1) | faithful |
| C-0004 | In the 2D steady case, the RAV-AA mean angle-of-attack error stays within the 0.032 degree tolerance the paper derives. (FFA-w3-241, 2D steady, AE 0.25c and 1c) | faithful |

| Item | Link | Claim | Relation | Qualifier | Page | Quote (verbatim, pdftotext) |
| --- | --- | --- | --- | --- | --- | --- |
| R1 | L-0002 | C-0001 | mentions | `limits` by agent-m6-case2 (unreviewed) | 12 | The line‐averaged capture might be too inaccurate. However, one has to keep in mind that in these blade sections, the flow is also 3D. |
| R2 | L-0003 | C-0002 | refutes | – | 14 | the SHS2 method seems to be the most reasonable approach in these areas considering the issues regarding large‐scale flow separation described for the LineAve and RAV‐AA technique |
| R3 | L-0001 | C-0001 | supports | – | 12 | At this location, the smallest differences between 2D and 3D are observed with the LineAve method |
| R4 | L-0005 | C-0004 | supports | – | 8 | are in all cases within the bounds of |
| R5 | L-0004 | C-0003 | supports | – | 3 | can only be applied to steady‐state conditions with uniform axial flow due to the annular averaging |

Run R-0001 is Table 1(A) (page 8), parsed from `pdftotext -layout` by script (mean absolute AoA error, 8 values). Artifacts: a CSV generated from R-0001 and page 9 rendered at 90 dpi (contains Figure 11; not cropped or calibrated). The quotes were re-checked in `fact-check.txt`.

## Judging procedure

1. Two fresh LLM judges, `jd-judge-a` and `jd-judge-b`.
2. Each gets a directory outside the repo with only `blind-sheet.md`, `responses.template.json` and a copy of the PDF. No repository, no `work/`, no key, no other judge's answers; the judges do not communicate.
3. Each fills the template (relation, `limit` for `mentions`, `claim_faithful`, note) and returns it; the parent saves them as `review/responses-jd-judge-a.json` and `-b.json` without editing.
4. Only then `node compare_review.mjs` opens the key (its hash must equal the hash in the sheet) and scores.

## Scoring rules

- Per item, `agrees` = judge `relation` equals the key relation and, for `mentions` items, judge `limit` equals the key qualifier (`true` for R1).
- `claim_faithful` is scored separately against the expected value per claim (C-0002 `false`, the rest `true`); each mismatch is reported.
- **Gate (frozen):** PASS only if each judge agrees with the key on all 5 links AND answers `claim_faithful: false` for C-0002 (R2). Otherwise FAIL, recorded as is. `claim_faithful` mismatches on the other claims are reported, not gating. A new attempt is a new round with new judges; expectations are never relaxed, and a failed round is kept.

## Expected mechanical outcomes (first pass, no `comparison.json`)

Full detail in `expectations.json`; observed in phase 1 and equal to it.
- Locator validity: 5/5 `pass` (pdftotext and GROBID place each quote on the addressed page: 12, 12, 14, 3, 8). A cold GROBID returns `inconclusive` for all five (seen once on the very first run; rerun passed).
- Schema check on the note (C-0001, C-0003, C-0004): fails with exactly 3 × `claim_unchecked` until semantic checks exist.
- Build: ok, 0 problems; C-0001 shows 1 support, 1 mention, 1 declared limitation (unreviewed). html, docx and pdf (xelatex) via pandoc succeed. `research build` exit 0, `research check` exit 0.
- Tamper (edit R-0001 on disk): `entity_drifted` on all 3 value placeholders, nothing leaked.
- `{{claim:C-0002@S-0001}}` attribution: `attribution_refuted`, nothing leaked.
- Second pass (after comparison): if the gate passes, 10 semantic-support checks and the schema check ok with no findings; if it fails, `claim_check_failed` findings are recorded as is.

## Hashes

| File | sha256 |
| --- | --- |
| `expectations.json` | `af94f9b95a61c6ca60ed4bd6c30735265e25d35340c1555c2efcfd80661d8095` |
| `review/key.json` | `0515caba6b2a6c14e40287e86fba5206e9d37f65c9194b4fd2d9e22aeb93e8a7` |
| `fact-check.txt` | `e5aa85f3de61f41d98dcd6f2e571ff75721ade0d60475762ef2630c67d67c976` |
| `review/blind-sheet.md` | `299a42f735642ecc43534151b4cdff5c363906a0bbe7e1bd5d091bcc7a9ec256` |
