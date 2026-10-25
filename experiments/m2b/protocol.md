# M2b: frozen visual reference before native extraction

T1 prepares two bounded cases; it does **not** execute or validate extraction.
Read `reference.json` first. It is an **agent-authored visual transcription**,
independent of extractor outputs, not human-approved ground truth or data supplied
by the paper's authors. S1–S4 are covered prospectively; T2/T3 execution and S4
isolation proof remain pending. No native text/XML/table extractor was run in T1.

## Selection and visual evidence

Original: `_tmp_/papers/wes-4-369-2019.pdf`, 5,863,302 bytes, SHA-256
`3ed20dd2d466640b26fef219fbb96c40d8e04c048d4404b86d5188175a9b46a4`.
Source version: published Wind Energy Science 4, 369–383 (2019).
No same-version TeX/MathML/JATS supplied; no source fetched. This limits source
comparison, not admission of the PDF. No previous experiment outputs were read.

| Case | Visually inspected original | Frozen scope |
| --- | --- | --- |
| Table 3 | PDF p10 / printed 378 | Two header levels, 13 columns, 9 body rows, 5 paired column groups; two resolution groups of 5 and 4 rows |
| Equation (2) | PDF p2 / printed 370 | Entire two-line display: four equalities, inviscid overbrace, smearing underbrace, `with`, punctuation and label |

Table labels `N_s` and epsilon/R occur once per group; the 14 subsequent
positions are **blank**, not repeated values. No physical PDF merge semantics
are claimed. Group membership is separate from blank cells. First three header
cells cover two levels; each subsequent top-level header covers two columns.
AL* means corrected AL; changes are relative to rotor thrust/power, as stated in
the caption. No separate notes below the table. Units/scales are attached to
columns, not silently multiplied into raw display values. The reference includes
all 117 body positions, header anchors/spans, caption and notes.

Equation scope is not just the exponential on the second line. It contains
Delta v_theta(r), v_theta(r), f_epsilon(r_epsilon), Gamma/(2 pi r),
exp(-r_epsilon^2), and r_epsilon=r/epsilon. The superscript 2 belongs to
r_epsilon inside a negated exponential argument; theta is not zero. Preserve
brace annotations separately even when removed from normalized algebra.
Definitions and the nearby straight-blade limitation are recorded without
inventing printed units. Visual inspection suggests a bounded geometry backend
is plausible, not proven: unavailable glyphs/ambiguous structure must fail visibly.

## Reproduce the inspected evidence

All four images were generated and read with the image `read` tool. These are
reference-inspection renders only, **not** raster table extraction or formula OCR.
Commands below ran from repository root, each successfully with empty stdout/stderr:

```sh
pdftoppm -f 2 -l 2 -singlefile -cropbox -r 144 -png _tmp_/papers/wes-4-369-2019.pdf experiments/m2b/private/page2
pdftoppm -f 10 -l 10 -singlefile -cropbox -r 144 -png _tmp_/papers/wes-4-369-2019.pdf experiments/m2b/private/page10
pdftoppm -f 10 -l 10 -singlefile -cropbox -r 144 -x 180 -y 230 -W 830 -H 305 -png _tmp_/papers/wes-4-369-2019.pdf experiments/m2b/private/table3
pdftoppm -f 2 -l 2 -singlefile -cropbox -r 144 -x 88 -y 650 -W 492 -H 135 -png _tmp_/papers/wes-4-369-2019.pdf experiments/m2b/private/equation2
```

Image hashes and crop recipes are in `reference.json`. Private images are
intentionally gitignored, retained locally as authorized; regenerate from the
hash-checked original when absent. No `/tmp` scratch was created in T1.
The caption/context are outside the tight crops and remain visible on full pages.

### Locator contract

PDF pages are 1-based. Bounding boxes are `[left,top,right,bottom]`, half-open,
in points relative to the **CropBox top-left**, x right, y down, rotation 0.
At 144 dpi one pixel is 0.5 pt. Crop recipes store `[x,y,width,height]` in pixels;
convert right/bottom by addition before division by 2. These are exact selected
regions on that pixel grid, not exact glyph boundaries. CropBox size reported
595.276 × 785.197 pt; MediaBox differs. Do not apply crop-relative coordinates to
MediaBox output without translation. `pdfinfo -box` rounds origins; obtain exact
backend page bounds or preserve an explicit transform, never guess an offset.

For future `pdftohtml -xml -hidden -i -zoom 1 -f N -l N` geometry, record the
actual page dimensions/origin and transform into this contract. Do not assume
its integer XML coordinates are points or CropBox-relative. Confirm using page
bounds and visible anchors before selecting glyphs. Retain native bbox and
transformed bbox per cell/symbol; use row/column or AST-path structural locators
inside the frozen region. Source hash/page/case-region identity must match
exactly. In-region glyph membership permits only the XML coordinate quantization
error of 1 native coordinate unit per edge, recorded through the transform;
this is not a value/symbol tolerance or permission to enlarge scope.

