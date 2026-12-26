# Live driving of the real app

Not part of `pnpm test`: these scripts use the real server, the real providers and a real model, so they need a network and your credentials. They exist to reproduce what a person sees without a person.

```sh
pnpm --filter @kinquiria/harness build   # once; then a throwaway copy of a project and of the app's setup:
node -e 'import("./tests/live/live-copy.mjs").then((m) => m.copyLiveSetup(process.cwd(), m.liveProject(), "/tmp/gs-live"))'
# the project is ~/gs-demo/project unless KINQUIRIA_LIVE_PROJECT names another; nothing of the original is touched
pnpm --filter @kinquiria/workbench-app build
node -e 'import("./tests/live/lib.mjs").then(async ({start}) => { const {page, open, shot, stop} = await start(); await open("#/discover"); await shot("discover"); await stop(); })'
```

`start()` runs `workbench-server/dist/http-entry.js` over the copy with the built renderer and returns a Playwright `page`. Screenshots go to `/tmp/gs-live/shots/`. Rebuild the renderer after every change: a stale `dist/renderer` shows the old UI.

## Retrieval evaluation (`retrieval-eval.mjs`)

End-to-end check of the tools' real retrieval path (`retrieveFromLibraryIndexed`, the persisted index, the real e5 model) over a copy of the test library. Not part of `pnpm test`: it needs the embedding model already downloaded (it never downloads: `allowDownload` is false), the runtime `@huggingface/transformers`, and the questions with their expected sources. The questions are about one private library and are not in the repository, so today this script runs only on the maintainer's computer; the paths it reads are at its top.

```sh
pnpm -r build                                   # the script imports the built packages
node tests/live/retrieval-eval.mjs              # copies /tmp/rag-ws/test to /tmp/rag-eval-ws/test, embeds (about 8 min), evaluates
node tests/live/retrieval-eval.mjs --no-embed   # evaluate only, over the index already there
node tests/live/retrieval-eval.mjs --fresh      # delete the index and start again
```

It writes a report, limits first (`--report <file.md>` says where). The figures that decided something are in [ADR-0018](../../docs/decisions/0018-semantic-retrieval-accelerator.md). The index persists in `/tmp/rag-eval-ws/.workbench/retrieval/`; embedding is resumable. If `/tmp/rag-ws` is gone it copies `~/gs-demo/user-data/libraries/test`, whose text is whatever extractor that copy has.

## Agent-level retrieval evaluation (`retrieval-agent.mjs`)

A real agent session answers 7 conversational scenarios (Spanish, English, a table, an abstract-only source, two negatives, a two-turn follow-up) about the test library, 3 repetitions each, through the real `library_retrieve` over the persisted index with the real e5 embedder. Heuristic checks on the trace are reported per scenario. Not part of `pnpm test`: it calls the model routed as the project's conversation model (cost), so it needs the credentials of a copy of `~/gs-demo`.

```sh
pnpm -r build
node tests/live/retrieval-eval.mjs               # once: builds /tmp/rag-eval-ws (library copy with GROBID text + its embedded index)
node tests/live/retrieval-agent.mjs              # mode cold: the bare question in a new session
node tests/live/retrieval-agent.mjs --warm       # mode warm: a priming turn first asks the agent to activate lit.corpus_search
node tests/live/retrieval-agent.mjs --only S3 --reps 1      # a subset
node tests/live/retrieval-agent.mjs --report-only [--analysis file.md]   # rebuild the report from the saved traces, no model call
node tests/live/retrieval-agent.mjs --reach        # one turn asking the model to quote the rule, the brief (its Libraries line and field, which reaches the session as a once-per-session message) and the passage-search advice it was given (what the provider forwards)
GS_LIVE_TRACES=/tmp/other node tests/live/retrieval-agent.mjs ...   # keep another set of traces
```

