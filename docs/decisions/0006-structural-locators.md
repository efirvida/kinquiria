# ADR-0006 — Locators are structural addresses expressed as W3C selectors

**Date:** 2026-10-15
**Status:** Accepted, partly implemented (2026-12-10, acceptance review). History: Proposed (pending M0-lite evidence)
**Implementation (2026-10-24):** `packages/core/src/locator.ts`; used by the PDF reader and by retrieval hits (`char=` ranges over stored text). Status is the maintainer's to change.
**Implementation (2026-12-10):** decisions 1 and 2 are built in `packages/core/src/locator.ts` (tests in `locator.test.ts`); decision 3 was not checked in this review.
**Implementation (2026-12-26):** the text of a page has the signs that the page shows, and the comparison of a quote does not mind the end of a line (`quote-match@2`): `packages/formats/src/pdf-text.ts`, `packages/core/src/locator.ts`; see the amendment of that date.
**Supersedes:** —
**Related:** [ARCHITECTURE.md, design rules](../../ARCHITECTURE.md#design-rules); [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0004](0004-local-first-scientific-extraction.md); [ADR-0003](0003-incremental-validation-roadmap.md) (M0)

## Context

The only empirical observation this project has comes from a spike that was later reverted for process reasons: it was run without being requested (commit `c4403c6`, reverted by `e0eb0cd`). Its script was deleted, so the observation cannot be reproduced and counts as **preliminary**, not validated. It was run against Ko, Lee & Bathe (Comput. Struct. 185, 2017), a two-column technical paper:

- `pdftotext` did not recover reading order on page 12 in any of its four modes (default, `-layout`, `-raw`, `-bbox-layout`). The longest contiguous fragment of a 22-word sentence was 4 words; lines from the two columns were interleaved.
- A gate requiring the verbatim quote to appear in the extracted text rejected 3 of 4 real claims. The claims were in the paper; the extractor could not see them contiguously.
- The same gate did reject a deliberately corrupted locator, where a real quote pointed at the wrong page.

Two forces follow. A false rejection is the expensive error, because it silently excludes valid evidence. But a check that looks only at structure loses the one true positive the spike observed: the corrupted page exists, so it resolves. The skeleton's `Locator` also carried a bare character `span`, which only means something relative to one extractor's output.

## Decision

A **locator** is a structural address into an exact asset revision, plus an optional textual payload. The address uses the fragment syntax of the asset's media type. It is serialized with [W3C Web Annotation](https://www.w3.org/TR/annotation-model/) selectors rather than an invented format:

| Selector | Role |
| --- | --- |
| `FragmentSelector` conforming to RFC 3778 (`page=12&viewrect=x,y,w,h`) | Structural address in a PDF: page and region of the original bytes |
| `FragmentSelector` conforming to RFC 6901 (`/output/w_tip`), RFC 7111 (`row=5`, `cell=4,1-6,2`) or RFC 5147 (`char=10,40`) | Structural address in a JSON run output, a CSV table or plain text |
| `TextQuoteSelector` (`exact`, optional `prefix`/`suffix`) | Evidence payload; matched tolerantly |
| `TextPositionSelector` (`start`, `end`) | Only valid together with the identity and version of the text representation it indexes |

**Locator validity** (ADR-0001) is decided asymmetrically:

| Observation | Outcome |
| --- | --- |
| Structural address does not resolve (missing page, region outside the page, asset hash mismatch) | `fail` |
| Address resolves, and the quote matches inside the addressed region | `pass` |
| Address resolves, the quote is not found inside the region, but it **is** found with confidence elsewhere in the same asset revision | `fail` (misplaced locator) |
| Address resolves and the quote is found nowhere | `inconclusive`, with extractor identity and version recorded. Extractor blindness is not evidence of absence |
| Address resolves and no quote was supplied | `pass`, with the limitation "structural only" recorded |
| Asset unavailable, or the check was not attempted | `inconclusive` / `not_run` |

A textual match never decides admission of a claim or link. It only contributes positive evidence, or evidence of misplacement, to the locator-validity check. Semantic support remains a separate dimension. Extraction for locators must preserve block geometry (for example GROBID TEI coordinates or Docling bounding boxes); a plain-text dump is not sufficient.

## Options considered

### Option A — Verbatim quote as a hard gate

- **Pros:** Simple; caught the corrupted locator in the spike.
- **Cons:** Its strength is bounded by the extractor. It rejected 3 of 4 real claims.
- **Rejected because:** It reproduces the silent-exclusion failure the ledger exists to prevent.

### Option B — Structural resolvability only (the reverted spike's correction)

- **Pros:** Cheap, deterministic, robust to extractor quality.
- **Cons:** It accepts an existing but wrong page, losing the only true positive observed.
- **Rejected because:** It cannot detect a misplaced locator, which M0 case X1 requires.

### Option C — Structural address plus asymmetric quote evidence (selected)

- **Pros:** No false rejection from extractor blindness, while misplacement can still be detected. The selectors are a standard used by existing annotation tools.
- **Cons:** It needs fuzzy matching, a confidence threshold and layout-aware extraction. `inconclusive` results need human attention.
- **Rejected because:** Not rejected.

### Option D — Invented locator fields (`page`, `section`, `span`)

- **Pros:** Already in the skeleton.
- **Cons:** It duplicates a solved standard, and its `span` is ambiguous across extractors.
- **Rejected because:** W3C selectors express the same information with defined semantics and interoperability.

## Consequences

### Positive

Evidence survives a poor extractor. A misplaced locator is still detectable. Locators can be exchanged with annotation tools, and character offsets are always tied to a named text representation.

### Negative

The fuzzy-match threshold is a free parameter and has to be declared and versioned with the procedure. Layout-aware extraction adds a dependency, either a container or model weights. Two-column papers may still yield `inconclusive` results that only a human resolves. Searching the whole asset to detect misplacement costs more than a local check.

### Neutral

Section, figure and table labels can still be recorded as descriptive metadata, but the resolvable address is the page and region. The threshold, the matcher and the behaviour on scanned PDFs are left to M0-lite.

## Evidence

M0-lite on Jeon et al. (2015), one paper: procedure v2 rejected 0 of 8 valid quoted locators and caught the misplaced one; the verbatim gate rejected 5 of 8. The verbatim failures came from hyphenation, math encoding, subscripts and a page break, not from column order. The gap it found, locators reaching only PDFs, is closed by the media-type selectors above (amendment of 2026-10-15). Status stays Proposed until a rerun exercises them.

## Compliance

Refines locator validity in ADR-0001 without changing its four dimensions or outcomes. Changes the first design in two points: the shape of a locator (an asset and W3C selectors), and its check (the page and region must resolve; the quote is evidence and never a gate). The spike observation stays preliminary until M0-lite reproduces it with retained materials.

## Amendment: acceptance review (2026-12-10)

**Accepted.** The sentence "Status stays Proposed until a rerun exercises them" is met: a second round on three papers of other publishers and layouts (October 2026) rejected 0 of 9 valid locators and detected all 3 constructed misplacements, while the verbatim gate rejected 3 of the 9. In that round there was one paper where the quote search called valid locators `elsewhere`; the human gates M0b and M3 (ADR-0066 settlement 4) stay open.

**Changes to the decision, to build:**
1. The similarity threshold of the quote match is a named, versioned constant, and each validity result records the version it was decided with. A result made with an older version is shown as not current, as a check is (ADR-0001).
2. A quote that matches more than one place and has no structural address to choose between them is `inconclusive`, never `pass` and never "moved" (the PDF reader's re-anchoring, ADR-0056, takes the same rule).
3. `inconclusive` is a visible item for the person to review, never drawn as a pass.

**Built 2026-12-10 (items 1 and 2):** `packages/core/src/locator.ts` names the match `quote-match@1` (`QUOTE_MATCH_VERSION`, `QUOTE_MATCH_THRESHOLD` = 1) and every validity result carries it; a quote found more than once with no address to choose is `inconclusive` (`packages/harness/src/pdf.ts`). The review assumed a fuzzy threshold; there was none: the comparison is exact after normalization, and the constant says so. A fuzzy match would be a later version. Not built: showing a result of an older version as not current (the check record has no field for it), and item 3 in the interface.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Amendment: one text of a page, and `quote-match@2` (2026-12-26)

Two things made a true quote fail its check. In papers set like those of PLOS until about 2015 the font of signs names its glyphs wrongly, so the text of the PDF has "2" for a minus, "6" for a plus-minus and "," for a less-than. And a quote taken over the end of a line kept the hyphen or the space of that end ("accord- ing", "3/ 4").

1. **The signs are corrected where the text of a page is read, once for all.** `PdfSigns` and `lineBreak` (`packages/formats/src/pdf-text.ts`) are used by the reader, the check of a passage, the text of a library and what the agent reads. The sign is told by the outline of its glyph, and only in a font without a word on the page: the drawing of a page is read when a sign not seen before appears in such a font, and not for each page.
2. **How a quote is written is conservative.** The space of the line end goes after a hyphen or a slash, and the hyphen stays: "accord-ing", "well-known". Nothing on the page tells the hyphen that breaks a word from the one of a compound, and a quote with "wellknown" would have a word that its author did not write. Only the text of a library, which has the whole document at hand, takes the hyphen out, and only when the document has the whole word somewhere else.
3. **How a quote is compared is tolerant.** `quote-match@2` compares both sides without the hyphen between two letters, without the space after a dash that touches the word before it, and without the space round a slash or a sign. "accord- ing", "accord-ing" and "according" are one. The cost is that "re-sign" and "resign" are one too; it is accepted, because the address chooses the page. A hyphen beside a figure is kept, so "10-20" is never "1020", and a sign is never dropped nor taken for another.
4. **A quote taken before is still found.** A page whose signs were corrected keeps, beside its text, the text as the PDF names it. It is looked in only when the quote is not in the first.
5. **Versions.** The comparison is `quote-match@2`, the procedures of the check are version 2 (`LOCATOR_PROCEDURES`), and the text of a library is `pdfjs-text@2`. A result of version 1 stays as it was recorded and is shown as one of an older procedure, with *Check again*. A text that `pdfjs-text@1` made keeps its bytes, its offsets and its name, and can still be reproduced; nobody's library is read again on its own. (Later the same day: the text of a library is `pdfjs-text@3`. Over 50 open papers and 1,477 of their paragraphs, version 2 kept 63 % whole, because it mixed the lines of the two columns of a page that has something across them; version 3 keeps 86 %, near GROBID, 87 %, and Docling, 88 % of a part of them, with no program to install. The columns are in `pdf-columns.ts`.)

**Not covered.** The Poppler reader and the table cells of LiteParse give the signs as the PDF names them: they do not give the outlines. A font that has both words and wrong names for signs on one page is not corrected. A word that a line breaks and that the document has nowhere else whole stays with its hyphen in the text of a library, so a search for the whole word does not find it there.

## Amendment: what is raised, and `quote-match@3` (2026-12-27)

The text of a page put what is raised on a line of its own, or ran it together with the number before it: "107 ml min" and, a line away, "−1"; and once it was brought back to its line, a value with a mark ("0.002" and note 2) read "0.0022", another value.

1. **It is written in its line with its mark**, as the text of a library already did (ADR-0018 decision 21): "ml min^−1", "0.002^2". One function writes a line for both (`written`, `packages/harness/src/pdf-lines.ts`). An exponent that comes in pieces, "−" and "2", is joined here too.
2. **`quote-match@3` compares both sides without that mark**, so "m^2", "m2" and "m²" are one.
3. **A quote taken before is still found.** A page keeps, as `before`, each other way it was read (its signs as the PDF names them, what is raised out of its line), and it is looked in only when the quote is not in the text of today.
4. **Versions.** The comparison is `quote-match@3` and the procedures of the check are version 3. A result of an older version stays as it was recorded.

Measured on 30 open articles: the lines with nothing but a loose sign went from 703 to 257 (many of those left are cells of a table), with the same letters on every page. Of 709 passages that two models had copied from the text of before, 705 are found, one more than then.

## Amendment: the spaces, and `quote-match@4` (2026-12-31)

The reader took "M1/4 [5–9]" from a page that the check read as "M^(1/4)[5–9]": two readers of a page do not agree on the space beside what is raised, and an accepted claim refused a passage that is in its source.

1. **`quote-match@4` leaves out a space that has no letter, or no figure, at both sides.** "M 1/4" and "M1/4" are one, and "[5]" may touch what is before it. The space between two words counts ("well known" is not "wellknown"), and between two figures ("10 20" is not "1020").
2. **Versions.** The procedures of the check are version 4. A result of an older version stays as it was recorded.
3. **A passage that is refused says what to do**, for each reason, in place of the reason of the record.

## Amendment 2026-12-29: the marks of a formula

**Found** by asking the agent the same questions in three languages (ADR-0018, evidence of this date): a paper says that a person has "N≈34" levels of vessels, its PDF names the sign "less", and the agent answered "fewer than 34". Two of three models saw that the sign could not be right; none could know it.

1. **Waves are told by their outline too:** one is "∼" and two are "≈". They are much wider than tall, which no letter or digit is.
2. **A mark is asked for only under a name that it cannot have.** A colon, a semicolon and an equals sign have two pieces; of one piece they are a point, a comma and a slash. An eth or a thorn has a hole; tall, narrow and without it, it is a bracket. "z" is asked too, because those fonts have the plus there. A letter is never asked for in a font that has words on the page.
3. **A quote taken before is still found:** the page keeps also what version 5 of the reader gave.

**Measured** over 75 PDFs of two libraries (biology papers): six change, and the changes of the two with most of them were read one by one and give the formula that the paper means: "V^1=6" is "V^(1/6)", "y=1:051xz0:88" is "y=1.051x+0.88". The others are the same to the last character.

**Not covered.** Letters of formulas with the name of others, and the points and brackets of the fonts that have words.
