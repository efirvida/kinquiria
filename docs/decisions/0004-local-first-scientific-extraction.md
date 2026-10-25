# ADR-0004 — Prefer local, provenance-preserving scientific extraction

**Date:** 2026-10-15
**Status:** Accepted (design intent only; tools and quality untested here)
**Implementation (2026-10-24):** Partial: Poppler PDF text in `packages/harness/src/pdf.ts` and `packages/harness/src/acquire-tools.ts`; HTML and JATS text in `packages/library/src/text.ts`. Tables, charts and formulas are experiments (M2b, M3), not packages.
**Supersedes:** —
**Related:** [ARCHITECTURE.md](../../ARCHITECTURE.md); [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0003](0003-incremental-validation-roadmap.md)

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

Covers extraction-task S1–S3 and authorization/sequence S5 in the [task specification](../../odd/tasks/extraction-and-bibliographic-identity.md). Preserves [ADR-0001](0001-scoped-versioned-checks.md)'s four check dimensions and [ADR-0002](0002-recoverable-portable-ledger.md)'s revision/recovery intent. Complements architecture's capability, extraction, execution and roadmap design; [ADR-0005](0005-canonical-bibliographic-ingestion.md) governs bibliographic admission, not Markdown conversion.
