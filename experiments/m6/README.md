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

## Gaps found
Closed in a follow-up commit (re-run, same case):
- `mentions` links are now disclosed: inline `[context: N mentioning link]` and the exact quotes in `build-manifest.json` (`claims[].context`). C-0001 now carries the paper's choice not to use Phase VI experimental data. Whether a mention is a limitation is still the reader's call; the relation does not say.
- Claims can be attributed: `{{claim:C-0001@S-0001}}` renders "As stated in [@S-0001]: …" and cites the source.
- `bare_number` was noisier than reported: it also scanned the *rendered* output, so substituted values counted as typed. It now scans the template and ignores ids, "Table N" and years. Result on this manuscript: 0 advisories.

Closed in a second follow-up:
- A mention can now carry a declared qualifier `{value: "limits", by}`; the render shows `[limitation: N declared by <who>]` apart from `[context: N …]`, only for `mentions` (a qualifier on a support/refutation is ignored). In this case L-0002 is declared a limitation **by the agent, unreviewed**; that classification is a proposal until the owner confirms it.
- The locator check now needs two extractors: `pdftotext` and the local GROBID 0.9.1 container (127.0.0.1:8070). Both agreed on the page for 4/4 links. Pass requires both; a second extractor that does not confirm (or is unreachable) gives `inconclusive`, a confident misplacement `fail`. The unreachable path was not exercised in this run.

Still open:
- Both extractors can be blind to the same layout, and the addressed page was derived from `pdftotext` itself, so agreement is corroboration, not independence in the strong sense.
- Claims, quotes, scopes and the limitation qualifier were chosen by the agent; the owner has not reviewed them. A single paper, one session; no comparison with writing the same note by hand.
- Semantic support is untested for every claim (the schema check still fails on it, correctly).
