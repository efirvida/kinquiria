# Lazily exposed tools under the Claude bridge (issue #242)

Measured 2026-10-28 with a real agent (`pi-claude`, `claude-haiku-5-5`), the test library (40 sources) and Pi 1.4.0.

## Limits

- One model, one library, 5 questions x 3 repetitions per condition (15 turns). A difference of one or two turns is noise. Nothing here says how another model, bridge version or Pi version behaves.
- "Correct tool call" means the turn called the lazy capability's own tool (directly or through `capability_call`) and the call did not error. Q1 and Q2 are also answerable, correctly, from `library_sources` (always active), so the model often never looks for the lazy tool; those turns are counted as "no correct call" although the answer is right. The answer check is a regex on the gold fact (author, counts, ids, the note's sentence), not a judge.
- The tool-activation timing was verified for a direct read-only tool (`library_list_libraries`) in 2 two-turn runs. The source reading below explains why it holds for any tool; it was not run for each.
- Write tools are **not** made reachable in the same turn by this work, on purpose. Under this bridge they appear from the person's next message. That limit stays.
- `capability_call` needs Pi's `ctx.executeTool` (Pi 1.4). On a host without it the tool fails with a clear message and the model falls back to `capability_describe`.
- Three read-only lazy tools cannot be reached through `capability_call` yet, because their files were outside the surfaces of this task: `project_describe` (`extensions/project.js`), `proposal_list` (`extensions/proposals.js`), `library_equivalence_queue` (`extensions/curation.js`). Each needs `exposure: "deferred"` next to its `defaultActive: false`; the conformance test lists the reachable set and will take them when added.
- The agent does not always look for a lazy capability (Q4: 2 of 3 turns it gave up after `library_sources` and `memory_search`). That is a discovery problem, not an exposure one, and is not addressed here.

## 1. When does the bridge fix the tool list?

Source (`@vanillagreen/pi-claude-bridge` 5.0.3, `src/index.ts`):

- `streamClaudeAgentSdk` is called by Pi for each prompt and each tool result. If a query is already running (`ctx().activeQuery`), it only delivers tool results to the waiting MCP handlers ("Tool result delivery"); the child process and its MCP server stay as they were.
- Only a **fresh** query (a new user prompt) runs `resolveMcpTools` (`getCurrentTools(context.messages)`: the tools Pi has active) and `buildMcpServers(mcpTools, ...)`. Those become the Claude Code child's custom-tools MCP server for the whole query.

So the list is fixed **per query: once per user prompt**, not per session and not per model step. A tool activated with `setActiveTools` during turn N (inside the running query) does not reach the model in turn N; it reaches it in turn N+1, because the next prompt starts a fresh query that reads the active set again.

Empirical check (`node tests/live/lazy-tools-eval.mjs --probe --reps 2`, traces `/tmp/gs-lazy-traces/before-probe-r*.json`, code before the change):

| Run | Turn 1 ("enable `lit.list_libraries`, do not call it") | Turn 2 ("now use that tool") |
|---|---|---|
| 1 | `capability_describe` | `library_list_libraries` called, no error |
| 2 | `capability_describe` | `library_list_libraries` called, no error |

Same turn (the 15 cold turns of the "before" run): the agent described the capability in 7 turns (Q3 x2, Q4 x2, Q5 x3) and then never called the tool. Asked why, it said so: "`lit.authors` (`library_author_proposals`) exists, but it isn't callable in this session, even after describing it."

## 2. Inventory

Size = characters of the declared description plus the JSON of the parameter schema: what the tool costs per turn when it is in the list. Measured by loading every extension of `packages/harness/package.json` with a recording host.

| | Tools | Chars |
|---|---:|---:|
| All tools active | 79 | 70,521 |
| Active at the start (now, with `capability_call`) | 19 | 16,846 |
| Active at the start before this change | 18 | 16,279 |
| Lazy, read-only (reachable or not by `capability_call`) | 25 | 19,307 |
| Lazy, not read-only | 35 | 34,368 |
| Registered `deferred` (reachable through `capability_call`) | 22 | 17,781 |
| `capability_call` itself | 1 | 491 |
| Workspace pair `workspace_search` + `workspace_read` | 2 | 2,297 |

