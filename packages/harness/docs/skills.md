# Skills

Method skills: instructions for *how to reason* over capabilities, adding no new code (`ARCHITECTURE.md` §10.1). Implemented: [`literature-review`](../skills/literature-review/SKILL.md), a suggested path that records no chain position. The table below lists candidates that are not implemented.

Prospective candidates, not implemented or experimentally validated:

| Skill | Arrives | Why not earlier |
| --- | --- | --- |
| Systematic search protocol | M2 | Needs a real search to be reproducible against |
| Bibliographic resolution | M2 | Needs real imports and pending conflicts; use the common resolver, not prompt-only canonical merges |
| Native table and bounded formula extraction | M2 | Needs versioned assets, raw/typed cells or raw/normalized LaTeX, locators and fidelity review |
| Calibrated chart digitization | M3 | Needs one chart-to-table/local-analysis case with scales, series, calibration and uncertainty |
| Replication protocol | M3 | Needs exact execution records and declared reproduction tolerances; reproduction is not methodological validity |
| Statistical reporting | M3 | Needs the data capabilities |
| Dimensional analysis check | M6 | Cheap oracle, but no vertical needs it yet |

Follow [ADR-0004](../../../docs/decisions/0004-local-first-scientific-extraction.md)'s local-first order: structured originals, geometry, local OCR/specialist ML, bounded human assistance, then explicitly authorized cropped vision. MarkItDown, table tools and pix2tex remain untested candidates. Retain original assets/hash/version and tool/model/settings provenance, and record real CPU/GPU/time/human/monetary costs; local models can be nondeterministic. Native cells are not chart estimates; LaTeX rendering is not fidelity or mathematical validity. Require sandboxed rendering without arbitrary TeX shell/network access; no mandatory SymPy.

[ADR-0005](../../../docs/decisions/0005-canonical-bibliographic-ingestion.md) requires stable internal IDs, import-scoped key aliases and idempotent admission. Keep unresolved/conflicting references pending and original mentions separate from canonical CitationEdges, claim support/refutation and collections. Do not merge authors by name, expand keyword synonyms implicitly or silently retarget evidence after identity correction. Bibliographic skills query the derived index, not reparsed prose; federation is view-only without separate write authorization. The ADRs' acceptance examples are prospective, not tests run.

A skill is only added when a real research task needs it. Skills written in advance of need are how a project accumulates capabilities nobody uses.

The shared sequence is M0a guarantee contract; M0b dogfood falsification; M1 identity/idempotence + durable integrity; M2 imports/resolution/graph queries, native tables and a bounded formula case; M3 one calibrated chart-to-table/local-analysis chain; M4 handoff/reuse; M5 demand-driven extensions + remote compute; M6 traceable writing. All scientific M0 observations remain pending. Method skills must preserve the distinction between locator validity, semantic support, execution reproduction and methodological assessment, with revision-bound `pass`, `fail`, `inconclusive`, `not_run` results—not global scientific `verified`. A skill is guidance, not a proven enforcement mechanism. Existing skeleton types/schemas require later alignment; this task does not implement them.
