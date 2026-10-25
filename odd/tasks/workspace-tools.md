# Workspace tools and context card (#183, ADR-0014)

Done by the orchestrator directly.

## Allowed edit surfaces

packages/harness/**
odd/tasks/workspace-tools.md

## Observed

- **Index** (`packages/harness/src/workspace.ts`): rebuilt from the files on every call, so the same files give the same index (tested).
  - It covers notes (Markdown under `notes/`, a small front-matter subset, `[[wikilinks]]` to notes or to ids like `C-004` and `ref:S-0001`), proposals (#184, linked to their target note), and ledger claims and library references when their roots are given.
  - The ADR-0013 notes system (anchors, comment threads, tracked changes) does not exist yet. Its items join the same index when it does.
- **`workspace_search`:** one line per hit (id, kind, title, locator, revision), never content; lexical scoring, best first; 10 hits by default; base64url cursor; filters by kind and by scope (a file or an id with its links).
- **`workspace_read`:** one item under a token cap (default 2000 tokens, at most 8000). A longer item returns `next` (`chars:N`). Every result carries `read: {id, revision}` for the turn's trace (ADR-0014 decision 6).
- **`workspace_neighbors`:** one step of links and backlinks; links to ids outside the index are kept.
- **Context card** (`buildContextCard`): ids and counts only, capped at about 300 tokens. Over the cap it drops the selection from the end and says how many. The extension appends it to a turn only when the workbench writes UI state to the file named by `GS_UI_STATE`; that is the seam #185 will use.
- **Tools** are lazy under `doc.*` (`WORKSPACE_CAPABILITIES`). `listProposals` became synchronous (no caller changed behaviour).
- **Tests:** RED (TS2305, module missing), then GREEN: 10 service tests and 3 extension tests. Harness 291/0; biome at the baseline.

**Not done:** "closest to the selection" uses list order, because no layout distances exist yet; claims' checks as a `part`; findings counts in the card (`ledger_findings` covers them).
