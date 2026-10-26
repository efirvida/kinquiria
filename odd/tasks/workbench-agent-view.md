# T6b: the Agent view (ADR-0013 decisions 3, 16, 17, 20 and 21; ADR-0015 decision 2)

The visual source of truth is `docs/design/mockups/agent.html`; do not edit it. The data comes only from the server's `agent.*` methods and events. Read `packages/workbench-server/src/methods.ts`, `src/agent.ts` and `odd/tasks/workbench-server-agent.md` `## Observed`. Reuse the shell, hooks, `Icon`, routing and CSS approach of the Library and Files views, with no second pattern.

## Build it

- **The `#/agent` route** is the **first** activity bar entry. It opens the conversation full width, and the side panel lists sessions grouped by kind. The kind, *Research* or *Code*, is a neutral badge, never a colour.
- **Composer.** A textarea with a Send button. Enter sends and Shift+Enter makes a new line. The textarea has a label. *New session* asks for the kind.
- **Trace, from `agent.item`.**
  - User and agent text.
  - Tool rows as collapsed `details`, for example `library_retrieve · 9 hits`, with the running, done and error state shown as an icon and words.
  - Work rows with the work label, for example *Literature search · background*, in indigo with the sparkle icon.
  - Agent content is indigo and the person's is teal (`docs/design/identity.md`).
  - Streaming text appends in place. The trace is an `aria-live="polite"` log (`role="log"`), so a screen reader announces new items and does not read the whole log again.
- **Dialogs, from `agent.dialog`.**
  - An inline confirmation card for `confirm`: a person's decision, with teal *Confirm* and *Cancel*.
  - A select or input card for `select`, `input` and `editor`.
  - Answering calls `agent.dialog.answer`.
  - While a dialog is open the session shows *Needs you*, as a status label with an icon.
- **Abort and reload.** *Stop* calls `agent.abort`. Reloading the window rebuilds the conversation and any open dialog from `agent.transcript`.
- **Unavailable** (decisions 20 and 21).
  - When `agent.status` says unavailable, show *Agent unavailable* with the reason, plus *Connect a provider to use the agent* as a link. Settings is not built, so the link reads *(Settings not yet available)* and is not a dead link.
  - The rest of the app works.
  - The composer is disabled with that reason as its accessible description.
- **Naming.** No visible text names an internal agent, posture or gentle-pi. Tool names may appear.
- **Electron main** passes `--agent-script <file>` to the utility process when the env `WORKBENCH_AGENT_SCRIPT` is set (tests and demos). Without it the agent is unavailable.

## Tests (RED then GREEN), in `tests/ui`

- **`src/agent.spec.ts`.**
  - Use a fixture server with the scripted driver, `packages/workbench-server/src/fixtures/agent-demo.json`, through the same in-process helper the other specs use. Add an `agent` option to `library-app.ts` if needed.
  - In both themes:
    - aria snapshots of a finished run with tool and work rows, of the open confirmation dialog, and of the unavailable state;
    - zero serious or critical axe violations;
    - links resolve;
    - the static colours and tokens rules hold;
    - no console errors.
- **Behaviour.**
  - Send the prompt, see the items stream in order, answer the dialog, and see the final text.
  - A reload mid-dialog restores it.
  - Stop works.
  - A wrong answer shows the error state.
  - Scan every visible text and every received payload for the forbidden names.
- **Contract:** add `src/agent.contract.spec.ts`. Every request and response passes the validators, and the view sends only what the script expects (the scripted driver fails on anything else).
- **`electron.spec.ts`:** with `WORKBENCH_AGENT_SCRIPT` set, one prompt round trip through the utility process.

## Allowed edit surfaces

