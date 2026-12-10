# pdf-dark — can PDF pages follow the dark theme without touching figures? (ADR-0071 d.9–11, task E8)

Measured 2026-12-10 with what the application ships: **pdf.js 6.4.299** drawing into a canvas of **Chrome for Testing 156**
(Playwright's headless Chromium, software rasteriser), fixtures made by **pdfTeX 3.141592653-2.6-1.40.29 (TeX Live 2026)**
and **matplotlib 3.11.2 / Pillow** (only to make the plot and photograph assets). No file of `packages/` was read for
change, no `package.json` was touched, no library of the owner was read.

## Recommendation

**Candidate B, with the white card (Bw).** Map colours per operation in the page component: wrap the canvas's 2D context so
that every fill/stroke colour set *outside* a form XObject goes through a theme map, and use pdf.js's public
`operationsFilter` as the clock that says "this operation is inside a form XObject" (an `\includegraphics` PDF is one).
Fill a white card under the form's `/BBox` so that a figure with a transparent background stays readable. No patch,
no fork, no new dependency.

Why, in numbers (tables below):

* **`pageColors` (A) cannot satisfy decision 10 at all.** It is a luminance map applied once, at the end of the render, to
  the *whole canvas*. The ADR's premise "images untouched" is false in 6.4.299: a photograph is 0 % identical to the
  original (max channel difference 214) and an included plot is 0 % identical (max 233). Every colour becomes a grey
  between the theme's text and page colours; yellow text on a dark page is 1.2:1.
* **B** leaves the photograph and an included plot **100 % identical** (max difference 0), keeps the hue of coloured
  text and of inline TikZ drawings, and costs about what a normal render costs (inside the ±4 ms noise of this machine,
  at most about +3.5 ms on a text page).
* **C** (A plus an unfiltered redraw of images and forms on top) also gets photographs and plots right, but it still
  greys every inline drawing and every coloured word, and it costs **+25 to +50 ms per page** because A's filter does.

What a person would see is in the screenshots named at the end. Decision 11 is met better than the ADR expected:
B does not leave inline drawings "light and wrong", it recolours them with their hue kept.

## What pdf.js 6.4.299 does with `pageColors` (read from `build/pdf.mjs`)

* `render({pageColors})` → `CanvasGraphics.#drawFilter()` (line 11065), called from `endDrawing()` (11063) and `endAnnotation()`
  (12859): `ctx.filter = <svg filter url>; ctx.drawImage(ctx.canvas, 0, 0)`. **One pass over the finished canvas.**
  Nothing is decided per operator, so no operator, form XObject or image can be excluded, and `operationsFilter` cannot change it.
* The filter (`addHCMFilter`, line 9312): `computeLuminance` table on each channel (sRGB → linear), an RGB→gray conversion,
  then a 6-point table from `foreground` (black) to `background` (white). A *luminance map to one grey ramp*. Hue is gone by construction.
* Inside form XObjects, and on images: the same, because it is applied to pixels.
* Not available without a patch: skipping a range of operations in the filter. Available without a patch (public API in
  `types/src/display/api.d.ts`): `operationsFilter(index, operatorList)` (called once per operation, in order; twice for an
  operation that waits for an object), `recordImages`, `recordOperations`, and `canvas`.

## Method

* `make-fixtures.mjs` (+ `make-assets.py`) makes, in `fixtures/`: `text`, `coloured-text`, `links` (hyperref colorlinks),
  `links-boxed` (hyperref with border boxes), `table` (vertical/horizontal rules, booktabs), `math` (display), `photo`
  (PNG 480×240: eight flat colour patches in a 4×2 grid + a gradient strip), `plot` (matplotlib PDF, five line colours, white
  figure background, `\includegraphics` → a form XObject), `plot-transparent` (same plot, transparent background),
  `tikz` (inline lines in several colours, dashed, a filled circle and rectangle, a framed node), `tikz-shading`
  (axial shading, ball shading, two translucent fills, a hatch pattern), `box` (`\colorbox`, `\fcolorbox`), `paper`
  (one page combining all), `dense` (24 pages, see "Timings").
* TeX availability on this machine: present `tikz`, `xcolor`, `graphicx`, `amsmath`, `booktabs`, `colortbl`, `geometry`,
  `hyperref`, `mathtools`; **absent `pgfplots`, `tcolorbox`, `standalone`, `lipsum`**. The included plot is therefore made by
  matplotlib (the usual producer of such figures), and the inline drawing by plain TikZ.
* `serve.mjs` + `harness.html` + `harness.mjs` + `run.mjs`: a page served locally loads pdf.js and renders each page at
  scale 3 in five ways into canvases, then compares pixels in the page against the normal render:
  * **original**: normal render.
  * **A**: `pageColors:{background:"#1b1f22", foreground:"#e5e7e9"}` — the dark theme's `--surface` and `--ink`
    (`docs/design/tokens.css`, `:root[data-theme="dark"]`).
  * **B**: Proxy over the canvas 2D context; `fillStyle`/`strokeStyle` assignments pass through a colour map unless the
    operation is inside a form XObject (depth counted in `operationsFilter`); the colours in force when a form begins
    are restored to the unmapped ones (a form inherits the page's colour per the PDF spec); `background:"#ffffff"` goes
    through the same proxy and comes out as the page colour. Map: greys go between `--ink` and `--surface` by perceptual
    luminance; a coloured value keeps hue and saturation and has its lightness turned over (`L' = 1 − 0.75·L`, saturation
    scaled down when the result is dark). **Bw**: B plus a white fill of the form's `/BBox` (taken from the clip rectangle
    pdf.js emits right after `paintFormXObjectBegin`).
  * **C**: pass 1 = A with the paint operations of images and of anything inside a form dropped by `operationsFilter`;
    pass 2 = a transparent canvas with only those operations, laid over (`drawImage`). **Cw**: C plus the white card.
* Metrics (`compare` in `harness.mjs`), over the box that holds content in the original render:
  *identical %* = pixels with all three channels equal to the original; *dark-ink* = pixels with relative luminance < 0.2 in
  the original (text, rules, strokes), reported as the share whose rendered colour reaches contrast ≥ 4.5:1 against the
  page colour and the median contrast; *hue kept* = strongly coloured original pixels whose rendered hue is within 25° and
  still saturated. Image/plot interiors are compared 4 px inside the box so resampling at the edge does not count.
* Everything is reproducible: `node make-fixtures.mjs && node run.mjs && node run.mjs --papers && python3 -I sheets.py out && node summarize.mjs`.
  The raw numbers are `out/fixtures.json` and `out/papers.json`.

## Candidate A — `pageColors` (the ADR's first candidate)

| element | recoloured / untouched / wrong | evidence |
|---|---|---|
| black text | **recoloured, right** | 100 % of dark-ink pixels ≥ 4.5:1, median contrast 13.4:1 (`#e5e7e9` on `#1b1f22`) |
| coloured text | **wrong** (hue lost) | every colour becomes a grey: red 8.7:1, blue 11.7:1, green 10.0:1 — and *yellow 1.2:1 (unreadable)*; hue kept 0 % |
| table rules | **recoloured, right** | same as text: 100 % ≥ 4.5:1 |
| display math | **recoloured, right** | 100 % ≥ 4.5:1 |
| raster photograph | **wrong** | interior identical 0 %, max channel diff 214; eight colour patches become greys |
| included plot (form XObject) | **wrong** | interior identical 0 %, max 233; five line colours become five greys of nearly the same value |
| included plot, transparent | **wrong** | same, 0 % |
| inline TikZ | **recoloured to grey** | hue kept 0 %: red, blue, green lines all white |
| TikZ shading / translucency / hatch | **wrong** | gradient flattened to one grey, ball shading to concentric greys |
| shaded box | text right, fill lost | fill (pale yellow, pale blue) becomes page colour; box not visible, only the frame of `\fcolorbox` |
| links | text right | blue/red link text → grey (colour-coded cue lost). Link border boxes are not in the canvas in any candidate (they belong to the annotation layer, which `PdfPage` does not use) |

A fails decisions 10 and 11 both: images and included figures are recoloured and nothing can be told apart.

## Candidate B — colour map per operation (Proxy on the context + `operationsFilter`)

| element | recoloured / untouched / wrong | evidence |
|---|---|---|
| black text | **recoloured, right** | 100 % ≥ 4.5:1, median 10.8:1 (`#e5e7e9`; anti-aliased edges lower the median) |
| coloured text | **recoloured, hue kept**; two colours below 4.5:1 | contrast on `#1b1f22`: red 4.8, dark red 7.4, green 13.7 / 10.1, orange 8.1, yellow 15.5, light blue 7.9, **pure blue 2.7, violet 3.7–3.9** (the lightness turn-over is not enough for blue/violet); hue kept 48–55 % of pixels in the text fixtures (anti-aliased edge pixels are mixed with the background; the swatch table is the exact figure) |
| table rules | **recoloured, right** | 100 % ≥ 4.5:1, median 10.5:1 |
| display math | **recoloured, right** | 100 % ≥ 4.5:1, median 10.8:1 |
| raster photograph | **untouched** | interior 100 % identical, max diff 0 |
| included plot (opaque white figure) | **untouched** (a white card) | interior 100 % identical, max diff 0; on a dark page it is a white rectangle with the figure in its own colours |
| included plot, transparent background | **wrong without the card** | B: 8.5 % identical, black axes and labels stay black on the dark page (seen in `sheet-2`; contrast not computed); **Bw: 100 % identical, max diff 0** |
| inline TikZ | **recoloured, hue kept** | hue kept 91.8 %; red/blue/green/orange/violet lines still tell apart, lightness is turned (blue becomes a lighter blue) |
| TikZ shading / hatch / translucency | **shadings untouched; hatch and translucency recoloured imperfectly** | pgf wraps shadings in a form XObject, so the gradient and the ball keep their original colours; the hatch lines (own pattern canvas) keep the original dark green (low contrast on the dark page); a 50 % red fill is mapped then blended, so it is darker than the original |
| shaded box | **recoloured** | pale yellow → dark olive, pale blue → dark blue; text ≥ 4.5:1 on 91.4 % of dark-ink pixels (the rest is box-edge pixels); the fills are tinted by a hand-made rule that was not tuned beyond one pass |
| links | **recoloured, hue kept** | as coloured text |

## Candidate C — pageColors, then images and form contents redrawn unfiltered

| element | recoloured / untouched / wrong | evidence |
|---|---|---|
| black text, rules, math | **recoloured, right** | 100 % ≥ 4.5:1, median 13.4:1 (same as A) |
| coloured text | **wrong** | same as A (greys; yellow 1.2:1) |
| raster photograph | **untouched** | 100 % identical, max diff 0 |
| included plot | **untouched** | 100 % identical, max diff 0 |
| included plot, transparent | wrong without the card; **Cw 99.5 % identical, max diff 2** | |
| inline TikZ | **wrong** (grey) | hue kept 0 % |
| shading | untouched (inside a form) | |
| shaded box | fill lost | as A |

C is Candidate A with images and forms fixed. It cannot fix what is inline.

## Timings (warm medians; ms per page; software canvas in headless Chromium)

pdf.js paces a render with `requestAnimationFrame`, which headless Chromium ties to 60 Hz, so every render would measure as a
multiple of 16.7 ms. The harness replaces the frame with a `setTimeout(0)` for all candidates alike. Warm = the operator list
was already parsed and cached; the first (cold) render per mode is dominated by parsing and by order, and is kept in the JSON
but not used here. Median of 7 renders per page and mode; median over pages.

| document | pages | original | A | B | Bw | C | Cw |
|---|---|---|---|---|---|---|---|
| `okonkwo-2019.pdf` (the one PDF tracked in the repository; 3 pages, 1.5 kB, text only) at scale 1.5 | 3 | 3.2 | 21.4 | 6.7 | 6.6 | 27.0 | 27.2 |
| `dense` (24 generated pages: dense text, inline maths, tables, plots, photographs, TikZ) at scale 1.5 | 24 | 9.5 (max 17.7) | 28.5 (max 35.5) | 11.4 (max 13.9) | 10.5 (max 14.6) | 34.7 (max 44.9) | 36.2 (max 46.3) |
| `paper` one page at scale 3 | 1 | 13.9 | 59.2 | 14.3 | 15.6 | 58.3 | 59.8 |

Reading: **A adds ≈ 20 ms on a small canvas and ≈ 45 ms at scale 3** (the SVG filter pass over the whole canvas; it scales with
pixels, and on a GPU-backed canvas it would be different — not measured). **C is A plus a second render.** **B is inside the noise.**
The noise is real: in `diag.mjs` the "original" render of a one-line page measured 5.8 ms where the table above says 1.6; the
cause is order and timer clamping, so differences below about 4 ms on small pages are not resolved by these numbers, and the
dense-page figures (the 9.5 → 11.4 ms difference, repeated as 10.8 → 14.3 in `diag.mjs`) put B at **+2 to +3.5 ms**. A pass-through
proxy alone (`P` in `diag.mjs`) and the filter alone (`F`) measured +0.3 to +4 ms against the original on the same runs (text page 5.8 → 6.1, dense page 10.8 → 10.6, `paper` at scale 3 16.6 → 20.9 for the proxy), i.e. the proxy's cost is small but not resolved from the noise.

## What a person would see for what cannot be told apart

Seen in `out/sheet-2-photo-plot-tikz-box.png` and `out/sheet-3-paper.png`:

* A figure with a **white background of its own** (matplotlib's default, and most journals' figures): a white rectangle on a dark page, colours exactly as authored. This is decision 11's "figure stays light".
* A figure with a **transparent background**: without the card its black axes vanish on the dark page; with the card (Bw) it looks the same as the white-background figure. The card is the reason Bw, not B, is recommended; it costs one `fillRect` per form.
* An **inline drawing** (TikZ/pgfplots lines in the page, no form): B recolours it as it recolours rules — lines keep their hue, black axes become light. In `tikz` the red/blue/green curves are still distinguishable. A person comparing it with the original sees the same drawing with lighter lines; two curves whose colours differ only in lightness (dark blue vs light blue) would converge, which has not been measured on a real plot.
* **Coloured text**: hue kept, contrast varies (pure blue 2.7:1, violet 3.7:1 are below 4.5:1).
* Photographs: identical.

## What it costs in `PdfPage.tsx` (read, not edited)

`PdfPage.tsx` renders at line ~121: `page.render({ canvas: element, viewport, ...(transform) })`, then `TextLayer`. With B:

1. A module (≈ 120 lines, no dependency) with the colour map, the depth clock and the context wrapper — the code in `harness.mjs`
   (`makeMapper`, `depthTracker`, `renderB`) is that module in prototype form.
2. The render call gains `background: "#ffffff"` and `operationsFilter`, and sets `element.getContext` to return the wrapped
   context for the duration of the render (`try … finally { delete element.getContext }`, including when `render.cancel()` is
   called, which the component already does). The `transform` for `devicePixelRatio` is unchanged.
3. The theme colours (`--ink`, `--surface`) are read from the document at render time; a theme or `appearance.pdfPages` change re-renders the pages (the component already re-renders on scale).
4. `appearance.pdfPages = original` is the current code path; nothing else changes. The text layer, anchors and selections do not depend on canvas colour.
5. Dependency: B relies on two things pdf.js does not promise — that it calls `canvas.getContext("2d", …)` itself when only `canvas` is passed, and that the operator list keeps `paintFormXObjectBegin/End` and the post-begin clip rectangle. Both hold in 6.4.299; a pdf.js upgrade needs the fixtures (`run.mjs`) re-run. `operationsFilter` itself is documented API.

## Not verified (honest list)

* **Ten real papers: not met.** The repository tracks one PDF (`tests/ui/fixtures/reader/okonkwo-2019.pdf`: 3 pages, text only, 1.5 kB; the many `tmp/**/paper.pdf` are untracked 711-byte stubs). The `experiments/*/private/` PDFs and the owner's library were not read, as instructed. `dense` (24 generated pages) stands in; timings on real journal PDFs (scanned pages, Type 3 fonts, huge vector plots, thousand-operation figures, tagged PDFs) are **not measured**. The "owner's manuscript and the library `test`" named in the ADR were not used.
* Not tested: PDFs from Word/InDesign/LibreOffice/Beamer, scanned/image-only pages, JBIG2/JPX, colour spaces other than the DeviceRGB/Gray that pdf.js converts (CMYK, ICC, Separation, DeviceN), tiling patterns that carry their own colours, soft masks and transparency groups at page level (the `tikz-shading` translucent fill was seen to blend differently), Type 3 fonts, optional content, rotated pages, annotation appearance streams.
* The colour map of B is a first rule, not a tuned design: pure blue and violet text reach only 2.7–3.9:1; fills in dark tones are crude. A text-specific rule (raise lightness until ≥ 4.5:1, chosen at the `showText` operation by the same `operationsFilter` hook) is possible and **not built or measured**. Highlight colours of ADR-0056 (decision 13) were not measured.
* A figure that is **not** a form XObject and **not** an image — e.g. a plot pasted into a page as inline vector operations (a pgfplots figure made in the document, a Word chart) — is recoloured like rules (hue kept, lightness turned); whether that reads correctly for a plot where lightness carries meaning (a heat map drawn as filled rectangles) was not tested. That is decision 11's residual case and B does not leave it untouched, it leaves hue.
* Timings are headless Chromium with software rasterisation on one machine; GPU, high-DPI (`devicePixelRatio` 2) and Electron's own Chromium were not measured. The 4 ms noise floor is described above.
* The dark theme's **page** colour: `--surface #1b1f22` was used for the page and `--ink #e5e7e9` for text (13.4:1). The reader's own CSS background for the page surround was not read for this measurement; if the pane uses `--paper` or `--sunken` the contrast figures change by a fraction.
* `hue kept` is an approximate pixel metric (anti-aliasing); judge by the screenshots.
* `pgfplots` was not available, so "pgfplots drawn inline" was tested with plain TikZ curves only.

## Files and the screenshots to look at

`out/` (the first three are the ones to look at; each row is `original | A | B | Bw | C | Cw`):

* `sheet-1-text-links-table-math.png` — text, coloured text, links (colour and boxed), table rules, display math.
* `sheet-2-photo-plot-tikz-box.png` — photograph, included plot, transparent included plot, inline TikZ, shading/pattern, shaded boxes. **The decisive one.**
* `sheet-3-paper.png` — one page that combines everything.
* `sheet-4-dense-pages.png` — two pages of the 24-page stand-in with a plot and a photograph.
* Individual renders `<fixture>.<mode>.png`, raw numbers `fixtures.json`, `papers.json`.

Scripts: `make-fixtures.mjs`, `make-assets.py`, `serve.mjs`, `harness.html`/`harness.mjs`, `run.mjs`, `sheets.py`, `summarize.mjs`, `diag.mjs`.
