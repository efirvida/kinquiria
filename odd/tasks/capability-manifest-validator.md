# Capability manifest validator (#15)
Objective: `packages/core/schemas/capability.schema.json` is enforced by a validator that reports every problem instead of throwing.
Branch: `feat/core-capability-validator` from `b4144ad`. Not committed; no push/PR/merge until authorized.

## Specs

- **S1 — Shape.** `validateCapability(value): readonly ValidationProblem[]` and `isValidCapability(value)` in `packages/core/src/capabilities.ts`, mirroring `validateEvent`: same `ValidationProblem {path, message}` (reused from `events.ts`), all problems collected, `$`-rooted paths, exported from `index.ts`. A `CapabilityManifest` type is added; none existed.
- **S2 — Exactly the schema.** Required fields, patterns, enums, `minLength`, `integer`/`minimum`, and `additionalProperties: false` at the top level, `cost`, `oracle` and each `modelProfile` entry. Nothing the schema does not state.
- **S3 — No drift.** A test reads `capability.schema.json` from disk and compares the validator's id/namespace patterns, every enum, the required list and the allowed top-level properties to it.
- **S4 — Non-goals.** No JSON Schema library, no semantic checks (honesty of `determinism`, `produces` matching code), no registry.

## Decisions on ambiguity

- **D1 — "Unknown namespace" (superseded by D1b).** The worker found no namespace enum in the schema, only `^[a-z][a-z0-9-]*$`, and first accepted a well-formed unlisted namespace.
- **D1b — Namespace enum (parent decision, owner to confirm).** #15 asks to reject an unknown namespace, which a pattern cannot do. ARCHITECTURE §10.4 lists 11 namespaces (`lit doc evidence figure math data code compute hpc render prov`), but §10.3's taxonomy also uses `bib`, `cite`, `journal`, `manuscript` and `table`. The schema now carries the union of the 16 as an `enum` (pattern kept), and `CAPABILITY_NAMESPACES` mirrors it, guarded by the drift test. A well-formed unlisted namespace gives `unknown namespace: <ns>`. Adding a namespace is an additive schema change (§23.4). No manifest in the repo uses a namespace outside the list (`git grep emitsDerivation` finds only the schema).
- **D2 — Prefix vs namespace.** The schema does not require the id's prefix to equal `namespace`; the validator does not either.
- **D3 — Empty-but-present strings.** `minLength: 1` only: `" "` is accepted, as in the schema. Differs from `validateEvent`, which trims.
- **D4 — `undefined`.** Treated as absent (as after JSON serialisation); required → "is required", optional → ignored.
- **D5 — Numbers.** `tokens` must be an integer >= 0; `wallSeconds` a finite number >= 0 (NaN/Infinity cannot occur in JSON).

## Tasks

- **T1** | S1–S3 | parent, test-first | done — RED then GREEN, below.

## Log

- **L1 — RED**, `cd packages/core && pnpm test` with only the test file present:
  ```text
  src/capabilities.test.ts(17,8): error TS2307: Cannot find module './capabilities.js' or its corresponding type declarations.
  src/capabilities.test.ts(36,41): error TS7006: Parameter 'problem' implicitly has an 'any' type.
  src/capabilities.test.ts(391,49): error TS7006: Parameter 'problem' implicitly has an 'any' type.
  src/capabilities.test.ts(400,25): error TS7006: Parameter 'problem' implicitly has an 'any' type.
  [ELIFECYCLE] Test failed.
  ```
- **L2 — GREEN.** One test first failed on my own expectation (problem order for `cost`/`modelProfile`/`oracle`); the test was corrected, not the validator. Core 118/118 (was 45). Workspace: ledger 136, compute 13, library 209, harness 49, writing 36, cli 16; typecheck 0; lint 4 warnings / 2 infos (baseline).
- **L3 — Harness flake.** In the full `pnpm test`, harness failed only `rejects a FIFO without blocking the public readPdf deadline` (48/49), which stopped the run before writing/cli. Harness rerun alone: 49/49; writing and cli run alone: 36/36, 16/16.
- **L4 — Criteria.** #15(1) collects all: "returns the exact list for a manifest with several defects", "does not throw on hostile input". #15(2) namespace, malformed id, missing/invalid determinism: the `#15 criterion 2` describes. #15(3) negative tests: the whole file.
- **Limits.** Agent-authored tests, no independent verifier. Structure only; patterns are duplicated as constants and guarded by the drift test, not derived at runtime (core has no fs dependency in `src`).
- **L5 — D1b.** RED: `capabilities.test.ts` first failed to compile (`has no exported member 'CAPABILITY_NAMESPACES'`). With the export present but the rule disabled, `rejects a well-formed namespace outside the §10.3 taxonomy (#15 criterion 2)` failed (`actual: []`). GREEN: core 120/120; also `accepts every namespace of the §10.3 taxonomy` and `uses the schema's namespace enum`.
- **Slice boundary.** One PR of about 815 lines (validator 334, tests 434), over the 400 budget. The validator and its negative tests are one work unit; splitting them would ship either untested code or tests for missing code. Same call as the CLI (#56).
