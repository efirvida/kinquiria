# UniMERNet base — one probe, 5 of 6 frozen items exact, terminal punctuation fails

**M5 front 1.** Owner authorized one additional specialist backend ("sihaz lo q entiendas", answering a
proposal capped at 3 GiB download / 6 GiB disk / one CPU inference / no network during inference).
This is a **second, separately authorized attempt** on the same frozen crop; the tiny probe and its
recorded failure are unchanged (`unimernet-probe.md`).

## What ran

- Model `wanderkid/unimernet_base`, revision `af898d48ebb1765cd3511d88f5d5f7c92279c731`, Apache-2.0.
  7 assets, 1,302,913,570 bytes downloaded once with `curl`; LFS SHA-256 and Git blob ids verified.
  Same pinned code, environment and namespace as the tiny probe. Combined setup disk afterwards
  4,052,508,672 bytes allocated (< 6 GiB).
- One inference: exit 0, 49.8 s wall, 43.5 s user CPU, peak RSS 4,754,100 KiB, 345 token ids.
  Prospective bounds for this probe were set by the agent: 900 s CPU, 1200 s wall, 8 GiB address space
  (base needs more memory than tiny's 4 GiB). No retry.
- Inputs frozen crop SHA-256 `0acfe910…`; reference SHA-256 `eb818ff0…` unchanged.

## Result against the frozen criteria (`formula_compare_base.py`)

| Item | Result |
|---|---|
| Exact AST (4 equations) | pass |
| Annotation target/text/brace position (overbrace *inviscid*, underbrace *smearing*) | pass |
| Line assignment `[[0,1],[2,3]]` | pass |
| Connector `with` | pass |
| Label `(2)` | pass |
| Terminal punctuation `[",",",",",","."]` | **fail** — output has `["",",",",","."]` |

Overall frozen-criteria status: **fail** (the criteria require every item). Not relaxed.

**Reference observation, not a correction.** The crop shows no comma between *smearing* and *with*, so the
frozen reference's first terminal comma may be a defect. Per `protocol.md`, a reference correction needs
a new version/hash with before/after, author and reason, and the old comparison stays failed. None was
made; this is for the owner to decide.

## Limits

- The comparator was written **after** seeing the output (agent-authored, three unit tests, no independent
  verification). It implements only the frozen normalizations; a parser bug was fixed (grouping braces, `Δ`
  binding) before the final run, and the earlier mismatching output is not retained.
- Render/syntax: `not_run`. Mathematical validity: `not_run`. Not a scientific-validity claim.
- Cost/bounds as for the tiny probe: polling and per-file limits, not a hard aggregate quota; no
  independent security review; the PDF crop (not a TeX original) is the input.
- One crop, one model: no claim about UniMERNet base on other formulas.
