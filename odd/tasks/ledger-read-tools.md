# Read-only ledger tools for the agent
Objective: an agent can query an existing ledger (lineage, impact, stale dependents, drift) through Pi tools, without being able to write.
Branch: `feat/harness-ledger-read-tools` from `d5a6c24`. Follows #28 (lazy exposure).

## Specs
- **S1 — Service.** `queryLedger(query, {workspace, ledgerRoot, id?})` in `packages/harness/src/ledger-tools.ts` for `lineage` (claim id), `impact` (source id), `stale`, `drift`. Both path boundaries are validated before `FileLedger` is constructed (its constructor creates directories); a non-ledger directory is refused and left untouched. Lineage returns at most 200 nodes and counts the rest.
- **S2 — Read-only.** No operation changes any file under the workspace (compared by hash before and after).
- **S3 — Tools.** `extensions/ledger.js` registers `ledger_lineage`, `ledger_impact`, `ledger_stale`, `ledger_drift`: sequential, `defaultActive: false`, `annotations.readOnlyHint: true`, explicit `workspace` and `ledgerRoot`.
- **S4 — Capabilities.** Manifests `evidence.lineage`, `evidence.impact`, `prov.staleness`, `prov.drift` (the last two names are additions to the §10.3 taxonomy, additive per §23.4), listed by `capability_search` and activated by `capability_describe`.
- **Non-goal.** Writing: admitting sources, promoting drafts, recording checks. Needs an attribution and permission design; separate unit.

## Log
- **RED**, container, `pnpm test` in `packages/harness` with only the tests: `src/ledger-tools.test.ts(8,10): error TS2305: Module './index.js' has no exported member 'queryLedger'.`
- **GREEN**, container: harness 74/74 (was 64); the rest unchanged (core 121, ledger 170, compute 13, library 209, writing 36, cli 19); typecheck clean; lint 4 warnings and 2 infos.
- **Observed on Pi 1.4.0, no model**: `ledger_lineage` 594 B, `ledger_impact` 586 B, `ledger_stale` 489 B, `ledger_drift` 516 B registered and inactive; active tools stay `capability_search` (441 B) and `capability_describe` (321 B).
- **Not observed**: a model calling these tools; the tools' `annotations` being honoured by a permission extension.
