# M5 demand case — native PPTX extraction

**Demand (observed, local):** of the 53 files in `_tmp_/papers/`, 52 PDFs have a usable text layer (2,187 pages,
5 near-empty divider pages, no scans), so there is **no demonstrated demand for OCR or a heavier PDF backend**.
The one file the PDF pipeline cannot read is a `.pptx` (`Aerodynamic Performance Simulation of the NREL Phase VI
Wind Turbine`, sha256 `18aa13ba…`, 13 slides). That is the concrete extension case.

**Result:** `pptx_extract.py` (Python stdlib only, no installs, no network) returns slide text, tables with spans,
notes and picture references (part, SHA-256, alt text) with `slideN/shapeM` locators and native EMU boxes.
8 unit tests on a synthetic deck (RED: missing module → GREEN 8/8). Real run: `results/phase6-extraction.json`.

**Corroboration (independent backend):** LibreOffice → PDF → `pdftotext`. Per-slide word sets agree on all 13
slides (`results/phase6-corroboration.json`); the slide-8 results table (7×4 cells) was also checked against the
rendered slide, 24/24 cells. Word-set agreement says nothing about order, structure or numeric correctness.

## Limits

- Pictures are pointers only. The 23 images (likely result plots) would need the M3 calibrated-figure path and its
  own check; nothing was digitized here. OMML equations, OOXML charts, SmartArt, masters/layouts are not read.
- One deck. No claim about other PPTX producers. Agent-authored extractor and tests, no independent review.
- LibreOffice is a corroborating converter, not ground truth; it ran in a temp dir outside the repo.
