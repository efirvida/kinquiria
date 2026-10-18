# M6 case — Dağ & Sørensen (2019), *A new tip correction for actuator line computations*

Real-paper exercise of `packages/writing` (ARCHITECTURE.md §16, §21.4 M6). Agent-authored,
no independent verifier. Reproduce: `node build_case.mjs <pdf> <workdir>` (workdir is gitignored; the PDF is not in the repo).

## What was built (all by script, from the real PDF)
- Library: source S-0001 (DOI from the first page), two authors.
- Run R-0001: Table 1 parsed from `pdftotext -layout` page 4 (tip speed ratio 5.39 / 7.55, aspect ratio 7.5 / 15.8, diameter 10.058 / 126 m). Not typed by hand.
- Artifacts: a CSV generated from R-0001, and page 11 rendered at 90 dpi (contains Figure 11; not a calibrated or cropped figure).
- Claims C-0001..3 and four evidence links with page + exact-quote locators; mechanical locator-validity checks (4/4 pass).
- Manuscript template with `value`, `claim`, `cite`, `table`, `figure` placeholders.

## Observed (see `results.json`)
- Build with Pandoc 3.7.0.2 produced **html, docx and PDF (xelatex, TeX Live 2025-11-01)** with a citeproc citation ("Dağ and Sørensen 2019"). The PDF text layer was read back (title, table, citation present); layout was not visually inspected. xelatex warns the `LaTeX` format release is older than requested.
- Schema check **fails, correctly**: no semantic-support check exists for any claim (3 × `claim_unchecked`), and C-0002 has no supporting link (`claim_unsupported`). Locator validity passing says nothing about these.
- C-0002 ("Prandtl correction is physically justified") carries `[contested: 1 refuting link]` inline: the paper itself calls it "merely a curve fit".
- Editing the run file on disk makes all four values `entity_drifted`; none leaks into the output.
- First template had a wrong field path (`phase6.…` instead of `result.phase6.…`); it failed closed with `field_missing` rather than printing a value.

## Gaps found (not fixed)
- A `mentions` link carrying a limitation (C-0001: the paper chose not to validate against Phase VI experimental data) is **not disclosed** in the manuscript; only refutation is. Uncertainty/limitation disclosure is therefore incomplete.
- Claims render as assertions in the author's voice; there is no attribution ("the paper states…"), which matters here because these are the cited paper's claims.
- `bare_number` advisory is noisy (it fires on "R-0001", "Table 1", years).
- The locator check is circular: page and check both come from the same `pdftotext`, so it can only catch gross misplacement.
- Claims, quotes and scopes were chosen by the agent; the owner has not reviewed them. A single paper, one session; no comparison with writing the same note by hand.