Making every read-only lazy tool active would take the always-on payload from 16.3k to 35.6k characters (2.2x), every turn, for tools most turns never use.

| Tool | Capability | readOnlyHint | Exposure | Active at start | Chars |
|---|---|---|---|---|---:|
| `capability_call` |  | no | direct | yes | 491 |
| `capability_describe` |  | no | direct | yes | 537 |
| `capability_search` |  | no | direct | yes | 488 |
| `code_delegate` |  | no | direct | yes | 785 |
| `compute_execute` | compute.execute | no | direct | no | 1148 |
| `delegate` |  | no | direct | yes | 635 |
| `delegate_reply` |  | no | direct | yes | 359 |
| `delegate_wait` |  | no | direct | yes | 227 |
| `discover_expand` | lit.discover_expand | no | direct | no | 865 |
| `discover_get` | lit.discover_get | true | direct | yes | 850 |
| `discover_import` | lit.discover_import | no | direct | no | 900 |
| `discover_judge` | lit.discover_judge | no | direct | yes | 948 |
| `discover_run` | lit.discover_run | no | direct | yes | 1803 |
| `discover_screen` | lit.discover_screen | no | direct | yes | 1269 |
| `discover_status` | lit.discover_status | true | direct | yes | 493 |
| `discovery_acquire_fulltext` | doc.fetch | no | direct | no | 1451 |
| `discovery_credentials` | lit.credentials | no | direct | no | 560 |
| `discovery_search` | lit.search | no | direct | no | 1375 |
| `evidence_extract_claims` | evidence.extract_claims | no | direct | no | 1446 |
| `evidence_verify_locator` | evidence.verify_locator | no | direct | no | 1522 |
| `keywords_propose` | lit.project_keywords | no | direct | no | 733 |
| `ledger_drift` | prov.drift | true | deferred | no | 462 |
| `ledger_findings` | prov.findings | true | deferred | no | 824 |
| `ledger_handoff` | prov.query | no | direct | no | 872 |
| `ledger_impact` | evidence.impact | true | deferred | no | 531 |
| `ledger_lineage` | evidence.lineage | true | deferred | no | 538 |
| `ledger_promote_draft` | evidence.link | no | direct | no | 758 |
| `ledger_record_checks` |  | no | direct | yes | 408 |
| `ledger_retract_source` | prov.retract | no | direct | no | 759 |
| `ledger_stale` | prov.staleness | true | deferred | no | 435 |
| `library_accept_candidate` | lit.accept | no | direct | no | 1093 |
| `library_add_orcid_aliases` | lit.orcid_aliases | no | direct | no | 730 |
| `library_approve_taxonomy` | lit.approve_taxonomy | no | direct | no | 534 |
| `library_author_proposals` | lit.authors | true | deferred | no | 470 |
| `library_bibliometrics` | lit.bibliometrics | true | deferred | no | 553 |
| `library_bind_concept` | lit.concepts | no | direct | no | 958 |
| `library_candidates` | lit.candidates | true | deferred | no | 1085 |
| `library_create` | lit.create | no | direct | no | 779 |
| `library_decide_affiliation` | lit.decide_affiliation | no | direct | no | 649 |
| `library_decide_authors` | lit.decide_authors | no | direct | no | 861 |
| `library_decide_equivalence` | lit.decide_equivalence | no | direct | no | 618 |
| `library_enrich_references` | doc.references_extract | no | direct | no | 1095 |
| `library_equivalence_queue` | lit.equivalence_queue | true | direct | no | 473 |
| `library_extract_pdf_references` | doc.references_extract_pdf | no | direct | no | 989 |
| `library_extract_structure` | doc.structure_extract_pdf | no | direct | no | 1220 |
| `library_import_folder` | lit.import_folder | no | direct | no | 1221 |
| `library_import_run` | lit.resolve | no | direct | no | 847 |
| `library_keyword_candidates` | lit.keyword_candidates | true | deferred | no | 609 |
| `library_keyword_groups` | lit.keywords | true | deferred | no | 460 |
| `library_list_libraries` | lit.list_libraries | true | deferred | no | 547 |
| `library_network` | lit.network | true | deferred | no | 1605 |
| `library_network_export` | lit.network_export | true | deferred | no | 1778 |
| `library_plan_acquisition` | doc.fetch_plan | true | deferred | no | 946 |
| `library_propose_equivalence` | lit.propose_equivalence | no | direct | no | 1022 |
| `library_propose_taxonomy` | lit.propose_taxonomy | no | direct | no | 1497 |
| `library_reference_tree` | lit.expand | true | deferred | no | 634 |
| `library_register` | lit.register | no | direct | no | 790 |
| `library_rename` | lit.rename | no | direct | no | 656 |
| `library_resolve_affiliation` | lit.resolve_affiliation | no | direct | no | 655 |
| `library_retrieve` | lit.corpus_search | true | direct | yes | 2678 |
| `library_run_acquisition` | doc.fetch_batch | no | direct | no | 1542 |
| `library_search_across` | lit.search_across | true | deferred | no | 1557 |
| `library_sources` | lit.sources | true | direct | yes | 2584 |
| `library_taxonomy` | lit.taxonomy | true | deferred | no | 511 |
| `library_unbind_concept` | lit.unbind_concept | no | direct | no | 692 |
| `memory_get` |  | true | direct | yes | 155 |
| `memory_save` |  | no | direct | yes | 671 |
| `memory_search` |  | true | direct | yes | 360 |
| `orcid_lookup` | doc.orcid_record | true | deferred | no | 431 |
| `project_describe` | doc.project_describe | true | direct | no | 478 |
| `proposal_decide` | manuscript.decide_proposal | no | direct | no | 769 |
| `proposal_list` | manuscript.proposals | true | direct | no | 575 |
| `propose_change` | manuscript.propose_change | no | direct | no | 1540 |
| `review_panel` |  | no | direct | yes | 1105 |
| `scout_check_refs` | doc.check_refs | true | deferred | no | 608 |
| `workspace_neighbors` | doc.workspace_neighbors | true | deferred | no | 900 |
| `workspace_read` | doc.workspace_read | true | deferred | no | 1043 |
| `workspace_search` | doc.workspace_search | true | deferred | no | 1254 |
| `writing_build` | manuscript.check | no | direct | no | 1222 |