## Frozen comparison rules (before any case output)

No threshold tuning against extraction. A reference correction creates a new
version/hash with before/after, affected locator, author and reason; preserve the
old comparison as failed/inconclusive. Never silently repair an extraction by
copying expected cells/LaTeX. Keep raw outputs immutable and derived fields separate.

### Table: values AND topology

1. Require source hash, case ID, page and selected region; compare all ordered
   9×13 body positions, both header levels, anchor spans, row groups, notes,
   units/scales and empty positions. No row/column sorting or inferred fill-down.
2. Raw backend strings, glyph fragments and geometry remain evidence; visual
   reference `raw` strings represent printed characters, not expected backend
   whitespace serialization. Normalize Unicode NFC, trim and collapse whitespace.
   Header-only aliases are exactly those raw-to-normalized pairs in the JSON:
   subscript/superscript and Greek names may take those spellings; `×` maps to
   `x`, minus U+2212 maps to ASCII `-`, epsilon glyph variants map to `epsilon`.
   No case folding, star removal, column swapping, exponent change or unit inference.
3. Body cells accept only empty or unsigned decimal lexical form
   `[0-9]+(?:\.[0-9]+)?` after whitespace trim. Empty becomes null; nonempty
   becomes an exact decimal string with redundant trailing fractional zeros
   removed. Expected normalized rows are the pure application of this rule to
   `rows_raw`; keep original decimal precision in raw. No binary floats.
4. Numeric absolute AND relative tolerance = **zero**, after these normalizations.
   Source rounding requires no nonzero tolerance for transcription. Optional SI
   values use exact Decimal multiplication by declared scales and are separate.
5. Require exact header anchor/span and group topology equality plus all value,
   blank, unit and note matches for table fidelity pass. Compare caption/notes
   after whitespace collapse and `AL*`/`AL *` star-spacing normalization only.
   Missing or extra content is fail, unreadable glyphs inconclusive, never pass.

### Formula: exact bounded AST plus annotation/layout checks

Native backend planned: **pdftohtml XML geometry**, not pdftotext and not OCR.
Map symbols/fonts and their positions to a bounded grammar; derive LaTeX from
observed glyphs and geometric relations. Do not use the reference expression as
a template that supplies missing symbols. Parser may know the bounded grammar,
but case extraction must not read expected AST/LaTeX. Comparator alone reads it.

The canonical AST is the ordered JSON `formula.ast`. Node vocabulary:
`eq(lhs,rhs)`, `call(function,arg)`, `sub(base,index)`, `delta(expr)`,
`mul(ordered factors...)`, `frac(numerator,denominator)`, `exp(arg)`,
`neg(expr)`, `pow(base,exponent)`; leaf strings are exact case-sensitive symbols
or decimal integers. No commutative reordering, algebraic simplification,
expansion, epsilon cancellation, or equivalence-by-rendering is permitted.
Compare recursive array equality, including equation/factor order and arity.
Numeric and symbol tolerance = **zero**.

Allowed normalization only: ignore mathematical whitespace/spacing commands
`\,`, `\;`, `\!`, `\quad`, `\qquad`; ignore grouping-only braces and `\left` /
`\right`; map epsilon/varepsilon/ϵ/ε to `epsilon`, θ to `theta`, Γ to `Gamma`,
π to `pi`, Δ to unary `delta`; map Unicode minus to ASCII negation; interpret
juxtaposition as ordered multiplication and `\exp` as `exp`. Remove terminal
punctuation, `with`, braces and equation label from algebra **only after**
recording them in separate annotation/layout fields. Accept `\mathrm{...}` or
`\text{...}` around the two annotation words. Do not normalize theta to 0,
Gamma to Latin letters, subscripts to plain names, or fractions to slash text
without recovering identical AST. `normalized_latex` is the fixed serialization
of that AST, not an alternative fuzzy text comparator.

Fidelity pass requires exact AST **and** exact annotation target/text/brace
position, line assignment, connector, punctuation and label equality. A formula
with correct algebra but missing brace annotations is not a full fidelity pass.
Unknown font encodings, missing fraction bars or ambiguous sub/superscripts
produce diagnostic glyph/bbox evidence and fail/inconclusive, not manual output.

### Crop, rendering and outcome separation

- Source crop check: original SHA-256 + page + bbox + recipe + crop hash exactly
  match the freeze under the recorded Poppler version. A different renderer
  producing different pixels is inconclusive for byte equality, not evidence
  the formula changed. Preserve both hashes and visually inspect the discrepancy.