- It copies the project (`~/gs-demo/project`, or `KINQUIRIA_LIVE_PROJECT`) and the app's setup (keys and connections from the configuration folder, libraries from the data folder) to `/tmp/gs-live-agent` (never touching the originals), swaps in the library copy and its index (renamed to the hash of the new root), starts `http-entry.js` with `KINQUIRIA_EMBEDDINGS_DIR` set (it overrides `<app home>/models/embeddings`, where `scripts/provision-embeddings.mjs` puts the model), and drives it over `POST /rpc` (`agent.session.create`, `agent.prompt`, polling `agent.sessions`). No browser. The copy holds copied secrets: the script deletes it at the end (`--keep` leaves it; delete it yourself).
- The UI trace keeps only 120/200 characters of a tool call, so full calls and results are read from Pi's session file (its path is in `<project>/.workbench/sessions/<id>.json`).
- The harness imports `@huggingface/transformers` by name and has no dependency on it; a resolve hook written to `/tmp` points the import at a copy installed apart.
- The plugins (the Claude bridge) load after the server starts: session creation is retried for up to 3 minutes.
- It stops with a message (exit 2) when the copy has no conversation model routed or the routed provider is not connected; it never guesses credentials.
- The scenarios and their expected sources are not in the repository, for the same reason as above. Traces (tool calls and results cut to 400 characters, plus the final answer): `/tmp/gs-live-agent-traces/{cold,warm}-S<n>-r<k>.json`. The report puts its limits first (`--report <file.md>`). The figures are in [ADR-0018](../../docs/decisions/0018-semantic-retrieval-accelerator.md) and [ADR-0026](../../docs/decisions/0026-knowledge-access-for-code-agents.md).

## Lazily exposed tools (`lazy-tools-eval.mjs`)

Five questions over the test library, each needing a different read-only capability that is not in the session's tool list at the start (`lit.bibliometrics`, `lit.list_libraries`, `lit.authors`, `lit.keywords`, `doc.workspace_search`), 3 repetitions, cold. It counts the turns that get a correct call to the lazy tool (directly or through `capability_call`) and the turns whose answer holds the gold fact. Same setup as `retrieval-agent.mjs` (a copy of `~/gs-demo` in `/tmp/gs-lazy`, deleted at the end; model calls, cost), but no index and no embedder: it only needs `/tmp/rag-eval-ws/test` from `retrieval-eval.mjs`.

```sh
node tests/live/lazy-tools-eval.mjs --label before          # --reps 3, --only Q3,Q5, --keep
node tests/live/lazy-tools-eval.mjs --model nan/glm5.3-flash --label glm   # route the COPY's conversation model to provider/id (must be listed and connected in the copy)
node tests/live/lazy-tools-eval.mjs --probe --reps 2        # two turns: turn 1 only describes a lazy tool, turn 2 uses it
```

The report prints the routed model, and how many turns described a capability and then called the tool directly, through `capability_call`, or not at all (`afterDescribe` in each trace). Traces (full calls and results from Pi's session file, the verdict): `/tmp/gs-lazy-traces/<label>-Q<n>-r<k>.json`. Findings: in 15 turns, a correct call to the lazy tool went from 0 to 7 and the right fact in the answer from 7 to 13 when `capability_call` was added ([ADR-0026](../../docs/decisions/0026-knowledge-access-for-code-agents.md)).


## Publisher profiles (`publisher-profiles.mjs`)

ADR-0070: per profile (shipped, the person's, the project's), which works of a library it matches and what each of its full-text addresses answers today (HTTP status, content type, and what the bytes are: PDF, JATS, a check, a refusal, something else). It prints which profiles would get `verified` today. Not part of `pnpm test`: it needs a network. It makes plain requests, one at a time, spaced by each profile's `minIntervalMs`, with the client's own identity; it never solves, waits out or goes around a check, a login or a paywall, so a profile whose site shows a check is reported "not verifiable by plain requests" and is confirmed in the app, with the person passing the check. It edits nothing: `verified` is set by hand in the profile's file.

```sh
pnpm -r build                                    # the script imports the built packages
node tests/live/publisher-profiles.mjs ~/gs-demo/user-data/libraries/test                    # shipped profiles
node tests/live/publisher-profiles.mjs <library root> --project <project dir> --app-data <app data dir> --per-profile 5
```

`--per-profile N` limits how many matching works are asked per profile (3 by default). Profiles with no matching work in the library say so; invalid profile files are listed first and ignored. To set `verified`, put the date it printed in the profile's YAML (`verified: "2026-12-10"`) and bump its `version` if you changed an address.
