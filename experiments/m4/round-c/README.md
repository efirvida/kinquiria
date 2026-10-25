# M4 reuse test, round C — record inputs

A real ledger record on a paper other than the M6 one. Agent-authored, no independent verifier.

## Paper
- A. R. Meyer Forsting, G. R. Pirrung, N. Ramos-García (2019), *A vortex-based tip/smearing correction for the actuator line*, Wind Energ. Sci. 4, 369–383.
- DOI `10.5194/wes-4-369-2019` and the title are read by the script from page 1 of the text layer (DOI on the header line, title under the licence line); the script aborts if they differ from these values.
- File: `_tmp_/papers/wes-4-369-2019.pdf` (gitignored, never copied into git), 15 pages, text-layer PDF.
- sha256: `3ed20dd2d466640b26fef219fbb96c40d8e04c048d4404b86d5188175a9b46a4` (equals the M0 round-2 entry `meyerforsting2019` in `experiments/m0-r2/papers.json`).
- Why: it is in the M0 round-2 set, single-column with a clean text layer (quotes survive extraction), and it states both clear results and explicit limits, so a reuser has something to discriminate. Same topic family as M6 but a different paper and authors.

## Rebuild
```text
pnpm -C packages/ledger build   # only if dist is stale
node experiments/m4/round-c/build_record.mjs _tmp_/papers/wes-4-369-2019.pdf experiments/m4/private/round-c-work
```
Deterministic, no LLM. Writes the ledger and library (S-0001, V-0001, three authors, 4 claims, 5 evidence links, 5 locator-validity checks) to the workdir (gitignored under `experiments/m4/private/`), and rewrites `blind-sheet.md`, `key.json` and `responses.template.json` here. Rerunning gives the same key hash.

## GROBID
The second extractor is the local GROBID at 127.0.0.1:8070. It was **not reachable** when the record was built, and no container was started. Per the M6 rule a blind second extractor gives `inconclusive`, never `pass`: all 5 locator checks are `inconclusive` (pdftotext places every quote on its declared page; GROBID did not confirm). Rebuilding with GROBID up can turn them into `pass` or `fail`.

Unlike M6, the page of each link is declared by hand and the check compares the quote against that page, instead of deriving the page from pdftotext itself.

## What is agent-authored
Claims, scopes, relations, quotes, pages and the `limits` qualifier (`by: agent-m4c`, unreviewed) were all chosen by the agent. Nothing has been judged by anyone else yet. The semantic-support checks do not exist in the record; they would come from blind judges answering `blind-sheet.md`.

## Blind review inputs
- `blind-sheet.md`: claim, scope, page and passage per link, shuffled with a fixed seed; no relation or qualifier shown. The key hash is fixed in the sheet.
- `key.json`: item → link, claim, declared relation and qualifier. Judges must not open it.
- `responses.template.json`: `{reviewer, date, items: {R1: {relation, limit, claim_faithful, note}, …}}`.

## Limits
- One paper, one session, one author of claims; the discrimination design (supported, limited, attributed, contradicted, weakly supported) is the agent's own.
- A weakly-supported link is a judgment call: judges may call it `mentions` or `supports`; the key records what the agent declared, not truth.
- No run or artifact entities (no extraction run recorded); only claims, links and locator checks.
- The protocol and reuse questions are frozen separately and are not in this directory.