packages/workbench-app/src/**
tests/ui/src/agent.spec.ts
tests/ui/src/agent.contract.spec.ts
tests/ui/src/electron.spec.ts
tests/ui/src/library-app.ts
tests/ui/aria/**
odd/tasks/workbench-agent-view.md

## Checks

From the worktree root:

- `node_modules/.bin/tsc --build`;
- `pnpm --filter @gentle-science/ui-tests typecheck`;
- `pnpm --filter @gentle-science/ui-tests exec playwright test src/app.spec.ts src/library.spec.ts src/files.spec.ts src/agent.spec.ts src/library.contract.spec.ts src/agent.contract.spec.ts src/electron.spec.ts` (plus `files.contract.spec.ts` if it exists), all passing;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- No new dependency, live model, network or credentials.
- Never run `git stash`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`.

## Observed

**Built (2026-10-26, not committed).**
- `src/renderer/views/agent/`:
  - Container: `AgentShell` (status, sessions, new session, which session is shown; remembered in `sessionStorage` so a reload returns to it) and `SessionView` (one session: header, trace, composer, problems).
  - Hook: `useConversation` (the `agent.transcript` plus `agent.item` upserts; `agent.dialog` and `agent.state` ask for the transcript again).
  - Presentational: `SessionList`, `NewSessionMenu`, `Conversation`, `DialogCard`, `Composer`, `Unavailable`, `SessionState`.
- Shared: `route.ts` has `#/agent`; `Icon` gained `sparkle`, `arrow-up`, `square`, `comment`, `bot`, `flask`, `code` and an optional `className`; `StatusLabel` has an `agent` (indigo) tone; `App.tsx` has Agent as the first activity and the `no-dock` layout; the status bar shows `n sessions · m running`.
- Styles: `app.css` imports the mockup's `agent.css` by relative path; `workbench.css` adds only what the static page lacks (`.work-row`, the unavailable block, dialog label, twisty). No colours of its own.
- Electron `main.ts` passes `--agent-script <resolved file>` when `WORKBENCH_AGENT_SCRIPT` is set; without it the agent is unavailable. `utility-entry` already took the flag (T6a).
- Tests: `agent.spec.ts` (11 per theme), `agent.contract.spec.ts` (3), `electron.spec.ts` (+1), `library-app.ts` (`startLibraryApp({ agent })`, a `test.use({ agent })` option and an `AgentScript` type taken from `scriptAgent`, so the tests need no driver dependency). Aria snapshots `agent-{run,dialog,unavailable}` in both themes.

**RED.** `agent.spec.ts` and `agent.contract.spec.ts` written before any view: `--project=light` gave 15 failed, 0 passed (no `#/agent` route, no composer).
Real findings on the way to green:
- The contract test's `response.json()` rejected for requests in flight at a reload (an unhandled rejection that failed the test); it now ignores bodies a reload discards.
- A reload starts a new event stream, so the events seen before it are kept and joined; the reload also aborts the stream (`ERR_ABORTED`), which the contract test allows and nothing else.
- My own count in the stream test (5 items after the answer, not 6: the dialog leaves as the text arrives).
- Biome put a `biome-ignore` on the wrong line for the log's `tabIndex`.

**GREEN (worktree root).**
- `node_modules/.bin/tsc --build` → 0. `pnpm --filter @gentle-science/ui-tests typecheck` → 0.
- `playwright test src/app.spec.ts src/library.spec.ts src/files.spec.ts src/agent.spec.ts src/library.contract.spec.ts src/files.contract.spec.ts src/agent.contract.spec.ts src/electron.spec.ts` → 109 passed, 3 skipped (Electron in dark, as before), 0 failed (was 78 passed, 2 skipped).
- `agent.spec.ts` + `agent.contract.spec.ts` with `--repeat-each=4` → 120 passed, no flake.
- `node_modules/.bin/biome check .` → 0 errors, 4 warnings, 2 infos (unchanged). Biome ignores `tests/ui`, so the new specs are not auto-formatted.

**Snapshots changed by hand.** Adding the Agent entry changes every snapshot that shows the activity bar. Fourteen files (`app-shell`, `library-{table,manager,same-work,import-review}`, `files-{csv,image}`, light and dark) got `link "Agent"` plus its `/url: "#/agent"` before `link "Files"`; the diff is 28 added lines and 0 removed. Not regenerated, because the manager ones hold hand-edited path regexes. The three new `agent-*` snapshots were written by the first run (read before accepting); light and dark are identical.

**Choices and deviations.**
- **Session list** follows the Library switcher: a `ul` of buttons with `aria-current`, not a `listbox` (the mockup's `role="option"` buttons would need arrow-key handling). One list per kind, with the kind as a group heading and icon; the *Research* / *Code* badge in the header is neutral.
- **New session** is a button that opens a two-item menu (*Research session*, *Code session*). The mockup's *Code session…* repository step and its note are not built (no server support), so they are absent, not greyed.
- **Dialog card** is a `fieldset` with `aria-labelledby` (role `group`), because biome rejects `role="group"` on a `section`. *Confirm* answers `true`, *Cancel* on a confirmation answers `false`; for `select`, `input` and `editor` *Cancel* answers `null` and *Answer* sends the value. Dialogs sit inside the live log, after the items.
- **Wrong answer:** *Cancel* on the demo's confirmation answers `false`, the scripted driver rejects it, and the session shows *Error* with the script's message in a `role="alert"` notice (taken from `agent.sessions` `message`, so a reload keeps it).
- **Work rows** read `<label> · background` (the server gives the label only) and are a plain row, not a `details`. Tool rows are collapsed `details` with the state as icon plus words in the summary.
- **Composer:** Send is disabled while the agent works, and *Stop* appears only then (`working` or `needs_you`). Unavailable: the textarea is disabled and `aria-describedby` points to the reason paragraph (`#agent-reason`). With no session yet it is disabled with a visible hint.
- **Unavailable:** *Agent unavailable* (h1), the server's reason, and *Connect a provider to use the agent* / *(Settings not yet available)* as plain text with a clock icon, not an anchor. The *New session* button and session list are hidden then, and the other activities work (the test goes on to the Library table).
- **No Stop on the demo script:** it has no `abort` step, so *Stop* on it would be refused by the scripted driver (the refusal shows as an alert). The Stop tests use their own script with an `abort` step.
- **Duplicated** in `agent.spec.ts`: `checkScreen` (as in `files.spec.ts`); the forbidden-name pattern also covers scout, worker, verifier, critic, judge and writer.
- **Naming scan:** visible text, every `aria-label` and `title`, every `/rpc` response and every server-sent event (captured by wrapping `EventSource` in an init script). The demo script itself contains `scout` and `gentle-pi` in tool input and handoff, so the scan has something to bite on; the server maps them away.
- Not built (not in the spec): the model and thinking selectors, attach, the grounding popover, proposal cards, timestamps, per-session rename or delete.

**Seen only in tests, not by eye.** No screenshot was looked at: layout, colours (checked as computed colour against `--agent` and `--primary`, and the Confirm background against `--primary`), the live-region behaviour and the log scroll are checked by roles, computed style and aria snapshots only. Streaming "in place" is checked by item ids in the model (upsert by id, keyed by id in React); the scripted driver emits instantly, so a partial text was never on screen in a test. No screen reader was used. The Electron test ran only the demo round trip in light.
