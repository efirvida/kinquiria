# ADR-0004 — Prefer local, provenance-preserving scientific extraction

**Date:** 2026-10-15
**Status:** Accepted (design intent only; tools and quality untested here)
**Implementation (2026-10-24):** Partial: Poppler PDF text in `packages/harness/src/pdf.ts` and `packages/harness/src/acquire-tools.ts`; HTML and JATS text in `packages/library/src/text.ts`. Tables, charts and formulas are experiments (M2b, M3), not packages.
**Amended (2026-12-24):** printed tables and equations are read in the reader; see the amendment at the end. Charts are ADR-0082's.
**Implementation (2026-12-30):** this replaces the last sentence of the line of 2026-10-24: tables, equations and charts are read in the application. What is left is under *Not built* at the end.
**Supersedes:** —
**Related:** [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0003](0003-incremental-validation-roadmap.md)

## Context

Scientific extraction must retain inspectable evidence without making expensive generalist vision the default. Conversion to readable text, recovery of table cells, chart digitization and mathematical transcription are different tasks. None establishes scientific validity. The user reports incorrect equation extraction with `pdftotext`; no sample was supplied and that failure has not been reproduced here.

## Decision

Use this local-first escalation order, with explicit abstention at every stage:

1. Original structured data matched to the source version (supplementary datasets, native tables, TeX/MathML/JATS).
2. Local geometric or analytical heuristics on the original asset.
3. Local OCR or specialist ML on bounded regions.
4. Bounded human assistance for unresolved structure, symbols or calibration.
5. Explicitly authorized generalist vision on the minimum necessary crop, not the whole paper by default.

Preserve the original asset, version, content hash and acquisition provenance. Every derived output retains its input hash, page/bounding box or other locator, crop/transformation, tool/version, model/weights identity where applicable, settings and corrections. Record actual CPU/GPU use, elapsed time, human effort and monetary cost; unknown costs remain unknown, not zero. Local models consume compute and may be nondeterministic: retain environment, seeds where supported and observed variability. Do not label reconstruction accuracy or successful execution as scientific validity.

### Conversion boundary

