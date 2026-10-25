# Domain review lenses as assets (#10)

Done by the orchestrator directly.

## Allowed edit surfaces

packages/harness/**
odd/tasks/review-lenses.md

## Observed

- **Three versioned lenses** in `packages/harness/lenses/` (shipped in the package): `methodological-rigour@1` and `statistical-validity@1` for methodological assessment, and `citation-integrity@1` for semantic support. Each is Markdown with front matter (`id`, `version`, `title`, `dimension`) and a list of questions.
- **`loadLenses`** validates every file, collecting all its problems; an invalid lens is reported and skipped. **`lensBrief`** names each lens `id@version` with its questions and refuses an unknown id.
- **`review_panel` accepts `lenses`:** every reviewer gets the same lens questions in its brief, so a check can record the lens it followed. The orchestrator prompt mentions them.
- **Tests:** RED (TS2305, missing exports), then GREEN: 4 tests (packaged lenses valid, invalid reported, brief and unknown id, panel briefs carry the questions). Harness 301/0; biome at the baseline.

**Not done:**
- writing the lens id and version into the `CheckRecord.procedure` automatically; the orchestrator does it when recording;
- domain-specific lenses beyond these three, which per ADR-0016 are added when a real field needs them.