- Visual fidelity: compare source crop and extracted MathText rendering side by
  side, checking every symbol, fraction, script, grouping, brace label and line
  against the AST/annotation checklist. No pixel similarity threshold between
  different fonts. Record reviewer identity/exposure and per-item result; this
  is agent visual corroboration, not independent human approval.
- Syntax/render: installed MathText subset only; `usetex=False`. A valid output
  image is a render pass, not a transcription or mathematical-validity pass.
  Unsupported subset feature is a visible render limitation, not justification
  to discard it from transcription. Mathematical validity stays **not_run**.
- Separate outcomes: syntax/render, source-locator/crop, table/formula fidelity,
  visual corroboration, mathematical validity. Missing proof = not_run/pending;
  never aggregate these into an unqualified scientific-validity claim.

## Installed tools and bounded execution plan

Observed in T1: Poppler `pdftoppm` / `pdftohtml` 26.01.0; `pdfinfo` metadata;
Python 3.14.7; conda Matplotlib 3.11.2; bubblewrap 0.12.0. No version ranges or
upgrades authorized. Parent reports successful bwrap namespace smoke; T1 did
not rerun it and does not claim full render-isolation proof. No same-version
structured source supplied. Native glyph coverage and MathText brace support
are **unproven** until later cases. No downloads, installs, cloud, OCR fallback,
model weights or new safety framework. Native table geometry is preferred;
these reference renders do not change that choice.

| Budget, fixed before execution | Limit |
| --- | --- |
| Input | This hash-checked PDF only, < 6 MiB; selected pages 2 and 10 only |
| Each native subprocess | 1 CPU, 10 CPU seconds, 20 s wall, 512 MiB address space |
| Each MathText subprocess | 1 CPU, 10 CPU seconds, 20 s wall, 1 GiB address space |
| Output per subprocess | 16 MiB total, stdout/stderr each at most 1 MiB |
| Render | At most 1600×1600 pixels, 144 dpi; one formula |
| Processes | No GPU; at most 16 processes, single active case subprocess |
| Attempts | Initial + at most 1 diagnostic correction/retry per case; max 2 renders |
| Total case budgets | 60 CPU seconds, 120 s machine wall per case; 30 min agent work per case |
| Manual corrections | Zero hidden corrections; at most 1 explicit correction record per case |

T1 source inspection was four finite pdftoppm invocations (60 s tool timeout per
pair); CPU/RAM were not measured or sandbox-enforced. Do not retroactively claim
these budgets were enforced on reference preparation. Future case execution must
enforce and record limits, elapsed time, peak RSS when available, exit/stdout/
stderr, input/output hashes, exact argv/version and correction lineage. Token
usage/cost and human time remain unknown unless available; record that explicitly.
Exhaustion or missing enforcement stops the case with pending/partial evidence;
changing backend does not reset budgets.

Renderer plan (implementation/proof deferred to T3): fixed argv, no shell,
bwrap network/PID/IPC/UTS isolation, new session, no inherited environment beyond
an allowlist. Bind installed interpreter/libraries/fonts read-only at the
narrow runtime paths required; do not bind user home, credentials or repository
wholesale. Bind only bounded input text read-only and a dedicated private output
folder writable; private HOME/MPLCONFIGDIR/cache/TMPDIR reside there, not in
host home or `/tmp`. Disable external TeX, shell escape, arbitrary macros,
packages, includes and file operations: accept only the bounded MathText grammar
and reject unknown commands before rendering. No broad TeX compiler invocation.
Use existing OS resource controls plus parent timeout/output cap, not a new
framework. Demonstrate denied network/ungranted file/shell operations and limits
before crediting isolated render; namespace smoke alone is insufficient.

## Next task boundaries

T2/T3 must add executable deterministic cases/tests; none are implemented here.
Practical geometry hints: table baselines and vertical group separators are
visible; assign native fragments by measured columns/rows, preserve empty slots,
and derive paired headers from spans rather than flattening. Formula has two
baselines, small epsilon/theta subscripts, raised 2, a stacked Gamma fraction and
r/epsilon fraction, plus brace annotation baselines: reading-order text alone
cannot preserve these. Use font/symbol evidence and position relations; if
unresolvable, return the exact offending fragments/coordinates, not a manual
reference pasted as extracted LaTeX.

No meaningful RED/GREEN or differential command check applies to passive T1
reference preparation. Run one structural validation of JSON, source/crop hashes,
geometry recipes, dimensions, header occupancy and normalization consistency.
No suite or extraction execution is claimed. Whole feature forecast remains
~800 authored lines across protocol/table/formula/closure; 400 is advisory per
slice, not a reason to omit evidence or minify code.
