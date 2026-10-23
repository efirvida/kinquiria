# Source-assisted formula conversion and synthetic rendering (T1/T2)

`formula_mathml.py` converts observed publisher MathML, not PDF glyphs. It does
not acquire sources, read references, compare v1/v2, render, or execute live cases.
A successful conversion is **not PDF equivalence or formula fidelity proof**.

## Public CLI

```sh
python -B experiments/m2b/formula_mathml.py --xml /tmp/publisher.xml \
  --equation-id M5 --output /tmp/converted.json
```

All flags are required. `--equation-id` selects one unique MathML `math/@id`,
not a container ID or an expected equation. Success: exit 0, stdout exactly
`extracted\n`, empty stderr. Invalid input: exit 2, empty stdout, stderr exactly
`error: <diagnostic>\n`. Validation finishes before opening the output; rejected
input leaves existing input/output bytes unchanged. Output cannot alias input
(including symlinks/hard links), follow a symlink, or be a special file. Output
parents must already exist. Filesystem write failures are reported, but rollback
of an interrupted or failed write is not promised. Do not run with hostile
concurrent filesystem mutation; the later isolated runner owns mount controls.

## Deliberately narrow grammar

Supported MathML namespace: `http://www.w3.org/1998/Math/MathML`. Containers:
`math`, `mrow`, `mstyle`; one optional `mtable` with `mtr`/`mlabeledtr` rows and
`mtd` cells. A labeled row has its label in its first cell. Labels are parenthesized
integers, or a bare integer in an `mlabeledtr` label cell (normalized to `(n)`, with the observed text kept in `label_observed_raw`); repeated container/row labels must agree. Empty cells are spacing, not
inferred equations. `mspace` is retained in raw evidence and ignored in algebra.

Tokens: single Latin identifiers, theta/Gamma/pi/epsilon/Delta (including their
specified Unicode forms), integer `mn`, parentheses, equality, unary minus,
terminal comma/period, and `mtext` `with`. Juxtaposition is ordered multiplication;
parentheses after a symbol/script form a call, and `exp(...)` forms `exp`.
The exact `mi` spelling `exp⁡` (`exp` followed by U+2061 FUNCTION APPLICATION)
also normalizes to `exp`; no other Unicode characters are stripped or ignored.
Delta decorates a symbol/script before the call applies. Scripts are `msub`,
`msup`, `msubsup`; fractions are `mfrac`. Chained equalities become adjacent
ordered `eq` nodes. No sums, implicit division, arbitrary commands, or general
MathML functions are inferred.

Annotations use nested `mover(mover(expression, ⏞), text)` or
`munder(munder(expression, ⏟), text)`. Overbraces accept U+23DE `⏞` or U+FE37
`︷`; underbraces accept U+23DF `⏟` or U+FE38 `︸`. The observed glyph and `exp`
spelling remain in raw input/MathML evidence. Annotation text is alphabetic `mtext`/`mi`,
optionally split across `mrow`/`mstyle`. Targets derive from observed expression
positions, not matching an expected tree. Unsupported tags, namespaces, token
commands, malformed arity, mixed container text, missing operands, and unconsumed
nodes are errors. Presentation attributes are preserved as evidence, not interpreted
as proof of PDF geometry or rendering semantics.

## Evidence and bounds

JSON retains exact UTF-8 raw input, its SHA-256, a structural path plus observed
math/container IDs, DOI/publication dates/volume/first-last pages/PDF self-uri when
present, and reserialized MathML. `raw_mathml` is not byte-exact XML; the retained
raw input is authoritative. Coverage lists all consumed equation nodes in preorder,
including grouping, spaces, labels, braces and words; `coverage_complete` is true
only after every equation node is consumed. Coverage is source-node accounting,
not proof that a publisher/PDF glyph was faithfully transcribed.

`ast`, `normalized_latex`, `annotations`, `layout`, `label_raw`, and
`coverage_complete` can be passed to the existing independent comparator. Raw
LaTeX keeps observed annotations, punctuation, connector and row breaks separate
from normalized algebra; it is reconstructed presentation, **not author TeX**.
No PDF source hash, page or region is fabricated. Metadata compatibility alone
never earns the comparator's PDF source-locator pass.

Limits: 2 MiB input, 64 XML nesting levels, 50,000 document nodes, 4,096 equation
nodes, 512 MiB converter address space, 16 MiB JSON output (bounded incremental
serialization). UTF-8 only. Conflicting XML encoding declarations are rejected
with `error: input must be UTF-8 XML\n`, including legal space/tab/newline around
`=`; rejected input leaves both files unchanged. Internal DTD subsets and entity declarations are
rejected before parsing. A harmless external DOCTYPE is accepted; stdlib Expat
never fetches its external DTD/entities. Processing instructions/comments outside
MathML may be ignored; inside MathML they are rejected. Inputs are opened
nonblocking and must be regular files. There is **no overall work/case deadline**;
the invoking tool/child supervisor still supplies a finite watchdog. No shell,
network, external TeX, dependencies or models are used.

## Validation and later work

Focused synthetic tests:

```sh
python -B -m unittest discover -s experiments/m2b -p 'test_formula_mathml*.py'
```

Fixtures are independent invented equations, including a minimal `x=7` case;
no test loads publisher source or expected source/reference files. The historical
suite contains original/private fixture reads and must not be run wholesale under
a no-private-read constraint. T3 still needs independent input-boundary verification,
official-source acquisition, PDF/crop compatibility proof, distinct v1/v2 comparison,
and visual corroboration. Mathematical validity remains `not_run`.

## Composite MathText renderer (T2 — synthetic support verified)

