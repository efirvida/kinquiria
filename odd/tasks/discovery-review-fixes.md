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

### T9 the refinement round screens only new works (S6.3)
- `discover_screen` on a run of a session judges only works that no earlier run of the same session found; works
  seen before are reported as skipped (counted apart), not judged. The person's screen limit is spent only on new works.
- `buildAskPrompt`'s refinement text stays true ("only the new works are judged").

### T10 the two red tests
- `tests/ui/src/discover.journeys2.spec.ts` J3 (expansion yields 1 row, 3 expected) and `packages/workbench-app/test/vite-build.test.ts`
  "production renderer builds without warnings": find the cause; fix the code when the app is wrong, the test only when
  the test is stale (say which, with evidence). UI rules of CLAUDE.md apply to any UI change.

### T11 server: saved searches and concurrent operations
- `discover.saved.run` accepts an optional `searchId`: progress events and `discover.cancel` work as for `discover.search`.
- At most a stated number of discovery operations (search, saved run, expand) run at once per server; one past it is
  refused with a reason, never queued silently.

### T12 harness: library status in every summary, conflict provenance
- The summaries of `discover_import` and `discover_expand` carry `inLibrary` as `discover_run`/`discover_get` do.
- A merged `openAccess`/`retracted` conflict records which provider said what.

### T13 mockup pages for what the app could not draw (owner, 2026-12-09: "las maquetas que faltan puedes desarrollarlas siempre que conserven el estilo general de la aplicacion")
- In `docs/design/mockups/discover.html` (+ `discover.css`), in the existing style and patterns, nothing new in look:
  (a) a search in progress: per-provider progress (returned so far, total when known, status) and a Cancel control,
      for a person's search, a saved search and an expansion; the cancelled and the "busy" (4 running) states;
  (b) the inclusion/exclusion criteria and the screen limit of an agent session, where the person sees that session's run;
  (c) in the run's Details, per provider: requested, returned, kept, omitted, total, and the DOI checks.
- Then the app implements them (CLAUDE.md rules 1-2), as a separate unit.

