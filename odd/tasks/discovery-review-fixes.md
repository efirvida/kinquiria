# Literature discovery: fixes and improvements from the review of 2026-12-08

Objective: a search a researcher can trust and report: nothing dropped silently, counts that are true,
one gated path into the library, and state that survives partial failure.
Owner request: "métele mano a todo" (2026-12-08), after the review of every discovery flow.
Branch: `main`, working tree. Uncommitted files of another session exist (`packages/library/src/resolve*`,
`packages/workbench-server/src/library-service.ts`, `library-exclude.test.ts`, `tests/ui/src/zz-*.spec.ts`): never touch them.

## Rules for every unit
- Test-first: write the failing test, observe RED, then implement. Record RED and GREEN counts in the Log.
- No network in tests, no new dependency, no commit, no push (the parent verifies and commits).
- Per package: `cd packages/<pkg> && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js | grep -E "^# (pass|fail)"`;
  record the baseline count before the first edit. `node_modules/.bin/biome check <changed files>` with no new error.
- A change to an exported type that another package reads is reported in the Log with the name, so the next wave can follow it.
- UI is out of scope of waves 1 and 2. UI follows `CLAUDE.md` (the mockups are the specification).

## Wave 1 (parallel, disjoint surfaces)

### T1 `packages/discovery`: true counts, fielded OpenAlex, parallel run
- S1.1 Coverage carries, for every status, `returned` (records kept so far, also when a later page failed or was rate limited)
  and `total` when the provider states how many records match (OpenAlex `meta.count`, Crossref `message.total-results`,
  Semantic Scholar `total`, PubMed esearch `count`, arXiv `opensearch:totalResults`, IEEE `total_records`, Scopus
  `opensearch:totalResults`, WoS `metadata.total`). Add an optional `Connector.total?(body, request)`; a provider that
  does not state it leaves `total` absent, never 0.
- S1.2 OpenAlex translates fielded terms when the whole query can be expressed: OpenAlex has `title.search`,
  `abstract.search`, `title_and_abstract.search` and `raw_author_name.search` filters (check the current OpenAlex
  documentation before writing; record what was read). A query it still cannot express stays `unsupported_query`
  with a reason that names the construct.
- S1.3 PubMed pages past its first 200 ids (it has no `nextPage` today), within the per-connector request cap.
- S1.4 Providers are asked concurrently (different hosts), each with its own spacing; one failing never stops another;
  the coverage order stays the order of `input.connectors`. Spacing per host is shared between runs in the same
  process (see `host-limit.ts`), so two searches in a row respect a provider's interval.
- S1.5 `runDiscovery` accepts `onProgress?(event)` and reports per provider: started, each page (returned so far,
  total when known), finished with its status. `signal` aborts all providers.
- S1.6 `Retry-After` in HTTP-date form is honoured.

### T2 `packages/harness` store and import
- S2.1 `importWorks` (`discover-import.ts`): a throw while admitting one work does not abort the others; it returns an
  entry with action `failed` and the reason. A work already imported to that library returns action
  `already_in_library` with its `sourceId` instead of vanishing.
- S2.2 `discover-store.ts`: a run or expansion id is taken with an exclusive create (two writers never share an id).
- S2.3 `workKey`: an arXiv DOI (`10.48550/arXiv.<id>`) and the bare arXiv id give the same key; stored works written
  with the old key are still found (alias), not duplicated.
- S2.4 `discover-merge.ts`: `openAccess` and `retracted` disagreeing between providers is kept as a listed conflict
  (`conflicts` on the merged fields or beside them) instead of a silent OR; `retracted: true` from any provider still
  shows as retracted.

### T3 `packages/harness` one gated path for the agent
- S3.1 `library_import_run` (`write-tools.ts`, `extensions/write.js`) asks the person to confirm, as `discover_import`
  does, showing how many entries and from which run; without a person it refuses. Manifest text updated.
