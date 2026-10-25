# Named libraries with an ordered resolution path

Objective: implement the backend-only slice of issue #191 and ADR-0009, preserving the unnamed single-library APIs. No UI, mockups, dependencies, source migration or persistent cross-library merge.

## Specs

- **S1** Filesystem manifest create/read/rename: immutable lowercase slug id (1–63 characters), display name and injected creation timestamp. Existing manifests and invalid names/ids are refused without replacing stored data. No manifest means unnamed, not invalid.
- **S2** Explicit-path JSON registry: register id/root once, reject duplicate ids at different roots, unregister without deleting files, list name/root/status and source count when ok. Missing, mismatched and unnamed libraries remain visible.
- **S3** Ordered `<project>/libraries.json` resolution with optional declarative share/read_only policies. Preserve missing entries while resolving the rest. JSON replaces proposed YAML because neither backend package declares a YAML parser; no dependency added. No implicit fallback for absent configuration.
- **S4** Qualified references split only the first colon. Cross-library catalog lists independent records and provenance, grouping equal normalized DOIs only as view-only equivalence candidates. Existing ids/locators are unchanged.
- **S5** Cross-library search reuses unchanged `retrieveFromLibrary`, one rebuilt index per library; tags hits, merges scores descending, resolves ties by path order, and reports missing/degraded libraries. Existing unnamed retrieval still works.
- **S6** Lazy READ tools `library_list_libraries`, `library_search_across`; WRITE tools `library_create`, `library_register`, `library_rename`, with manifests and exports. Workspace confinement includes registry roots and symlink refusal. Create/register are additive; rename needs a person. Write results carry `agent:harness`.

## Observed

- **Built:** S1–S6 backend modules, tools, manifests and ADR implementation note. No existing retrieval implementation was changed.
- **RED:** initial build reported missing new exports; both focused compiled test files failed to import those exports. After the backend passed, the tool-registration test separately failed because `library_list_libraries` was absent.
- **GREEN:** focused library 5/5; focused harness 5/5, including tool registration, write gating and unnamed-library regression.
- **Preservation:** existing `retrieveFromLibrary` source is untouched; existing retrieval tests and the new unnamed-library test pass. This is additive rather than a change to an existing command parser/helper; no base-commit differential execution was performed.
- **Checks:** library suite 471/471; harness suite 227/227; TypeScript build passed. Final root `biome check .`: 0 errors, baseline 4 warnings and 2 infos.
- **Not observed:** live Pi/model calls, real multi-library corpora, concurrent registry writers, crash recovery of metadata writes, retrieval quality or latency across corpora, or deployed UI behavior. Tool registration/execution is exercised with a deterministic fake host only.

## What remains open

Copying sources between libraries (with provenance); sharing/access control and policy enforcement; a single index over the path; migrating existing record ids/evidence locators; all UI and mockups. Registry/manifest writes use straightforward filesystem JSON writes, not transactional journaling; concurrent-writer coordination is not provided. Raw per-library BM25 scores are not calibrated across libraries. Attribution on management tools is returned metadata, not a new persisted audit trail.

## Log

- Read issue #191 and ADR-0009 before changes. The user's backend-only scope supersedes the issue body's earlier not-for-implementation/UI-first framing for this work.
- Initial Biome check: 9 new errors (format/import ordering and one unsafe optional assertion), plus the baseline 4 warnings and 2 infos. Corrected only allowed files; a second pass exposed two remaining layout changes in one file, then the final check passed with no errors.