### T14 the app draws what T13 added to the Discover mockup
- Search progress and Cancel (person's search, saved search, expansion), cancelled and busy states, from `discover.progress`,
  `discover.cancel` and the `busy` refusal; the session criteria in the Agent dock; the per-provider table and DOI checks
  in the run Details. CLAUDE.md rules 1-2: parity gate and light/dark screenshots, looked at, differences listed.

### T15 Discover drift the parity gate found (T14)
- Build mode: the app lists PubMed and IEEE Xplore (real providers) that discover.html does not draw; provider order,
  keyed state and term groups differ. Sources mode: "Choose from library…" disabled and "change" in the app, the
  mockup's "review" link missing. Session dock: the app's shared SessionTranscript draws a labelled "Agent conversation"
  region and a list (as agent-dock-grounded.html), discover.html's dock is a plain div.
- Ask mode Options has no inclusion/exclusion inputs: a person cannot set the criteria the app now shows.
- Decide per item: the app follows the mockup, or the mockup is updated (owner authorised new mockup content in T13).

### T16 the remaining visible differences of Discover (from T15)
- Sources mode: the dock footer shows "Re-assess with abstract" (clipped) where discover.html has only Accept as seed
  and Skip.
- The shared SessionTranscript shows no message times ("10:31") nor the agent's task row ("Literature search · 3 queries
  1:52") that discover.html and the agent dock mockups draw.

### T17 a session's screen limit counts only the judgments made in that session
- Live (2026-12-09, session s6, screenLimit 9): round 1 judged 6, the refinement run D-0006 skipped 2 works an agent had
  judged in an EARLIER session and judged 1; `discover.session` said 9 of 9 screened. The 2 earlier judgments counted
  against this session's limit, so the round got 1 work instead of 3.
- The limit counts works whose agent judgment was made in this session (record the session on the judgment; judgments
  stored before carry none and count for no session).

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
T6 baseline: harness 595 pass / 0 fail (pdf test files excluded); server discover+citations+ask+contract 59 pass / 0 fail.
T6 RED: harness new discover-session.test.ts (behaviour stubs: constraints kept in memory, version constant, empty status) 2 pass / 6 fail of 8; server (askConstraints stubbed, protocol without include/exclude) 8 pass / 4 fail of 12 (3 new in discover-ask.test.ts + the agent contract test with `include`/`exclude`).
T6 GREEN: harness 603 pass / 0 fail (595 + 8); server 62 pass / 0 fail (59 + 3); workbench-app `tsc --noEmit` clean; biome clean on the changed files.
T6 harness names: `SessionConstraints`, `MAX_CRITERIA` (1000), `writeSessionConstraints`, `readSessionConstraints` (file `.kinquiria/discover/sessions/<sessionId>.json`), `SCREEN_PROMPT_VERSION` (8 hex of sha256 of the screening system prompt), `criteriaText`, `ScreenRequest.sessionId`, `ScreenResult.sessionLimit {screenLimit, alreadyScreened, left}` and `.criteria`, `Judgment.promptVersion?` and `.criteria?` (agent judgments always carry promptVersion), `discoverStatus({workspace, sessionId?})` (runs with `novelty {new, seen, newRelevant}` for runs of a session, `session {screenLimit, screened, left}`), `getDiscover` param `verdict` and works carry `keywords`, `libraryLookup(workspace)`, `InLibrary`, `discoverSummary(work, inLibrary?)` gains `inLibrary {libraryId, sourceId}`; `runDiscover` result gains `constraints {applied, overridden[]}` only when stored constraints changed the call's inputs. Tool schemas: `discover_screen.sessionId`, `discover_get.verdict`, `discover_status.sessionId`.
T6 server protocol (optional): `discover.ask` params `include`, `exclude` (max 1000 chars each, refused above); `askConstraints(params)` (discover-ask.ts) builds what is stored; stored only when something is set (screenLimit 0 stores nothing), written before the agent is prompted. `buildAskPrompt` gains the refinement round and a line about criteria (never their text).
T6 decisions: a stored provider list replaces the query's providers (even a narrower choice is reported as overridden only if it differs as a set); years override only the fields the person set. The screen limit counts works of the session's runs with an agent judgment, over every call and run; works re-judged do not count twice. Criteria in the judge's message sit under "Criteria set by the person (apply them):" before the work; the work's text stays data. S6.4: the tool reads the registry (`KINQUIRIA_LIBRARY_REGISTRY`) path when the session has one, else the libraries of project.yaml; each catalogue is opened once per tool call and only when a work lacks an import record (cost is one catalogue open per library per call, bounded by the project's libraries; no per-work reopen). Library roots outside the project are skipped.
T6 outside-surface findings, not touched: `extensions/discovery.js:43` (committed in T5) has unescaped backticks around `limit` in a template string, a SyntaxError: delegation.test.mjs fails 4 tests because it cannot load that file; extensions/discover.test.mjs fails 3 (two expect no `outcomes` on a repeat import, one expects `limit` above 100 refused): all stale after T2/T5, none caused by T6. tests/ui/src/agent.literature.spec.ts only calls `discover.ask {question}` and records a run with that sessionId: no prompt string depended on.
T6 NOT done: no live agent run (no network/model), so the refinement round is prompt-only and unverified with a real model; `discover_import`/`discover_expand` summaries do not carry inLibrary through a lookup other than discover_run/discover_get (expansion's own summary uses `discoverSummary` without it); criteria are not shown in the UI (renderer untouched); no stop rule by share threshold in code (the agent reports the share, one round only).
T7 baseline: server discover+citations+ask+contract 62 pass / 0 fail.
T7 RED/GREEN: new `buildReassessPrompt` test failed first (one assertion, fixed in the prompt wording); server 63 pass / 0 fail (62 + 1). `tsc --noEmit` workbench-app clean; renderer rebuilt.
T7 Re-assess with abstract (control 2): NEW method `discover.reassess {key, question} -> {sessionId}` (methods.ts, server.ts, `buildReassessPrompt` in discover-ask.ts, entry in contract.test.ts). It starts an agent session like `discover.ask` and the agent reads that one work with `discover_get` and records one proposal with `discover_judge` (packet with_abstract). NOT `discover_screen redo`: screenRun re-judges every agent-judged work of the run, not one. The renderer handle gains `reassess(key)`; the question is the shown run's (or the last agent run's); after the click the Agent dock follows the session, as after "Search with the agent". The mockup has no script behind the button, only its title "Starts an agent task".
T7 Details (control 3): already wired (LibraryShell passes `onOpenDetails`; the "unavailable" in AskMode is only the fallback without it). The mockup's stages list has no place for requested/kept/omitted/total, so nothing added. Journey spec covers it.
T7 Ask the agent to screen (control 1): BLOCKED, left unavailable. `screenRun`/`discover_screen` take a run id only (no expansion id, no keys); packages/harness is out of bounds, and `discover_get`+`discover_judge` would make one reader judge many works, which the Ask prompt forbids. Reason text kept to contain "no server method" for the existing specs. Needs a harness change: `discover_screen` with `expansionId`.
T7 tests: tests/ui/src/discover.screen.spec.ts (4 tests x 2 themes); shots /tmp/claude-shots/t7-{reassess,screen,details}-{app,mockup}-{light,dark}.png.
T7 other: discover.journeys2 J3 fails (expansion yields 1 row, 3 expected: the OpenAlex key gate of T4, not touched by T7); workbench-app unit test "production renderer builds without warnings" fails (703/704, bundler output, not touched).
T8 Ask the agent to screen (T7 control 1) DONE. Harness: `screenRun` and `discover_screen` take exactly one of `runId` / `expansionId` (candidates of `readExpansion`, one blind judge each; limit, redo, session constraints, prompt version unchanged; the result carries `expansionId` instead of `runId`). Neither or both, or an unknown expansion, is an error. Server: NEW `discover.screenExpansion {expansionId, question} -> {sessionId}` (methods.ts, server.ts, `buildScreenExpansionPrompt` in discover-ask.ts: one discover_screen call, never import, never accept, counts as proposals; contract.test.ts). Renderer: the button calls it with the shown expansion and the last agent run's question (else the newest run's); the dock follows the session; with no agent it stays aria-disabled with "Agent unavailable: <reason>" like "Search with the agent".
T8 RED: with the old discover-screen.ts the two new tests fail (`expansionId` unknown to ScreenRequest, tsc; node test: 2 not ok of 12). GREEN: harness dist 605 pass / 0 fail (baseline 603 + 2), extensions 140 pass (139 + 1), server 64 pass (63 + 1), app tsc clean, renderer rebuilt.
T8 specs: discover.screen.spec.ts (journey with scripted agent + no-agent reason test), discover.spec.ts assertion updated; shots /tmp/claude-shots/t8-screen-{app,mockup}-{light,dark}.png. Remaining visible differences (fixture, not T8): project name and notifications badge, the import-report card (mockup shows a finished referencias.bib, app "No file imported yet"), candidate titles/counts (app seed has 9 rows of fixture data), and the Expand button clipped at the right edge of the app's narrower centre column at 1440 px (existing layout, not touched).
- Live pass (2026-12-09, copy of ~/gs-demo, Haiku 5.5): real providers answer; totals, fielded OpenAlex, enforced ask constraints verified. Budget sizing fixed in the ask prompt (55afbce), not re-run live.
- PENDING live: `discover_screen` never answered through the `pi-claude` bridge ("the screening model is not answering", 0 judgments). Suspected cause, not confirmed: a nested model call from inside a running tool hangs that bridge. Needs a model provider with a direct key to verify screening, criteria, prompt version, screen limit and the refinement round.
- Screening through `pi-claude` (2026-12-09): cause confirmed in `@vanillagreen/pi-claude-bridge` 5.0.3 (`streamClaudeAgentSdkInLane`): while a tool runs, a request in the same conversation is refused ("A nested model request cannot run in the same conversation until that tool returns… use … a separate sessionId"). Requests run in lanes by `options.sessionId`; `cacheRetention: "none"` makes the lane one-shot and released. Fix: `nestedCallOptions()` (harness `src/nested-model-call.ts`, exported) gives each nested call `sessionId: kinquiria-nested-<uuid>` and `cacheRetention: "none"`; used by `discover_screen` judges and by `evidence_extract_claims` (same defect class). RED: discover 1 fail, evidence 1 fail; GREEN: extensions 140/0, harness dist 605/0. Not yet re-run live.
- Live re-run through `pi-claude` (Haiku 5.5, copy of ~/gs-demo migrated to ADR-0067, OpenAlex + Crossref, screenLimit 5, include/exclude criteria) found two more causes after the lane fix: (1) the bridge answers with a `thinking` block before the text and the judge rejected any non-text block; (2) the bridge does not forward the caller's system prompt, so the judge answered in prose. Fixes in the same helper: `nestedAnswerText(response)` (thinking ignored; a tool call, no stop or no text is still not an answer) and `nestedRequest(system, user)` (the instruction is the system prompt and also opens the user message), used by `discover_screen` and `evidence_extract_claims`. RED seen for each; GREEN extensions 143/0, harness dist 608/0.
- Live result (run D-0009, session s15): 5 judged, 0 failed (2 with abstract, 3 titles only), every judgment carries model claude-haiku-5-5, promptVersion f723b3ff and the criteria; the session's constraints were applied (providers) and the limit stopped at 5. The refinement round was not exercised (skipped: screen limit used up); needs a live run with a larger limit.
- Seen in passing, not fixed: `http-entry.js` on an old-layout project creates `.kinquiria/project.yaml` without migrating, so the project then reads as new-layout and its `.workbench/settings.json` routing is ignored ("Choose a conversation model in Settings").
- Server on an old-layout project: `createWorkbenchServer` refuses it with the app's "needs to be migrated" text and writes nothing (it used to write `.kinquiria/project.yaml`, hiding the migration and the settings). RED/GREEN 1 new test; server 899/0. Commit c9bf1c9.
- With a screen limit the refinement round could never run: the first `discover_screen` took the whole limit, then `session.left` was 0. `buildAskPrompt` now gives the first screening the limit less a third (rounded down) and says the rest is kept for the round; a limit under 3 is not shared. RED 1 / GREEN discover-ask 7/0; discover+contract+citations 64/0.
- Live refinement round (Haiku 5.5 via pi-claude, screenLimit 9, session s7): run D-0005 (5 queries, 135 unique), first screening 6 judged (5 relevant, 1 unclear, 0 failed); discover_status, discover_get of the relevant works, refinement run D-0006 with 3 new AND queries (124 unique, 112 new), second screening 3 judged (limit reached, 9/9), stop; the summary reports the new-relevant share (0%). Finding, not fixed: the second screening judges the first unassessed works of the new run, including works already in round 1's pool (the one relevant there was not new), so S6.3 "only new works screened" does not hold; needs `discover_screen` to skip works seen in earlier runs of the session.
- T9 (worker, parent-verified): `screenRun` on a run of a session skips works an earlier run of the session found (`ScreenResult.seenEarlier`), they cost none of the screen limit; `keysFoundEarlier(runs, runId, sessionId)` (discover-tools.ts) is shared with `discoverStatus` novelty. RED as a compile error (no `seenEarlier`); GREEN harness dist 610/0 (+2), extensions 143/0 with nested-model-call, server discover+contract 54/0. Not re-run live.
- T12 (worker, parent-verified): `importDiscover` returns `works` summaries with `inLibrary`, `discover_expand` summaries use `libraryLookup` (one catalogue open per library per call); `FieldConflict.said?: {provider, value}[]`, `mergeFieldsWithConflicts(a, b, sources?)`, `saveWork` names the earlier work's providers joined with `+` (a merged earlier value does not say which of those providers gave it). RED 4, GREEN harness 611/0, extensions 143/0. `inLibrary` needs the library listed in the project (project.yaml or registry).
- T10 J3: passes unchanged (the spec already stores the OpenAlex key); the earlier failure was most likely a stale build. vite-build warning: the renderer reaches the `@kinquiria/core` index (node:fs/node:path since ADR-0067 L1/L2) through `@kinquiria/library/annotations`; fix in progress (browser-safe core subpath).
- T10 vite-build (worker, parent-verified): new browser-safe subpath `@kinquiria/core/notes` (src/notes.ts re-exports reference.ts only); `library/src/annotations.ts` imports from it; vite-build test 1/1 with empty stderr; library 669/0 before and after.
- T11 (worker, parent-verified): `discover.saved.run` takes `searchId` (progress, cancel and duplicate refusal through the same `search` path); `MAX_CONCURRENT_DISCOVERY` = 4 (discover-state.ts), one more is refused `busy` with the count, slots released on success, error and cancel. Server 901/0, app tsc clean. Findings: a keyless expansion is refused by the key gate before it takes a slot (fine); possible cancel hang in packages/discovery `discover.ts` (no abort re-check between `spaceRequest` and `get`), unconfirmed.
- Cancel during host spacing (from T11 finding): `spaceRequest` re-checks the signal after its wait, so a request cancelled while waiting is not sent and does not spend the host turn. RED 1 / GREEN new host-limit.test.ts; discovery 202/0 (the T1 log said 203 before its commit; no discovery source changed since 012b7b0).
- T13 mockup (worker, parent-reviewed in light and dark): discover.html/css gain the progress strip `#prog` (.srun: per-provider rows, Cancel, saved-search and expansion variants, cancelled `#prog-cancelled`, busy `#prog-busy`), the session criteria `details.rd#run-criteria` in the Agent dock, and in `#run-details` stage 2 the `.prov-table` (requested/returned/kept/omitted/total) with the DOI checks line. States: hashes #progress, #progress-saved, #progress-expand, #cancelled, #cancelled-expand, #busy, #criteria, #details.
- T14 (worker, parent-reviewed screenshots): progress strip (Progress.tsx, useOperation.ts) for search, saved run and expansion with Cancel, cancelled and busy notes; session criteria panel (new read `discover.session {sessionId}`); `.prov-table` and DOI checks in Details; `RunRecord.doiChecks` (harness) written by both the agent's and the person's search; a cancelled expansion now ends `cancelled` and its partial record is removed. Harness 613/0, server 905/0, discover.progress.spec 12/12 both themes. Parity: plain discover passes; the 8 new states fail on drift that predates T14 (T15), the T14 elements themselves show no difference.
- T15 (worker, parent-reviewed screenshots): parity discover 18/18 (9 states x 2 themes). Mockup: PubMed and IEEE Xplore in the builder, catalogue provider order, the destination menu, the dock region "Agent conversation" as agent-dock-grounded.html, Include/Exclude in Ask Options (also in the app, sent as `discover.ask` include/exclude). App: dock default 380 px, "Choose from library…" a button (Unavailable in the browser). Driver fixture matches the mockup sample. Discover specs 140 pass. Remaining, not fixed: the shared SessionTranscript has no timestamps nor the subagent trace row the mockup draws; in Sources mode the dock footer shows "Re-assess with abstract" (clipped) where the mockup has only Accept as seed and Skip; the activity bar has one icon less than the mockup (app-wide).
- Live (parent, 2026-12-09, Haiku via pi-claude, copy of the owner project): T9 holds (refinement run D-0006: seenEarlier 29 = the keys also in D-0005, 1 new work judged). Expansion with the stored OpenAlex key ran (references, depth 1, budget 15 used, 45 seeds, doiChecks 200 checked / 458 skipped by the DOI budget). Finding: T17.
- T17 (worker): `Judgment.sessionId?` (agent judgments written by `discover_screen` with a `sessionId` carry it); new `screenedInSession(workspace, sessionId, runs?, judgments?)` in discover-store.ts is the one reader used by the screen limit (`alreadyScreened`/`left`), `discoverStatus` session figures and the server's `discover.session`. Judgments without a sessionId count for no session; a `redo` in this session overwrites the judgment with this session's id, so it counts once. Baseline harness 662/0 -> GREEN 663/0 (+1 test "T17 ..." in discover-session.test.ts); extensions + nested-model-call 143/0; server discover*+contract 60/0; workbench-app tsc clean. Two existing tests (discover-session S6.3 status, server discover.session) now give their agent judgments a sessionId. RED NOT recorded: the code was written before the test; the new test was not run against the old code. Biome NOT run (config lookup failed in a temp dir); imports ordered by hand.
- T17 (worker, parent-verified): `Judgment.sessionId` written by discover_screen with a sessionId; `screenedInSession` counts only this session's judgments for the limit, discoverStatus and discover.session; old judgments count for no session. RED confirmed by the parent (new test against the old code: compile errors, 1 fail); GREEN harness 663/0, extensions 143/0, server discover+contract 60/0; biome clean after format.
- T16 (worker): Sources dock footer no longer shows "Re-assess with abstract" (kept for search results). Server: optional `ts` (ISO, when an item began, kept through updates) on every `agentItem`, optional `durationMs` on `work` set when it ends (agent.ts `put`, subagent_end); older stored items have neither and draw "–" (Unavailable). Transcript (Conversation.tsx, the one shared component): local hh:mm beside You/Agent; task row finished = label + "m:ss" (`durationMs`), running = "label · background · m:ss" + state (the only place the mockups draw "background"); no "· background" when finished. Not drawn: "· 3 queries" (the work item has no count; the subagent tool input carries none). Tests: server agent.test.ts RED 8 pass/3 fail (types stubbed out), GREEN; server suite 915 pass / 1 fail: keyword-variants.test.ts:62 deepEquals a user_text item without `ts` (file outside the allowed surfaces: needs `ts` in its expected item or a match on the fields it cares about). agent.spec aria snapshots (4): they passed before the T16 renderer change (stash run, 4 passed) and failed after it by design (structure now has times and the task duration); committed yml updated by hand (diff: "You –" -> "You" + `time: 10:00`, "Agent –" likewise, "Literature search · background Done" -> "Literature search 0:00"), spec uses timezoneId UTC so the time is fixed. Parity 198/198 (one dark inserted-figure timeout under load, passed on rerun), discover+agent specs 216 pass.
