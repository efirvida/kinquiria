# Native table proof — corrected bounded case passes

T2 / S1, S2, S4 now has an observed **table-fidelity pass**, with explicit
source/font corrections—not reference-filled values. Attempts 1–2 remain failed
or inconclusive. The owner authorized one local correction unit and exactly one
additional attempt; attempt 3 passes. **All three attempts are consumed. No fourth
attempt is authorized.** This is not a scientific-validity or general PDF-parser
claim. Production libraries are untouched. T3 formula work is **partial and stopped**;
see [Formula probe](#formula-probe--partial-stopped) below. It does not produce a
transcription of equation (2).

## Commands (repository root)

```sh
python -B -m unittest discover -s experiments/m2b -p 'test_table*.py'
python -B experiments/m2b/table.py --help
# Fixed original + frozen reference; now rejected because the budget is consumed:
python -B experiments/m2b/table.py run
# Offline reproduction examples, not additional observed backend attempts:
python -B experiments/m2b/table.py extract \
  --xml experiments/m2b/private/table-attempt-3/native.xml \
  --layout experiments/m2b/private/table-attempt-3/layout.json \
  --output experiments/m2b/private/reproduced-table.json
python -B experiments/m2b/table.py compare \
  --actual experiments/m2b/private/reproduced-table.json \
  --reference experiments/m2b/reference.json \
  --output experiments/m2b/private/reproduced-comparison.json
```

Reproduction examples were not run in this correction unit. Exit codes: success
0; comparison fail/inconclusive case 1; invalid input/budget/preflight rejection
2. `extract` prints `extracted`; `compare` prints `pass`/`fail`; `run` prints its
outcome. Errors go to stderr. Missing native text coordinates are rejected with
`error: invalid native geometry\n`; non-object top-level comparison inputs with
`error: comparison inputs must be JSON objects\n`. Both exit 2 with empty stdout,
no traceback, and unchanged inputs and existing output. Synthetic validation
tests use disposable system-temp directories; real case artifacts stay in `private/`.
`--wall-seconds` accepts positive finite values up to 120; `--cpu-seconds` accepts
positive finite parent CPU budgets up to 40 (20 CPU seconds reserved for native
subprocesses). Defaults enforce those maxima; flags may only tighten them.

## Outcome and immutable history

| Dimension | Attempt 1 | Attempt 2 | Attempt 3 |
| --- | --- | --- | --- |
| Backend | Success | Success | Success; same raw XML |
| Parsing | Inconclusive: header in body | 117 positions / 14 blanks | 117 positions / 14 blanks |
| Source identity/page/region | Not compared | Pass | Pass |
| Exact decimals / blanks | Not compared | Pass / pass | Pass / pass |
| Header text + spans | Not compared | Fail | Pass |
| Groups / units / scales | Not compared | Pass | Pass |
| Caption | Not compared | Fail | Pass |
| Notes / below-table footnotes / coverage | Not compared | Pass | Pass |
| Crop-byte check / full visual corroboration / mathematical validity | Not run | Not run | Not run |

Attempt 3 measured 0.067858 s machine wall and 0.059660 s CPU through comparison
(parent 0.035098 s plus native calls 0.024562 s). Peak cumulative-child RSS was
20,552 KiB; this is not an isolated per-process measurement. Python 3.14.7,
Poppler 26.01.0. Native calls exited 0 with no limit failures. No installs,
models, network calls, services, OCR or raster extraction were used.

## Why the glyph correction is not fabricated extraction

`private/font-evidence.json` records a read-only inspection of the original PDF:
page object 451, resources 450, content stream 452, F25 font object 183,
descriptor 562, embedded Type1 stream 561. Installed fontTools 4.65.0 decoded
that font's Encoding; it is an inspection tool, not a new runtime dependency.

- **Byte 49 → `Delta1`**: XML prints `1`, but the embedded font encodes Delta.
  Decode only matching MTMI header/caption fragments. Body digits and other
  fonts are untouched. Header aliases then serialize Delta as `Delta `; caption
  keeps the actual Greek character.
- **Byte 15 → `epsilon1`**: the PDF content explicitly contains
  `[(\017)-42(=R)-1373(V)]TJ` under F25. XML dropped the control glyph but kept
  the aggregate run bbox `[130,132,145,140]`. Only that exact `/R` run in its
  measured header region becomes `ϵ/R`. This is not insertion into an empty
  cell or recovery of a genuinely absent source glyph. Existing source render
  `private/table3.png` corroborates the two glyph appearances, not full fidelity.

Nine affected fragments have before/after text, native/transformed bbox, rule,
font family, author, reason and evidence locator in `glyph_corrections`. Backend
`raw`, original XML, fonts and boxes stay unchanged; `decoded` is separate.
`caption_backend_raw` preserves pre-correction joined text. `extract()` never
reads the expected reference. The comparator and its thresholds are unchanged.

## Trace the evidence

Start at portable `results/table.json`; `$PROJECT` replaces the local root in
public argv. Private records retain exact argv, stdout/stderr, exit codes,
CPU/wall/RSS and hashes. Raw XML and all 304 native text fragments remain private.
Private attempt 3 retains exact implementation and prior public-result text
snapshots, layout, font evidence, extracted JSON and correction lineage. The
previous public attempt objects and every prior artifact hash were verified
unchanged. No prior enforcement claim was retroactively upgraded.

All native XML hashes: `3762285fc3379ed67dfbd95148893002a08ed8cea0bf51a3ff7d2f7d7a19dfbf`.
Reference freeze: `eb818ff00ef332933098f1c5a0d5fd830b51fb25568bde3db9ac1f98cf1cea82`.
Actual extracted data, including every compared position and structural field,
are traced to native fragments. Column/row separators, header split/gap,
provenance and the first-two-column group-label convention are disclosed
case-specific configuration. Groups derive from observed nonblank starts; no
fill-down. Units/scales derive from observed bracket/exponent text. Notes derive
from the observed caption clause; footnote absence is an empty measured scan.

## Budget addendum and remaining limits

The owner's exception is recorded in layout and attempt 3: **one additional
attempt, 60 CPU seconds / 120 case wall seconds**, unchanged comparator, no
network/install/model authorization. Original protocol/reference files and
previous attempt directories are untouched.

Parent `ITIMER_REAL` covers preflight, parsing and comparison; `ITIMER_PROF`
limits parent CPU to 40 s. Two sequential native calls each have a 10 s CPU
rlimit, 20 s wall watchdog, one-CPU affinity, 512 MiB address space, UID process
rlimit 16 and hard 1 MiB per-file output cap. Parent address space is 512 MiB;
inputs/output JSON and geometry dimensions are bounded. Active native work is
killed/reaped on parent-watchdog exceptions. Region overlap requires every edge
within the frozen one-native-unit quantization allowance; body slots are checked
too. Nonfinite coordinates, invalid separators and excessive budgets are rejected.

Attempt 1 used 16 MiB per-file with poll-based stream caps; attempt 2 tightened
file caps but lacked parent watchdog/per-edge validation. These historical gaps
remain historical gaps. Current watchdogs stop computation via Python signals;
error evidence finalization is not a separate hard-kill supervisor. This is a
small bounded proof, not a new execution framework. RLIMIT_NPROC remains UID-wide,
not a PID namespace. Network-namespace denial is not demonstrated. Independent
security verification remains parent-owned/pending. Agent work time, token cost
and human time are unmeasured; the reference is agent-authored, not human-approved.

## Tests and review

Observed correction RED: two of six public CLI tests failed (glyph decoding and
out-of-region edge accepted). One GREEN run then passed all six; attempt 3 ran
once afterward. The original four tests remain unchanged and pass. New tests
cover header/span/caption corrections, raw preservation, font/body restrictions,
truly absent fragments, one-unit region boundary, invalid/nonfinite geometry,
resource rejection and actual wall-watchdog expiry without changing stored
output. Earlier numeric-token injection and last-position comparison tests remain.
See `private/correction-checks.json` for captured test/case summaries.

No existing production command shares this standalone implementation, so a
base-commit command differential is inapplicable. Broad suites/typecheck/lint,
CPU-exhaustion stress and network-isolation checks were not run. The pre-existing
`experiments/m2b/__pycache__/` is reported for parent cleanup, not deleted. New
runs use `-B`; test private temporary directories are removed by teardown.
No commits, tracker edits, publishing or unrelated-file changes were made.

## Formula probe — partial, stopped

**No extracted equation (2) or render is available.** Both original formula
attempts are consumed, including one preflight failure. Do not rerun the case,
switch backends, strip the DOCTYPE and retry, or present the synthetic parser
checks as proof on the original. Frozen protocol/reference/comparators are
unchanged. No table case was rerun during T3.

```sh
python -B -m unittest discover -s experiments/m2b -p test_formula.py
python -B -m unittest discover -s experiments/m2b -p test_table.py
python -B experiments/m2b/formula.py --help
# Historical case command, executed twice; NOT an invitation to retry:
python -B experiments/m2b/formula.py run
```

`extract --xml PATH --output PATH` is a conservative **single-baseline probe**,
not the full WES equation backend. It accepts individually positioned literal
symbols, geometric scripts, calls, juxtaposition and unary Delta/negation.
It rejects unknown/empty/aggregate runs, unconsumed tokens, ambiguous scripts,
and stacked fractions without bar evidence. It never reads the reference or
invents per-character positions inside aggregate runs. Raw XML fragments stay
in backend order; geometric ordering is a separate parser input. `raw_latex`
is reconstructed LaTeX, not recovered author TeX; declared normalization rules
and `normalized_latex` are separate fields (identical for the supported probe).
Unknown source glyphs are never replaced by the expected expression.

`compare --actual PATH --output PATH` reads the hash-frozen reference and checks
source locator, exact ordered AST, normalized serialization, **all annotations**,
layout/connector/punctuation, label and coverage separately. Missing annotations
fail even when algebra matches. These commands write only inside `private/`;
`run` additionally writes the fixed public `results/formula.json`. Exit 0 means
probe extraction or comparator success, 1 means case inconclusive/comparator
failure, and 2 means input/resource rejection. `extract` prints `extracted`;
`compare` prints `pass`/`fail`; `run` prints the outcome; errors use stderr.
A successful probe does **not** establish full-display fidelity.

| Formula dimension | Attempt 1 | Attempt 2 |
| --- | --- | --- |
| Case CLI exit / stdout / stderr | 1 / `inconclusive\n` / empty | 1 / `inconclusive\n` / empty |
| Native backend | Not run | Exit 0; XML preserved |
| Stop reason | Rounded layout offset rejected | Poppler external DOCTYPE rejected by XML guard |
| Original source identity | SHA-256 checked | SHA-256 checked |
| Frozen crop byte check | Not reached | Pass; existing T1 crop, not a new render |
| Locator / AST / normalized LaTeX comparison | Not run | Not run |
| Annotations / layout / label / coverage comparison | Not run | Not run |
| Syntax/render / visual corroboration / mathematical validity | Not run | Not run |

The sole diagnostic correction replaced rounded `[-8.504,-8.504]` with exact
`[-8.50392,-8.50424]`, derived from original PDF MediaBox/CropBox literals.
Attempt 1's record and implementation snapshot remain unchanged. Attempt 2
snapshots previous public results and records the correction; it does not apply
any font correction. T2's byte49/byte15 font evidence is not page-2 glyph geometry
and is not used to supply expected symbols. Manual readback of preserved XML
shows MTMI aggregate `1v`, empty epsilon runs, `0` for circulation, brace-piece
runs, annotation words, fractions without XML bar nodes, and two baselines.
Those are unresolved evidence, **not** an extracted AST. Adjacent native text
states circulation, core distance and smearing length scale, followed by the
straight-blade limitation; units are not printed there. See private postmortem.
Compatible author TeX remains unavailable, an explicit limitation, not a blocker.

Total observed case computation: 0.062752 CPU s and 0.068399 machine-wall s;
2/2 attempts, one native invocation, 0/2 renders. The first attempt spent no
native CPU. Parent watchdog budgets for the second subtract prior parent CPU
and wall use; native work imports `table.native` unchanged. Per-native 10 CPU s,
20 wall s, 512 MiB, one CPU, UID-wide process cap16 and file/output caps apply.
Parent signals are not a hard-kill supervisor, and finalization is not separately
supervised. Agent work time/cost remains unmeasured. No render implementation,
MathText invocation, arbitrary macro input, sandbox denial proof, or full-LaTeX
compilation is claimed. Network/file/shell isolation proof remains **missing**;
there was no unisolated rendering. Parent's independent item2 verification is
still outstanding.

T3 RED: five public CLI tests failed because `formula.py` did not exist; the
optional real-PDF identity check passed. First implementation check: one failure
in stacked-fraction diagnostics; one correction made that check pass. Final
GREEN: seven formula tests and six existing table CLI tests pass. The seventh
formula test preserves conservative aggregate-run rejection. Tests cover glyph
mutation changing AST/output, missing/unknown/unconsumed tokens leaving output
unchanged, raw ordering, scripts, missing bar evidence, entity rejection,
region edges and full annotation comparison. The optional original-PDF test
checks identity only and explicitly skips when absent; it does not pretend to
execute the real case. No command differential applies to this new standalone
CLI. Synthetic fixtures omit Poppler's standard DOCTYPE: this coverage gap caused
the second real failure. Private check records preserve the observed sequence.

### Key learnings

- Validate exact PDF coordinate transforms before spending a scarce native run;
  rounded metadata is not an exact transform.
- Distinguish prohibiting entity expansion from rejecting Poppler's own fixed
  external-DOCTYPE declaration. Test realistic producer envelopes, not just
  synthetic glyph payloads. This requires future authorization to correct and
  re-execute; the exhausted case was not silently retried.
- Font encoding evidence alone does not recover positions, bar paths or brace
  targets. No full-fidelity claim is possible from the current probe.

