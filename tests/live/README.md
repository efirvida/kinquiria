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

## The Electron scripts

Each one drives the real application window over a copy made by `live-copy.mjs`, and prints one line of JSON per step. The comment at the top of each file says what it needs and what it records.

| Script | What it follows |
| --- | --- |
| `electron-agent-session.mjs` | One whole session with the agent: a prompt, its tools, a question answered by the person, a proposal accepted and one refused |
| `electron-check-window.mjs` | The window that opens when a site asks for a check, alone |
| `electron-fulltexts.mjs` | *Get full texts*: every window it opens and the states of the task |
| `electron-grammar.mjs` | Grammar and spelling with the real LTeX+ |

## Publisher profiles (`publisher-profiles.mjs`)

ADR-0070: per profile (shipped, the person's, the project's), which works of a library it matches and what each of its full-text addresses answers today (HTTP status, content type, and what the bytes are: PDF, JATS, a check, a refusal, something else). It prints which profiles would get `verified` today. Not part of `pnpm test`: it needs a network. It makes plain requests, one at a time, spaced by each profile's `minIntervalMs`, with the client's own identity; it never solves, waits out or goes around a check, a login or a paywall, so a profile whose site shows a check is reported "not verifiable by plain requests" and is confirmed in the app, with the person passing the check. It edits nothing: `verified` is set by hand in the profile's file.

```sh
pnpm -r build                                    # the script imports the built packages
node tests/live/publisher-profiles.mjs ~/gs-demo/user-data/libraries/test                    # shipped profiles
node tests/live/publisher-profiles.mjs <library root> --project <project dir> --app-data <app data dir> --per-profile 5
```

`--per-profile N` limits how many matching works are asked per profile (3 by default). Profiles with no matching work in the library say so; invalid profile files are listed first and ignored. To set `verified`, put the date it printed in the profile's YAML (`verified: "2026-12-10"`) and bump its `version` if you changed an address.
