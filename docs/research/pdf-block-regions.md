# PDF block regions

Every `TextBlock` (and every `RetrievalHit`) may carry `regions`: where the block lies on the PDF,
so a later step can render that area and read a table, formula or figure the text lost. The RAG stays
text-only; this keeps only the way back to the page.

## Contract (`BlockRegion`, `packages/library/src/text.ts`)

- `page` is 1-based; `x`, `y`, `width`, `height` are PDF points (1/72 in).
- Origin is the TOP-LEFT of the page's CropBox, y grows downward, `x`/`y` is the box's top-left corner.
- A block built from several boxes keeps all of them, in order. `coords` (GROBID's verbatim string)
  and `pages` are unchanged.
- Any structure provider converts into this system. Malformed entries are skipped, never thrown.

## What each engine reports

- **GROBID**: TEI `coords="page,x,y,w,h;…"`, already top-left and CropBox-relative. `grobidTeiText`
  parses it for headings, paragraphs, abstract, formulas, figures and tables.
- **pdf_oxide**: per-char and per-line bboxes with a BOTTOM-LEFT origin: flip with
  `y = pageHeight - y - height`. WASM offers `renderPage(pageIndex, dpi)` (PNG), `extractImages`,
  and region text via `extractText(page, [x, y, w, h])`.
- **poppler** (`pdftotext -bbox-layout`): word and line boxes with a TOP-LEFT origin (verified on
  S-0012 page 3: the running header at the top of the page has `yMin` 33.6), relative to the
  MediaBox. No flip is needed; only subtract the CropBox's left and top offset. See
  `experiments/m0-r2/report.md` finding 1 (CropBox against MediaBox, 8.5 pt inset on one paper).

## Rendering rule

Regions are rendered by the caller, using the PDF's own CropBox: render the CropBox area at the
chosen dpi (scale = dpi / 72) and crop `[x, y, width, height] * scale`. If a renderer draws the
MediaBox, add the CropBox's left and top offsets first. Never assume CropBox equals MediaBox.

## Not done

- No page rendering and no vision-model call.
- No conversion for pdf_oxide or poppler yet; only GROBID fills `regions` today.
- Regions do not affect indexing or ranking: the FTS column is UNINDEXED.