B1/B2 correction validation: 10/10 focused tests pass (14.557 s); full M2b
passes 52/52 (20.069 s). Each GREEN command ran once with a 30-second tool
timeout. The two new rejection tests first observed RED: root-plus-descendant
annotations in both orders and clipped `electromagnetic` text incorrectly
returned success. The correction rejects these without altering input or existing
output. An uncommitted before/after CLI differential preserved byte-identical
minimal, root-only and complete two-line composite PNGs plus exact CLI results;
the isolation probe also preserved its CLI, output and sentinel. All five
security/resource probes remain passing. No mounts or resource controls changed.

The earlier runtime correction resolved Matplotlib's optional `Axes3D` warning.
Its sole additional read-only mount is installed `site-packages/mpl_toolkits/mplot3d` at
`/runtime/lib/python3.14/site-packages/mpl_toolkits/mplot3d`; no whole toolkit,
site-packages, home or repository bind was added. Matplotlib imports this optional
registry even for our 2D Figure/text/path artists; no 3D display is constructed.
Warnings are not suppressed and nonempty child stderr still fails closed.
All five isolation/resource probes remain passing. This is synthetic 2D support,
not publisher fidelity, visual corroboration or independent boundary approval.

```sh
python -B experiments/m2b/formula_mathtext.py --input /tmp/converted.json \
  --output /tmp/formula.png
python -B -m unittest discover -s experiments/m2b -p 'test_formula_mathtext.py'
```

This is **composite rendering**, not a full LaTeX compiler pass: installed
Matplotlib MathText (`usetex=False`) draws fixed algebra fragments; renderer-owned
curly brace paths and alphabetic text are anchored to the measured target fragment.
The AST, annotations, ordered line assignments, `with`, terminal comma/period,
and optional parenthesized integer label determine the display. No reference,
expected AST/image, raw TeX, publisher source or live case is read by this renderer.
`raw_latex`/`normalized_latex` and provenance are ignored, never executed.
Success: exit 0, empty stderr, stdout exactly
`rendered; fidelity=not_run; mathematical_validity=not_run\n`.
PNG generation proves neither visual fidelity nor scientific validity.

Accepted AST operations match the converter; leaf whitelist is single Latin
letters, theta/Gamma/pi/epsilon/Delta, and integers of 1–8 digits. Limits are
16 equations, 512 AST nodes, depth 32, 16 multiplication factors, six lines,
16 annotations, 32 alphabetic characters per annotation, and a 1–8 digit label.
Line indices must enumerate every equation once in order. Targets use converter
paths (`rhs.mul[0]`, etc.). Annotations can surround complete expressions or
factors separated only through `eq`/`mul`; targets inside scripts, fractions or
calls and overlapping/nested annotations (including the whole-equation root
`''` with any descendant, in either order) are **rejected**, not omitted.
Root-only annotations remain supported. After layout, the child draws once to
measure final pixel extents of every text and brace artist, including brace
stroke width. Any content outside the canvas is conservatively rejected before
writing a PNG; it is never cropped, omitted, resized or repositioned to claim a
pass. This includes annotation words that fit the alphabetic length bound but
extend off-canvas. There is no general layout engine or promise of publisher
geometry; explicit grouping unsupported by the converter is not inferred.

Inputs are nonblocking regular JSON files, at most 2 MiB. Validation precedes
sandbox execution and output writes. Rejections exit 2, empty stdout, exact
stderr `error: <diagnostic>\n`: `invalid JSON`, `invalid display`, `invalid AST`,
`invalid layout`, `invalid label`, `invalid annotation`,
`unsupported annotation placement`, `input exceeds 2 MiB`,
`input must be a regular file`, `output aliases input`, or
`output must be a regular non-symlink file`. Sandbox/runtime failure is
`isolated child failed`, including post-layout off-canvas content; non-PNG
output is `isolated child produced no PNG`.
OS/resource errors are `file access or resource failure`. Rejected input and
failed rendering preserve existing input/output. As with the converter, parents
must exist, hostile concurrent path mutation is unsupported, and interrupted
final writes are not transactional.

The child uses bwrap `--unshare-all`, `--new-session`, dropped capabilities,
cleared environment and a read-only root. Only the installed interpreter, stdlib,
explicit required packages (including bundled Matplotlib fonts), shared libraries,
two renderer/serialization source files and validated input are mounted read-only.
No whole home, repository or interpreter prefix is mounted. No external TeX,
shell, network, font download, dependency or model acquisition is allowed.
An audit hook also denies process creation/network; fontconfig probing receives
PermissionError and falls back to bundled fonts rather than executing `fc-list`.

Each child gets one CPU affinity, 10 CPU seconds, 20 seconds wall, 1 GiB address
space, RLIMIT_NPROC 16 (UID-level, not a cgroup), no core dumps, 1 MiB per file
(including stdout/stderr/PNG), and one 16 MiB tmpfs for all output/HOME/temp/cache.
These tighter file bounds stay below S2's 16 MiB output ceiling; image bounds are
1600×1600 at 144 dpi. Parent scratch is a fresh system temporary directory with
bounded input/stdout/stderr, removed on exit; no host-home/cache writes occur.
These are **per-child** controls, never an overall task/case deadline or retry.
`--probe isolation --sentinel /tmp/harmless-sentinel` checks denied network,
unmounted sentinel and absent `/bin/sh`; `memory`, `output`, `cpu`, and `wall`
probe address-space, file/aggregate disk, CPU kill and watchdog enforcement.
Probes use the same sandbox; CPU/wall probes tighten their limit to 1/2 seconds.
Success prints exactly `probe passed: <name>\n`, writes no output PNG, and exits 0.
Synthetic rendering/security tests are not real-case or independent fidelity proof.