- S3.2 `skills/literature-review/SKILL.md` teaches `discover_run` → `discover_screen` → the person reviews in the app →
  `discover_import` (person's confirm). Relevance comes before import. `discovery_search` stays for a single lookup only.

### T4 `packages/workbench-server` state
- S4.1 `sessionRun` (`discover-state.ts`) aggregates every run of the session (queries, found, screened) and lists their ids.
- S4.2 A citations refresh that reached only some articles keeps the earlier citing works of the articles it did not
  reach (`citations.ts`); an HTTP error while resolving a DOI ends as a recorded `failed`, not a rejection.
- S4.3 `savedRun`: "new since last time" compares only against providers whose coverage was `ok` in the earlier run,
  and the new keys are stored with the run, not only their count.
- S4.4 `discover.expand` is gated on the OpenAlex key exactly as the citations refresh is (same reason text), or sends the key.

## Wave 2 (after T1 and T2 are verified)

### T5 harness + server: no silent cap, one budget, progress and cancel
- S5.1 The per-provider trim to `ceil(100 / providers)` is removed: a search keeps what it asked each provider for.
  A person's search asks 100 per provider by default (cap 500). Each query's coverage records `requested`,
  `returned`, `kept`, `total` and `omitted` per provider, and the request URLs and connector version.
- S5.2 The DOI checks run under the search's budget and are reported (`doiChecks`), in `discover.search` and in expansion.
- S5.3 `discover.search` and `discover.expand` emit per-provider progress events and can be cancelled (`discover.cancel`).
- S5.4 `discover.search` returns `omitted`, `total` per provider and the query each provider received.

### T6 agent search quality
- S6.1 The constraints of `discover.ask` (years, providers, screen limit) are enforced by the tool layer for that session.
- S6.2 Each agent judgment stores the screening prompt version (hash) and the criteria it was given; `discover.ask`
  accepts optional inclusion and exclusion criteria and the judge sees them.
- S6.3 After screening, the agent runs one refinement round: terms taken from the works judged relevant, new queries,
  only new works screened; it stops when a round adds fewer than a stated share of new relevant works or the budget ends.
- S6.4 The agent's summaries say which works are already in the library.

## Wave 3: UI that the mockup already draws
Wire the elements `docs/design/mockups/discover.html` has and the app shows as unavailable: "Ask the agent to screen"
(expansion candidates), "Re-assess with abstract", "Details" of the last run. Anything the mockup lacks waits for a
mockup page from the owner (list in the final report).

## Log
T1 baseline: packages/discovery 163 pass, 0 fail (before any edit).
T1 RED: new src/true-counts.test.ts with types stubbed, no behaviour: 12 pass / 28 fail (40 tests).
T1 GREEN: packages/discovery 203 pass, 0 fail (163 + 40 new); biome check clean on the changed files. Whole suite takes ~2 min because two existing tests sleep on the real clock (Retry-After 30 s x3).
T1 exported names: `Connector.total?(body, request)`, `Connector.nextPage?(body, request, context?: { wanted })` (third argument optional, additive), `ProviderCoverage.total?` (and `returned` is now always set, 0 for unavailable/unsupported_query), type `DiscoveryProgress` (kind started | page | finished, provider, returned, total?, status), `runDiscovery({ onProgress })`, `statedTotal` (providers.ts, internal), `spaceRequest` (host-limit.ts, internal, not exported from index).
T1 changed existing test: discover.test.ts "stops at the request budget" now asserts the statuses as a set (ok + budget_exhausted): providers run at once, so the one request goes to whichever asks first.
T1 S1.2: no web tool and no network, so the OpenAlex filter names (`title.search`, `abstract.search`, `title_and_abstract.search`, `raw_author_name.search`, comma = AND between filters) are the ones the task states, UNVERIFIED against live documentation. Translated: an AND of parts, each part one field (same-field parts merged into one filter), unfielded parts into `search`; `title:x OR abstract:x` (same value) -> title_and_abstract. Refused with the construct named: OR/group mixing fields, a lone negated fielded term, a comma or | inside a fielded value.
T1 S1.3: PubMed esearch pages with retstart/retmax, stopping at `wanted`, the stated count or a short page, inside the 6-request cap (500 wanted = esearch+efetch x3).
T1 S1.4/1.5/1.6 done: concurrent providers, spacing shared per host and per clock (WeakMap, queue per host), a listener that throws is ignored, abort rejects after every provider stopped, Retry-After in seconds or HTTP date (past date -> backoff, far date capped at 30 s).
T1 NOT done: nothing from S1.1-S1.6 left out. Not verified live (no network): every provider's total field name, and OpenAlex filters.
- T2 (parent-verified): baseline 621, RED 4 failing, GREEN harness 580/0 without the pdf test files (FIFO test hangs here). `importWorks` returns optional `outcomes` (`failed`, `already_in_library`); `mergeFieldsWithConflicts`, `FieldConflict`, `StoredWork.conflicts?`; arXiv DOI keys as `arxiv:<id>` with fallback; ids claimed with `wx`. Conflicts list only the booleans, not which provider said what.
- T3 (parent-verified): `importRun` needs a person (`ui` required, result gains `status`); skill rewritten around discover_run → discover_screen → person → discover_import. Harness 580/0.
- T4 (parent-verified): discover+citations+ask 45 pass, 1 fail (`library.importFile … .bib`, failing before T4, cause not isolated). RED seen only as a compile error. `run.runIds`, saved `newKeys` (kept in `.kinquiria/discover/saved-new/`), `openAlexKey`, `NO_KEY_REASON`. Expansion is gated on the key but does not yet send it (harness walk): moved to T5.
T5 baseline: harness 580 pass / 0 fail (pdf test files excluded); server discover+citations+ask+contract 53 pass / 0 fail (the `.bib` failure did not reproduce).
T5 RED: harness expansion (new discover-expand.test.ts, types stubbed) 1 pass / 8 fail of 9; discovery-tools (types stubbed, `counts: []`) 5 fail; server 33 pass / 7 fail of 40 (behaviour, after the protocol stubs).
T5 GREEN: harness 595 pass / 0 fail (580 + 15 new/replaced); server 59 pass / 0 fail (53 + 6 new); workbench-app `tsc --noEmit` clean; biome clean on changed files.
T5 harness (names): `ProviderCount`, `coverageRecord(result)`, `PERSON_SEARCH_LIMIT` (100), `MAX_SEARCH_LIMIT` (500) (defined in discovery-tools.ts, re-exported through discover-tools.ts so the index carries them); `searchProvidersDetailed` returns `counts: ProviderCount[]` (requested, returned, kept, omitted, total?, requests, connector, status) and `SearchContext` gains `signal`, `onProgress`; limit validated 1..500, default 25 for the agent. The per-provider trim to ceil(100/n) and the 100-row overall cap are gone; a provider keeps what it was asked for, the rest is counted in `omitted`. `RunQuery.coverage` entries gain optional connector, requested, kept, omitted, total, requests. `DoiChecks` {requested, cached, checked, skipped, unverified}, `verifyDoisDetailed`, `DOI_CHECK_BUDGET` (200, was 300); `verifyDiscoverWorks` returns `doiChecks`. `runDiscover` (agent `discover_run`) keeps its own limit (default 25, cap 500, said in the tool description), returns `doiChecks`. `ExpansionRecord` gains optional `seedsDropped`, `frontierDropped`, `doiChecks`; `expandFromSeeds` accepts `openAlexKey` (sent as api_key, never stored), `sleep`, `onProgress`, `signal`; retries 429/5xx up to 4 attempts with Retry-After or backoff; a cancel ends as stoppedBy "error", detail "cancelled" (no new enum value, so the renderer's union is unchanged).
T5 protocol (all optional, renderer compiles): `discover.search`/`discover.expand` param `searchId`; `discover.search` result `omitted`, `doiChecks`, per provider `requested`, `returned`, `kept`, `omitted`, `total`, `requests`; expansion summary `seedsDropped`, `frontierDropped`, `doiChecks`; `discover.import` result `outcomes` (failed with reason, already_in_library with sourceId); NEW method `discover.cancel {searchId} -> {cancelled}` and NEW event `discover.progress {searchId, operation search|expand, kind started|page|finished, provider?, returned?, total?, status?, used?, budget?, fetched?}` (both declared in methods.ts; a cancelled search ends with error code `cancelled` and records nothing). A person's search default is now 100 per provider, cap 500 (was max 100).
T5 decisions: DOI checks are budgeted by their own cap (200 per search or walk) outside the provider request budget, reported as `doiChecks`; a skipped check keeps the work as unverified. A person's `discover.search` with a `searchId` already in use is refused. Library-changed is emitted when `imported` has at least one entry (admitted/matched/pending), also when another work failed.
T5 outside the listed surfaces: packages/workbench-server/src/contract.test.ts (the contract test requires every method and event to be exercised: added `discover.cancel` and a `searchId` on the search it already runs). Changed existing tests: discovery-tools.test.ts (two trim tests replaced by the new rule, the budget test made order-independent, providers run at once), discover.test.ts import test (a repeat import now lists `already_in_library`).
T5 NOT done: UI for progress/cancel (wave 3, needs the mockup); `discover.saved.run` takes no searchId (its search runs without progress or cancel); no cap on how many concurrent operations; live OpenAlex `api_key` behaviour on expansion unverified (no network).
