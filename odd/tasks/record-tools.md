# Handoff and manuscript build as tools
Objective: an agent can read the resumable state of a record and build a manuscript that fails closed, without leaving the workspace.
Branch: `feat/harness-handoff-writing`. `harness` now depends on `writing` (workspace link; lockfile gains that importer line).

## Specs
- `buildRecordHandoff` returns the handoff Markdown (integrity first), `integrityOk`, and a truncation flag; capped at 30000 characters with the truncation stated. A drifted record puts "Resolve before relying on anything below" first.
- `buildRecordManuscript` fills a template (at most 1 MiB, inside the workspace) from the ledger into an output directory inside the workspace; an unresolved placeholder stays visible, is reported, and `ok` is false.
- Tools `ledger_handoff` (rebuilds the disposable index) and `writing_build`, inactive until described; manifests `prov.query` and `manuscript.check` (both names are in §10.3).

## Not done
PDF/docx conversion (needs pandoc and an engine; `packages/writing` has it); `refs.bib` consistency check as a tool (`checkBib`); checking that the text says something true. **Not observed:** a model using either tool.

## Log
- **RED**: `Module './index.js' has no exported member 'buildRecordHandoff'`.
- **GREEN**, container: harness 130/130; `pnpm install --offline --frozen-lockfile` accepts the lockfile; lint 4 warnings and 2 infos (checked on the whole repo before committing this time).