[MarkItDown](https://github.com/microsoft/markitdown) is an **optional local Python process/API candidate**, not a proven improvement over or replacement for Docling. A narrow local file/stream API should return conversion output and provenance without importing a Python/model stack into the ledger. Keep dependencies minimal and optional. Evaluate locator loss explicitly: Markdown is neither scientific locator authority nor authoritative native table data.

Declare input/output paths, permissions, resource limits and allowed formats before execution. No implicit network, plugins or cloud processing; each needs an explicit, bounded grant. Keep plugin discovery disabled unless authorized. Candidate evaluation must check code licenses, model-weight terms, transitive dependencies, maintenance and format limitations separately; the repository's MIT license does not license every candidate or weight.

### Native tables versus charts

| Output | Required record | Boundary |
| --- | --- | --- |
| Native table | Cell coordinates, raw text, separately typed values, row/column headers, merged spans, units, missing values and correction history | Preserve original values; parsing does not authorize unit conversion or silent repair |
| Digitized chart | Estimated points, axes and units, linear/log scales, calibration anchors/transform, series identity, uncertainty/error bars and manual corrections | Estimates are not native measurements; retain calibration uncertainty separately from plotted uncertainty |

Keep raw PDFs/images, extracted text, table regions and chart crops alongside derived outputs. A chart-to-table artifact must expose the calibration and uncertainty needed to audit every estimated series. A native table must not be flattened into Markdown as its sole data representation.

Prospective candidates, **not adopted or benchmarked**:

| Need | Candidates/reference | Evaluation question |
| --- | --- | --- |
| PDF geometry/native tables | pdfplumber, Camelot | Do cell boundaries, headers and spans survive this document layout? |
| Scanned tables | img2table + Tesseract | Can OCR and structure recovery retain cell-level uncertainty? |
| Specialist table structure | gmft / Table Transformer, Docling | Are model terms, compute cost and structure fidelity acceptable? |
| Chart geometry/digitization | OpenCV; WebPlotDigitizer as a reference workflow | Can calibration, scales and series be reconstructed with bounded human help? |

No tool is presumed best across documents. Broader backend comparisons wait for demand at M5; the narrow M2/M3 cases do not require adopting the entire list.

### Equations

Prefer version-matched TeX/MathML/JATS. Otherwise evaluate cropped local mathematical OCR such as [pix2tex / LaTeX-OCR](https://github.com/lukas-blecher/LaTeX-OCR). Preserve raw transcription and normalized LaTeX separately, with page/bounding box, equation label, source version/hash, tool/version/model/settings, surrounding symbol definitions and human corrections. Normalization must be traceable and reversible; do not invent definitions from a successful render.

Assess three separate properties: **syntax/rendering**, **transcription fidelity to the source**, and **mathematical validity under stated assumptions**. A render checks neither the second nor the third. Rendering must be sandboxed with no arbitrary TeX shell execution or network access and with resource limits. SymPy is optional for an applicable declared mathematical check, not a required transcription dependency or a universal correctness oracle.

### Prospective acceptance examples — not executed tests

| Case | Expected outcome |
| --- | --- |
| Convert a versioned PDF to Markdown | Original hash/version remains bound; output records converter/settings and locator limitations; no inferred locator-validity pass |
| Recover a native table containing a merged header and `1.20 mg` | Retain span/header, raw `1.20 mg`, typed value and unit separately; a correction creates a new derivation, not an overwrite |
| Digitize two series on a log axis | Retain two series, calibration anchors, log scale, units and uncertainty; resulting table is labeled estimated |
| OCR an ambiguous formula crop | Retain raw/normalized LaTeX, symbol context and unresolved ambiguity; rendering success does not pass fidelity or validity |
| Request an ungranted cloud/plugin call or unsafe TeX render | Reject the operation before execution; canonical sources, authorships and citation edges remain unchanged; record the rejected request separately |
| Structured source and PDF are different versions | Do not silently substitute; retain mismatch and seek the matched source or bounded review |

M2 covers one bounded native-table case and one formula-to-LaTeX case. M3 covers one calibrated chart → table → local-analysis chain with exact execution records. All observations remain pending; this ADR authorizes no installation, execution or comparison.

## Options considered

### Option A — Generalist vision or Markdown for every extraction

- **Pros:** One convenient interface and broad format reach.
- **Cons:** Recurring cost, potential data disclosure and loss of geometry, cells or symbols.
- **Rejected because:** Convenience cannot replace structured data or version-bound locators.

### Option B — Local-first escalation with typed outputs (selected)

- **Pros:** Inspectable intermediate artifacts; targeted use of compute and human assistance.
- **Cons:** More adapters, calibration work and uncertainty reporting; local models can still be expensive or wrong.
- **Rejected because:** Not rejected; selected as intent, conditional on bounded evaluation.

### Option C — Build a universal custom extractor now

- **Pros:** Full control over outputs.
- **Cons:** Large maintenance and evaluation burden before utility is known.
- **Rejected because:** Reuse existing laboratory tools first; expand only on demonstrated need.

## Consequences

### Positive

Raw assets and typed derivations support audit and reassessment without repeating every extraction. Expensive or disclosing fallbacks require deliberate authorization.

### Negative

Local tooling, model weights and sandboxing add operational complexity. Geometry and mathematical OCR may need human corrections; some documents will remain unresolved. Retaining crops and intermediate versions costs storage, and cost measurement itself adds work.

### Neutral

The escalation policy is accepted design intent; backend selection, quality and cost advantages are untested. Revisit a default when measured fidelity, safety or full cost fails its bounded task, not because a new tool exists. Existing skeleton contracts require later alignment and are not normative implementation.

## Compliance

Preserves [ADR-0001](0001-scoped-versioned-checks.md)'s four check dimensions and [ADR-0002](0002-recoverable-portable-ledger.md)'s revision/recovery intent. [ADR-0005](0005-canonical-bibliographic-ingestion.md) governs bibliographic admission, not Markdown conversion.

## Amendment: a printed table becomes a CSV, an equation becomes LaTeX (2026-12-24)

The maintainer asked that an equation that is noted be in LaTeX, "since everything here is based on LaTeX", by rules when that is possible and by a model when it is not; and that tables become CSV files, to analyse them. This is what was built, and it chooses among the candidates above.

1. **Read from the PDF's own signs, on this computer.** No candidate of the lists above was adopted. The reader already has PDF.js, which gives each sign with its place, size and font, and each rule that is drawn. From those the structure is worked out: rows, columns and head of a table; fractions, roots, limits, scripts, accents and delimiters of an equation. It needs no weights and no Python, and it takes milliseconds.
2. **Nothing is guessed.** What is not understood is refused, with the reason in words: it has several lines, a sign that the PDF does not name, a part outside the box, or no text at all. Wrong LaTeX that looks right is worse than none.
3. **The agent reads it only when it is asked**, and only what the rules could not. The person sees the exact picture and to whom it goes before it is sent, once (as ADR-0082 does). What it answers is marked as read by the agent.
4. **A numbered equation is found on its page** by its number at the edge of the column, so it is chosen like a figure. One without a number is marked by hand.
5. **A note on an equation has its LaTeX in its words**, as `$$…$$`, drawn beside the picture of the page to compare them. Notes draw `$$…$$`; a single dollar sign in a note stays a dollar sign.
6. **A table is kept twice**, in `data/tables/`: a `.csv` with the numbers as programs read them (thousands separators out, `×10^8` as `e8`), and a `.table.json` with the cells as printed, each correction beside its printed value, the caption, and the source (file, hash, page, box). An empty cell stays empty. Units are not converted.

**Tried on** four real papers (articles of two publishers, a thesis, a long report): ten tables of ten were read right. Of the numbered equations, most of one line were read right (59 of 72 in the thesis); the rest were refused. Wrong readings that were seen while comparing by eye were corrected or are now refused; that is not a measured accuracy. A real model has not been tried on them.

**Equations of several lines, matrices and cases (2026-12-30):** they are read by the same rules, with no model. Each line and each cell is read as a formula by itself; when one is not understood, the whole is refused. Measured with 367 formulas typeset from the LaTeX of thirteen public theses, by typesetting what was read and comparing the two pages: 279 read, 88 refused, and none of those that differed was another formula when looked at one by one. The same measure found indexes of indexes, limits of sums side by side and `\mapsto` that were read wrongly on one line; they are corrected.

**Merged cells and tables over several pages (2026-12-30):** a head over a group of columns, and the name of several rows, are kept as `spans` in the `.table.json`: by the short line drawn under the group, by words that stand at the middle of the columns they are over, or by the lines of the page around the rows. When none of these says it, nothing is marked. In the CSV the words of a group are in the head of each of its columns, and the name of several rows is in each row. Tried with 101 tables of public theses typeset from their LaTeX: 92 have the rows and columns of their source, and in those no group of columns was marked wrongly; those with no line under them and words over one column only are not marked. A table goes on with the first table of the next page when that one has no caption, has the same one, or says that it is continued: the person adds its rows, heads printed again are not rows, and the file has the box of each page in `more`.

**Decided against:** a file of its own for the LaTeX of an extracted equation. It is copied to where it is written, or lives in the note on the page, which already has its place and its source; a third copy would have to be kept equal to them.
