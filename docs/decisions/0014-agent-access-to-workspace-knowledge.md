# ADR-0014 — The agent pulls workspace knowledge on demand: a context card, explicit mentions, bounded search and read, delegated sweeps

**Date:** 2026-10-25
**Status:** Accepted, partly implemented (2026-12-10, acceptance review; the six acceptance checks are not run). History: Proposed (architecture only; no spike run)
**Implementation (2026-10-25):** Decisions 1, 3, 5 and 6 are built in `packages/harness` (#183, #184): `workspace_search`, `workspace_read` and `workspace_neighbors` over an index rebuilt from the files; the context card (ids and counts, about 300 tokens) added when the workbench writes `GS_UI_STATE`; proposals bound to the revisions read, stale when they change; read results carrying `{id, revision}` for the trace. Decision 2 (explicit mentions) needs the UI; decision 4 (delegated sweeps) uses the existing postures. The index covers notes, proposals, claims and references; the ADR-0013 notes system joins it when it exists.
**Implementation (2026-12-10):** decision 2 is not built at any level: there is no mention resolver, and the composer's hint is text only. Decision 1's limit of about 300 tokens has no test. `packages/harness/extensions/workspace.js` rebuilds the index on every turn.
**Implementation (2026-12-24):** decision 5 reaches the person in the conversation: the agent offers a file, a note, a change or a card for a map, and each waits as a card with Accept and Reject; a rejected one is kept (`packages/harness/src/suggestion-tools.ts`, `packages/workbench-server/src/suggestions.ts`). The trace tells what was read from what the answer cites, in "About this session" (`packages/workbench-server/src/origins.ts`). Files that go with a message are read once, by the person's choice, and are given to the agent as data (`attachments.ts`). Not built: decision 2 (mentions resolved on the server), and the mark on an answer that names an item it never read.
**Implementation (2026-12-26):** decision 2 is built. "@" in the composer lists references, notes, claims and files (`useMentions.ts`), and what is chosen is read by the server when the message is sent: the agent gets its text as data with the revision that was read, 8,000 characters for each item and 32,000 for the message, and is told what was cut (`packages/workbench-server/src/mentions.ts`). An item that cannot be read is named all the same, and the message is sent. Built later: the mark on an answer that names an item it never read.
**Implementation (2026-12-30):** the mark is built for the sources of the project's libraries. When a turn ends, the application looks for their names in the answer ("Okonkwo et al. 2019", or the id), and says *The agent did not read* under it, with a link to each, for those that nobody gave the agent: not read by a tool, not in a passage the person gave (their asking for it by its name is not one), and not in what a tool returned, lists of titles apart (`namedUnread` in `packages/workbench-server/src/origins.ts`). It is decided at the end, so a work that is named first and read after has no mark. A session that is tied to chosen sources needs none: there each statement cites its passage.
**Implementation (2026-12-26):** what a person names with "@" counts as read in *About this session*, as what the agent looks up does (`readByMention` in `packages/workbench-server/src/mentions.ts`).
**Supersedes:** —
**Related:** [ADR-0013](0013-desktop-workbench.md) decisions 3, 4, 7, 8 and 14; [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0007](0007-grounded-retrieval.md); [ADR-0001](0001-scoped-versioned-checks.md); [ARCHITECTURE.md, the agent](../../ARCHITECTURE.md#the-agent)

## Context

The workbench (ADR-0013) gives the agent access to notes, review comments and tracked changes, claims, evidence links, check results, findings, references, maps and notebook runs. A real project holds thousands of these, and most of them are irrelevant to any one request.

The forces:

- **Context is a budget.** Every token of workspace state sent to the model costs money and latency, and it crowds out the reasoning the turn is for. A long context also makes the model worse at finding the item that matters. Pushing the whole workspace, or even every item "near" the open view, does not scale past a small project.
- **The agent still has to know where it is.** "Shorten this paragraph", "answer Priya's comment" or "is C-004 supported?" refer to what the person is looking at. Without some state, every turn starts with discovery calls.
- **What the agent reads can change under it.** A person may edit a note or resolve a comment between the agent reading it and proposing something.
- **The pieces already exist.**
  - Pi's `before_agent_start` hook can add a message or prompt section before a run (Pi `docs/extensions.md:152`).
  - The harness already exposes tools lazily (`capability_search`/`capability_describe`), and its ledger queries are capped.
  - ADR-0012 already returns subagent results as a bounded file handoff.

## Decision

The agent **pulls** what it needs. Nothing pushes workspace content to it except what a person explicitly hands it.

1. **A context card on every turn, with identifiers and counts only.**
   - **What it carries:** the server builds the card from UI state and adds it through `before_agent_start`:
     - the active view;
     - the open file with its revision and the selection's locator;
     - the ids of the selected entities (`C-004`, `ref:okonkwo2019`, `note:spectrum-loading-hypotheses`);
     - counts of what is pending around them ("3 open findings on C-004", "2 unresolved comments in `sections/results.tex`", "1 proposal awaiting a decision").
   - **What it does not carry:** content. It never includes the text of a note, comment or claim.
   - **Size:** it has a hard cap, about 300 tokens. Above the cap it keeps the active item and drops the rest by distance from the selection, saying how many it dropped.
2. **Explicit mentions are the only push.** An item a person attaches, drags into the composer or `@`-mentions is resolved and included, with a cap per item and per message. Above the cap, the agent receives the item's head plus a pointer to read the rest. A mention the person did not make is never added.
3. **Bounded search and read over the workspace index.** The derived index of ADR-0013 decision 8 already holds notes, comments, tracked changes, proposals, claims, findings and references. Three read-only tools sit on it:
   - **`workspace_search(query, kinds?, scope?, limit?)`** returns one line per hit: id, kind, title or first line, locator and revision. Results are paginated with a cursor, and the default limit is small (10). `scope` narrows the search to the open file, a reference, a claim, a map or the project.
   - **`workspace_read(id, part?)`** returns one item with a token cap. A larger item comes back truncated with a pointer to the next part. `part` selects, for example, a note's body, a comment thread or a claim's checks.
   - **`workspace_neighbors(id, kinds?)`** walks one step of links and backlinks, returning lines like `workspace_search`.

   The existing ledger tools stay as they are for graph-specific questions, for example `ledger_lineage` and `ledger_findings`, and `library_retrieve` stays for evidence retrieval (ADR-0007). The workspace tools do not duplicate them. A hit on a claim points to them. All of these are exposed lazily like the rest of the harness tools.
4. **Sweeps are delegated.** A request that needs many items, such as "go through every open comment", "summarise my notes on load ratio" or "which claims lost support after the retraction", is a posture task (ADR-0012):
   - a `scout` or `worker` runs it with its own context and returns a bounded report as a file handoff;
   - the orchestrator reads the report, not the items.

   This keeps the orchestrator's context about the conversation.
5. **Every write is a proposal bound to a revision.**
   - A proposal records the revision of each item it read or changes (ADR-0013 decision 4).
   - If any of those revisions changed before a person decides, the proposal is marked stale and shown with what changed, never applied to different content.
   - The agent can be asked to redo it against the new revision.
6. **What the agent read is recorded.** Each turn's trace lists the ids and revisions the agent read or was handed, so a person can see what an answer was based on, and the stale check of decision 5 has its inputs. The trace records ids, not content.

## Options considered

### Push the workspace into the prompt (everything, or everything near the open view)

- **Pros:** no discovery calls, and the model "sees" everything.
- **Cons:** cost and latency grow with the project, relevant items are buried, and "near" is a guess that is wrong exactly when the request is about something elsewhere. Compaction would then summarise workspace content the agent did not ask for.
- **Rejected because:** it burns the context budget, the force this record exists for.

### Embedding retrieval that injects the top-k items each turn

- **Pros:** automatic relevance.
- **Cons:** it is still a push, and the agent cannot tell what it was not shown. ADR-0007 starts lexical and adds embeddings only on a recorded failure. Injected items also bypass the explicit read trace.
- **Rejected because:** it hides the selection from both the agent and the person. Retrieval stays a tool the agent calls, with visible results.

### No context card; tools only

- **Pros:** zero standing cost.
- **Cons:** every deictic request ("this paragraph", "her comment") costs one or two discovery calls, and the agent can be wrong about what "this" is.
- **Rejected because:** the card is small and removes the most common ambiguity.

### An MCP server for the workspace

- **Rejected because** the workspace tools are our own and must apply our grants and record reads. MCP is a boundary for third-party tools, not an internal interface.

## Consequences

### Positive

- The standing cost per turn is bounded and does not grow with the project.
- Deictic requests work without discovery calls.
- Everything the agent knows about the workspace is either on the card, explicitly handed to it, or something it asked for and that the trace shows.
- Large reviews do not fill the orchestrator's context.
- Stale proposals cannot silently overwrite a person's newer edit.

### Negative

- Questions about anything not on the card cost one or more tool calls before an answer, which adds latency and some tokens.
- The agent can fail to look. Search with a small default limit can miss the relevant item, and the agent may answer from what it found. The trace makes this visible, but does not prevent it.
- The card's ranking (what to drop above the cap) is a heuristic that can be wrong.
- Delegated sweeps pay a subagent start and a brief each time (ADR-0012 measured about 6.6× tokens for a small task delegated, from one sample).
- The workspace index must stay current with edits from people, the agent and outside editors. A stale index returns stale hits, and its revision checks are what catch that.

### Neutral

- Embedding-based search can be added inside `workspace_search` later without changing this contract, under ADR-0007's trigger.

## Acceptance spike (to run before this becomes Accepted)

1. With the manuscript open and a sentence selected, "shorten this" produces a proposal on that sentence with no search call, from the card alone.
2. "Answer Priya's comment on line 15" finds the thread with one `workspace_search` scoped to the file, and the proposal cites the thread's revision.
3. On a project seeded with at least 2,000 notes and comments, the card stays under its cap, and per-turn input tokens do not grow with the number of items.
4. "Go through all open comments in results.tex" runs as a delegated sweep, and the orchestrator's context grows only by the handoff report.
5. A person edits a note after the agent read it and before accepting the agent's proposal. The proposal is shown as stale with the change, not applied.
6. The trace of each turn lists the ids and revisions read, and contains no item content.

## Compliance

- Complies with ADR-0012: delegation by kind, bounded handoffs.
- Complies with ADR-0007: retrieval is a tool, and retrieval is not support.
- Complies with ADR-0001: reading a claim's checks does not change them.
- Complies with ADR-0013 decisions 4 and 8: proposals, and the derived notes index.
- Applies to workspace state three rules of the harness: context is a budget, a long result is handed over as a file, and tools are exposed only when needed.
- Does not change the place of MCP: the workspace tools are our own, not MCP.

## Amendment: acceptance review (2026-12-10)

**Accepted.**

**Changes to the decision, to build, in this order:**
1. Acceptance check 3 first (tokens per turn stay flat at 2,000 items and more). The index is kept and updated from the change feed, not rebuilt on every turn; rebuilding stays as the recovery path.
2. A test holds the context card under its limit.
3. Decision 2: mentions resolve on the server to `{id, revision}`, so that a person can hand the agent an item. It needs a mockup of the composer's picker.
4. The trace tells apart what the agent read from what its answer cites. An answer that names an item it never read is marked.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Amendment of 2026-12-26 — the claims have their own tool

Three models were asked about the claims of a real project and the first did not find one: `workspace_search` reads claims only when it is given the folder of a ledger, and nothing tells the agent where it is. `ledger_claims` lists the claims of the project and reads one whole, without a folder: its evidence, its checks, what is missing, and what changed under it since a person last checked it. A passage of a source that was retracted, reported or questioned says so in every result of `library_retrieve`, `library_read` and `library_search_across`, and `library_sources` follows the person's decision before what a source of records says.