(`readOnlyHint` "no" means not declared true: either false or absent. The meta tools `capability_*` and the delegation tools are in the list too.)

## 3. Options and choice

- **A. Make a first tier of read-only tools active from the start.** Costs their size every turn: the workspace pair is +2.3k characters (+14%), `library_search_across` +1.6k. Needs no new mechanism, and saves the `capability_search` -> `capability_describe` round trips.
- **B. `capability_call`**, one always-active proxy for the read-only lazy tools: +491 characters, covers all 22 registered tools, any provider.

Chosen: **B only**, A not applied. Data: with B the workspace question (Q5, which needs `workspace_search` + `workspace_read`) got a correct call in 3 of 3 turns, and every other lazy tool is covered by the same 491 characters; A would add 2.3k characters per turn for a gain that was not measured and, on this evidence, not needed for correctness (it would save two to four model steps per workspace question). `library_retrieve` and `library_sources` stay active from the start (ADR-0026, ADR-0027). If the owner wants fewer steps for workspace questions, `defaultActive: true` on the pair is a one-line change per tool.

How `capability_call` works (`packages/harness/src/exposure.ts`):

1. Takes `tool` (or `capability`, an id such as `lit.authors`) and `arguments`.
2. Refuses a name that is not a capability tool of this extension, and a tool Pi does not report as registered.
3. Refuses a tool whose `annotations.readOnlyHint` is not `true`.
4. Runs it with Pi's `ctx.executeTool(name, arguments)`: the nested call goes through the same schema validation, `tool_call`/`tool_result` hooks and permission checks as a model-issued call, with the session's context (so `withSession` fills `workspace`, `registry`, `libraryRoot` from the session's cwd as for a direct call). It does not appear in the transcript as its own call; Pi keeps it as `nestedCalls` on the `capability_call` result.
5. Returns the tool's result object unchanged; a failed nested call (unknown, invalid arguments, blocked, thrown) is rethrown as an error carrying the tool's text.

The read-only lazy tools are registered with `exposure: "deferred"` (Pi: callable through `ctx.executeTool` whenever registered, not declared unless activated; `capability_describe` can still activate them). Pi's own rule is the second barrier: a tool that is `direct` and inactive is not callable through `executeTool` at all.

### Why a write cannot be reached

Three independent barriers: (1) the model can only name tools of the capability entries, and `capability_call` refuses any tool whose `readOnlyHint` is not true, active or not; (2) only tools with `exposure: "deferred"` are callable in Pi while inactive, and the conformance test requires every deferred tool to be read-only and pins the exact list (22); (3) a write keeps its own gates (a person's confirmation, attribution to `agent:harness`), which run in its own `execute` and are not reachable except by calling the tool itself.

How it was checked: `extensions/conformance.test.mjs` loads all 17 extensions with a recording host and runs `capability_call` for **every** capability tool, by tool name and by capability id, against a fake `executeTool` that follows Pi's callable rule. Every tool that is not read-only is refused with "not read-only", also after `capability_describe` has activated it, and no tool's own `execute` ever runs through the proxy. `readOnlyHint` is a declaration, not a proof, and Pi says as much. Checked by hand: the descriptions of the 22 reachable tools say read-only, and a grep of the network, bibliometrics, acquisition-plan, query and candidate sources found no file write. The conformance test pins the list, so a new deferred tool is a conscious change; the code of each of the 22 was not audited line by line.

Schema validation is Pi's, not ours: a script that runs a real tool through `@earendil-works/pi-agent-core` `runToolCall` with `{"top": "many", "bogus": 1}` against `library_bibliometrics` returned `isError: true` ("top: must be integer", "bogus: schema is false") and the tool did not run.

## 4. Live result, same five questions, cold, 3 repetitions each

`node tests/live/lazy-tools-eval.mjs --reps 3 --label <name>`; traces in `/tmp/gs-lazy-traces/<name>-Q<n>-r<k>.json`.

| | Before (current code) | After (`capability_call`) |
|---|---:|---:|
| Turns with a correct call to the lazy tool | 0 / 15 | 7 / 15 |
| ...of which through `capability_call` | - | 7 / 7 |
| Turns with the gold fact in the answer | 7 / 15 | 13 / 15 |

Per question (call / answer): Q1 `lit.bibliometrics` 0/3, 3/3 -> 0/3, 3/3; Q2 `lit.list_libraries` 0/3, 3/3 -> 0/3, 3/3; Q3 `lit.authors` 0/3, 0/3 -> 3/3, 3/3; Q4 `lit.keywords` 0/3, 1/3 -> 1/3, 1/3; Q5 `doc.workspace_search` 0/3, 0/3 -> 3/3, 3/3.

Reading: every turn in which the agent went looking for a lazy capability and described it now ends in a correct call (7 of 7; before, 0 of 7 describing turns). Where the answer is already in an always-active tool (Q1, Q2) the agent never looks, and the answer is right either way. Q4 shows the remaining limit: the agent gave up in 2 of 3 turns without searching capabilities.

## 5. Without the Claude bridge: glm5.3-flash

The owner asked whether the app needs `capability_call` when the model is not behind the Claude bridge. Measured 2026-10-28 on the current code (dist built after `exposure.ts`; `capability_call` present), same library, same five questions, 3 repetitions: `node tests/live/lazy-tools-eval.mjs --model nan/glm5.3-flash --label glm`; traces `/tmp/gs-lazy-traces/glm-Q<n>-r<k>.json`.

### Limits

- One model (`glm5.3-flash`, provider `nan`, API key), 15 turns, one run. The owner wrote "glm 3 flash"; `glm5.3-flash` ("GLM-5.3-Flash") is the only GLM flash model the demo's `nan` provider lists, so that is the one used. Differences of one or two turns are noise.
- The same agent wrote the questions and the gold regexes, and is the one reading the traces.
- What the run shows is what the model does when `capability_call` is **present**. It does not show what it would do without it: no run without `capability_call` was made, so "direct calls would have worked in the other 3 describing turns" is an inference, not a measurement.
- Whether `nan` goes through the Claude bridge was not inspected in code; the evidence below (a lazily activated tool called and answered in the same answer) is what says it does not share the bridge's per-prompt tool list.
- Q4's gold (`148` keyword groups) did not match: in all 3 turns the model called `library_keyword_groups`, got the result and answered **149**. Which number is right was not checked here, so the gold fact count for Q4 is not a statement about the model.

### Result

| | claude-haiku-5-5 behind the bridge (after) | glm5.3-flash (`nan`) |
|---|---:|---:|
| Turns with a correct call to the lazy tool | 7 / 15 | 9 / 15 |
| ...through `capability_call` | 7 / 7 | 7 / 9 |
| ...called directly | 0 | 2 / 9 |
| Turns with the gold fact in the answer | 13 / 15 | 12 / 15 |

Per question (call / answer): Q1 0/3, 3/3; Q2 0/3, 3/3 (answered from `library_sources`, as with Claude); Q3 3/3, 3/3; Q4 3/3, 0/3 (see limits: 149 vs 148); Q5 3/3, 3/3.

### What it did after `capability_describe`

Five turns described a lazily exposed capability (Q3 x3, Q4 x1, Q5 x1):

| Outcome | Turns |
|---|---:|
| (a) called the activated tool **directly** in the same answer, got a result | 2 (Q3 r1: `library_author_proposals`; Q4 r1: `library_keyword_groups`) |
| (b) called it through `capability_call` | 3 (Q3 r2, r3; Q5 r1) |
| (c) did not call it | 0 |
| (d) tried and was told it does not exist / is not available | 0 |

Four more turns (Q4 r2, r3; Q5 r2, r3) never described: after `capability_search` they went straight to `capability_call`, which worked (Q5: first call without `workspace` failed schema validation, the retry passed).

### Reading

- Without the bridge, a tool activated by `capability_describe` **does** reach the model in the same answer: (a) happened twice, with a result, and (d) never. With Claude behind the bridge it was 0 of 7 before `capability_call`. So for this model `capability_call` is not required for correctness.
- It is still what the model prefers when offered: 7 of 9 correct calls used it, including 3 of the 5 turns where a direct call would have worked. Nothing here says it hurts; it adds a hop inside one tool call, not a model step.

### Proposal (not implemented)

Expose `capability_call` only when the provider is `pi-claude`; for the others describe-then-call-directly is enough.

- Needs: a provider flag (for example `toolListFixedPerPrompt`) known where the harness registers `capability_call`, and the set of active tools to follow the session's model, which can change mid-session.
- Saves: one always-on tool of 491 characters (about 3% of the 16.8k starting payload) for non-bridge providers.
- Costs: two code paths and two test matrices; a model behind another proxy with the same per-prompt freeze would silently lose the same-turn call, and the failure is quiet (the agent says the tool "isn't callable"); the 491 characters buy that uniformity. Evidence for the flag is one model on one provider.
- Recommendation: do not split on this evidence. 491 characters per turn is small against the risk of a second path; revisit if a payload budget makes it matter, and then with more than one non-bridge model.
