# M6 case 2 — Jost et al. (2018), *Extracting the angle of attack on rotor blades from CFD simulations*

Second real-paper run of the M6 traceable-writing exercise (issue #60), after Dağ & Sørensen (2019) in `experiments/m6/`. DOI 10.1002/we.2196, PDF sha256 `f40a5e0b…ad3fe`, not in the repo; `work/` is gitignored. Agent-authored claims and links; protocol, expectations and blind sheet frozen before any judge ran (`protocol.md`, hashes at its end).

Reproduce: `node build_case.mjs <pdf> work` (GROBID 0.9.1 on 127.0.0.1:8070, warm), `node render_review.mjs`, judges fill `review/responses-*.json`, `node compare_review.mjs`, `node build_case.mjs <pdf> work` again.

## What was built (by script, from the real PDF)
- Library source S-0001 from the first page; run R-0001 parsing Table 1(A), page 8 (8 mean AoA errors, not typed by hand); a CSV artifact from R-0001; page 9 rendered (contains Figure 11).
- Claims C-0001..4 and links L-0001..5: three `supports`, one `mentions` with `qualifier: limits` (declared by the agent, unreviewed), one `refutes`. C-0002 is planted as unfaithful: it says LineAve is best along the whole blade, root included; the paper recommends SHS2 at the root.

## Observed (`results.json`, `review/comparison.json`)
- **Locator validity:** 5/5 `pass`, pdftotext and GROBID both on pages 12, 12, 14, 3, 8. A cold GROBID gave 5 × `inconclusive` on the very first run (recorded in the protocol); never counted as pass.
- **Blind semantic review:** frozen gate **PASS**. `jd-judge-a` and `jd-judge-b`, each given only the blind sheet, template and a PDF copy in its own directory outside the repo, agreed with the key on 5/5 links, matched the expected `claim_faithful` on 5/5 items and flagged C-0002 as not faithful. The judges agreed with each other on every field.
- **Second build** (with the 10 blind semantic-support checks): note schema check ok, no findings; html, docx and PDF (xelatex) ok; `research build` exit 0, 0 problems; `research check` exit 0, no drift.
- **Fail-closed demos:** editing R-0001 on disk → 3 × `entity_drifted`, nothing leaked; `{{claim:C-0002@S-0001}}` → `attribution_refuted`, nothing leaked.

## Limits
- Two papers now, both wind-energy CFD, both chosen and claimed by the agent; this is not a sample.
- The judges are LLMs of one family reading the same PDF text. Agreement between them is not independence from a shared reading, and agreeing with an agent-written key is not a human judgment. The human review of #60 is still pending (`experiments/m6-human/`).
- The planted unfaithful claim also carries the refuting link, so flagging it was helped by that passage; a subtler unfaithful wording was not tested.
- Both extractors can share a blind spot; the addressed page was found with pdftotext itself.
- No comparison with writing the same note by hand.
