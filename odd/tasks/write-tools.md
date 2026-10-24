# Write tools and the permission design
Objective: an agent can write to the research record, with the right person in the loop, attributed.
Branch: `feat/harness-write-tools`.

## Permission design
- **Changing the scientific record needs a person.** `ledger_promote_draft` and `ledger_retract_source` open a Pi confirmation dialog showing what will change (claim, link and check; or the reason and the count of claims, artifacts and questions that will go stale). Declined: nothing is written. No interactive session: refused. The agent can ask; it cannot decide.
- **Importing into the library does not.** `library_import_run` is additive, idempotent (a repeat adds no sources, tested) and conservative (ambiguity stays pending, ADR-0005); it needs only a saved run inside the workspace.
- Every write is attributed to `agent:harness`; promotion uses a deterministic transaction id (`promote-<draftId>`) so a repeat is a replay.

## Specs
- `promoteDraft` uses the draft's own passing mechanical `locatorCheck`; a draft without one, a missing draft, or a ledger outside the workspace is refused. It records the claim, link and a locator-validity check only: whether the source supports the claim is a separate check and is not run.
- `retractSource` requires a non-empty reason; it changes no entity file; dependents appear in `stale()`.
- `importRun` reads a run saved by `discovery_search` (`savePath`), ingests each payload by provider format (json, atom, xml), reports a payload it cannot read, and admits the rest.
- Tools `ledger_promote_draft` (`destructiveHint`), `ledger_retract_source` (`destructiveHint`), `library_import_run`; manifests `evidence.link`, `prov.retract`, `lit.resolve` (additive to §10.3).

## Not done
Recording a semantic-support check (needs the verifier posture); resolving pending library entries or approving author and keyword proposals; reversing a retraction. **Not observed:** a person answering the dialog in Pi; a model calling these tools.

## Log
- **RED**: `Module './index.js' has no exported member 'promoteDraft'` (and `importRun`, `retractSource`).
- **GREEN**, container: harness 121/121 (nine of them the new write tests, first run); an existing registry test needed `prov.retract` in its expected list; lint 4 warnings and 2 infos after replacing a comma operator in my test.
- **Observed on Pi 1.4.0 without a model**: the three tools register inactive (820, 822, 907 B); startup still declares only the two discovery tools.
