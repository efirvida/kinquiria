# capability_search must find a capability by the name of its tool
Objective: a real model (gpt-6-luna) asked to use `ledger_drift` called `capability_search` three times with that name and found nothing, because search matches only the capability id, namespace and description (`prov.drift`), not the tool name. It then reported that no such capability existed.
Branch: `fix/harness-search-by-tool-name` (checked out here, installed offline). Package: `packages/harness`.

## Specs
- **S1** `CapabilityRegistry.register(manifest, aliases = [])` in `packages/harness/src/registry.ts` takes optional alias strings (the Pi tool name, e.g. `ledger_drift`); `search` treats the aliases as part of the searched text, and also matches a query word against the alias with underscores read as separators (`ledger_drift` matches the words `ledger` and `drift`). `describe` and `namespaces` are unchanged.
- **S2** `CapabilitySummary` gains `tool?: string` (the alias of the first tool, when one was registered), so a search result tells the model which tool the capability enables. `capabilityExtension` in `packages/harness/src/exposure.ts` registers each entry's tool name as its alias, and the `capability_search` description says that a tool name can be searched. A query that is exactly a registered tool name must return that capability first.
- **S3** The word-based ranking and filler removal already there are unchanged; existing tests keep passing (some may need the new optional field: say which in the Log).

## Tasks
- **T1** | S1-S3 | test-first | tests first in `packages/harness/src/registry.test.ts` and `exposure.test.ts`; observe them FAIL.
- **T2** | S1-S3 | implement until green.
- **T3** | docs | append a Log: RED line, GREEN counts.

## Rules
Do NOT commit and do NOT push (the parent verifies and commits); no network; no new dependency. `cd packages/harness && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js extensions/*.test.mjs | grep -E "^# (pass|fail)"` (harness is 194 passing) and `node_modules/.bin/biome check .` from the root must report exactly 4 warnings and 2 infos, no errors.

## Log
- T1 / RED: harness reported `# pass 194`, `# fail 2` before implementation. The description test failed as intended; the search test initially used an invalid `aaa` namespace (corrected to `lit`), so its initial failure was a fixture error rather than the intended alias assertion. Registry tests added before implementation also failed compilation with `TS2554: Expected 1 arguments, but got 2` for alias registration.
- T2 / GREEN: harness reported `# pass 199`, `# fail 0` (194 existing tests plus five new tests). S1-S3 covered: aliases and underscore-separated words, first-tool summaries, exact tool-name priority, extension registration and search description; existing ranking, filler removal, describe and namespaces preserved. No existing test expectations needed the optional field changed.
- T3: recorded RED/GREEN evidence here. Initial fixture and formatting errors were corrected; no dependencies added, no network, no commit or push.
- **Parent review**: harness 199/199 and lint (4 warnings and 2 infos) repeated by the parent. With the real capability set: `ledger_drift`, `ledger_retract_source`, `discovery_search`, `library_bibliometrics`, `orcid_lookup` and `scout_check_refs` each return their own capability first, with the tool shown (`prov.drift [ledger_drift]`); the phrase "retract source" still puts `prov.retract` first.
