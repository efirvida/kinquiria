# Source-assisted formula converter (T1)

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
integers; repeated container/row labels must agree. Empty cells are spacing, not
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
a no-private-read constraint. T2/T3 still need isolated full annotation rendering,
independent input-boundary verification, official-source acquisition, PDF/crop
compatibility proof, distinct v1/v2 comparison, and visual corroboration.
Mathematical validity remains `not_run`.
