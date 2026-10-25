# Structure of a stored PDF through GROBID (#30, #153 items 5 and 6)

Done by the orchestrator directly.

## Allowed edit surfaces

packages/library/src/**
packages/discovery/src/**
packages/harness/**
odd/tasks/grobid-structure.md

## Observed

- **Library:**
  - New asset media type `application/tei+xml`, recognised by its bytes.
  - `TextBlock` gains optional `pages` and `coords` fields, so existing extractors are unchanged.
  - The `grobid-tei@1` extractor reads GROBID's TEI: title, abstract, headed sections with paragraphs and formulas, figures and tables (table cells kept as tab- and newline-separated rows), each with the PDF pages its `coords` name. The reference list and markup never leak into the text.
  - `attachFullText` can record `derivedFrom` and `extractor` on the attached asset.
  - Tests: RED (TS2339, missing media type and fields), then GREEN, 3 tests on a hand-written fixture in GROBID 0.9.1's structure.
- **Verified against three real GROBID 0.9.1 TEIs**, kept local and uncommitted (`experiments/m0-r2/private/`, copyrighted papers of 12 to 18 pages):
  - every paragraph has pages (64/64, 65/65, 68/68);
  - every range is exact, and no markup leaks;
  - 10 to 19 headings, 18 to 47 formulas, 7 to 42 figures and up to 5 tables.
- **Discovery:** `grobidFulltext` posts to `processFulltextDocument` on a loopback GROBID only, with `segmentSentences=1` and `teiCoordinates=head,s,figure,formula`. **Consolidation is off by default** (`consolidateHeader` and `consolidateCitations` set to `0`), and `consolidate: true` is reported in the result, because it makes GROBID send the parsed header and references to Crossref. That is #153 item 5's decision. A non-loopback host is refused before posting, a non-TEI answer fails, and `GrobidForm` fields may repeat. RED, then GREEN: 4 tests, and the 9 existing GROBID tests still pass.
- **Harness:** `library_extract_structure` (lazy, `doc.structure_extract_pdf`) takes the source's newest stored PDF. It stores the TEI as an asset derived from the PDF, with extractor `grobid-0.9.1+processFulltextDocument`, and attaches it as a new version whose text asset carries the page-anchored blocks. It returns counts and pages, never content. A missing PDF or an unavailable GROBID writes nothing. RED, then GREEN: 2 service tests and 1 extension test.
- **Live, in the dev container with `GROBID=1`,** on a real open PDF (Jost 2018, from the earlier experiments): `ok`, not consolidated, a 133,839-byte TEI in 152 s; 65 of 65 paragraphs with pages, every range exact, 15 pages; 14 headings, 22 formulas, 14 figures and 4 tables. The PDF never left the machine: GROBID listened on loopback inside the container.
- **Checks:** full typecheck; harness 294/0.

**Not done:** using the page anchors to build locators automatically (evidence extraction still uses pdftotext pages); table cell structure beyond plain rows; a live run with consolidation on.
