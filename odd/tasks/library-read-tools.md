# Read-only library tools for the agent
Objective: an agent can read three derived views of a bibliographic library through Pi tools, lazily exposed, without being able to write or merge.
Branch: `feat/harness-library-read-tools`. `@gentle-science/harness` now depends on `@gentle-science/library` (workspace link; the lockfile gains only that importer line).

## Specs
- **S1** `queryLibrary(query, {workspace, libraryRoot, id?, direction?, maxDepth?})`: `reference_tree` (source id; `references` or `citations`; depth capped at 6), `keyword_groups`, `author_proposals`. Root validated inside the workspace, no symlinks, must contain `library/`; nothing is written. Lists capped at 200 with the rest counted. Load problems from invalid record files are returned, not hidden.
- **S2** Tools `library_reference_tree`, `library_keyword_groups`, `library_author_proposals`: sequential, `defaultActive: false`, `readOnlyHint: true`, explicit `workspace` and `libraryRoot`.
- **S3** Manifests `lit.expand`, `lit.keywords`, `lit.authors` (the last two are additions to the §10.3 `lit` list, additive per §23.4), found by `capability_search`, activated by `capability_describe`.

## Not done
Retrieval (`retrieve`) as a tool: it needs extracted text tied to sources, i.e. storing the extracted text as an asset of a version, which is the next design step. Discovery as a tool (network, needs a grant). Writing to the library.

## Log
- **RED**, container: `src/library-tools.test.ts(6,10): error TS2305: Module './index.js' has no exported member 'queryLibrary'`.
- **GREEN**, container: harness 83/83 (74 + 7 + 2).
- Full suite, container: all packages 0 failures, typecheck clean, lint 4 warnings and 2 infos.
- **Observed on Pi 1.4.0, no model**: ten capability tools registered and inactive (evidence 2, ledger 4, library 3 plus the two discovery tools active). Declared at startup: `capability_search` 452 B + `capability_describe` 321 B = 773 B, against 7,297 B if the nine capability tools (1343+1419+594+586+489+516+739+564+576) were active.
- **Not observed**: a model calling them; a permission extension honouring `readOnlyHint`.
