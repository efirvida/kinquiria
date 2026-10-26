# T6a: workbench-server agent sessions over the driver (ADR-0013 decisions 3, 17 and 20; ADR-0015 decision 2)

Work in the worktree `/home/efirvida/Desktop/dev/gs-wt/agent` (branch `feat/workbench-agent`). Add **only** the server side of the Agent view, in the style of the existing methods: read `packages/workbench-server/src/methods.ts`, `server.ts`, `errors.ts`, `test-support.ts` and `contract.test.ts`. The model is reached only through `packages/driver` (`PiDriver`, `ScriptedDriver`, `DriverEvent` and `AgentScript`). Read `packages/driver/src/types.ts` and `drivers.ts` first.

## Design

- **Injected driver.** `createWorkbenchServer` gains `agent?: { createDriver(onDialog: DialogHandler): PiDriver | Promise<PiDriver> }`.
  - With no `agent` option, the agent is **unavailable** (ADR-0013 decision 20). Every agent method then answers `agent_unavailable` with a reason, and nothing else in the server changes.
  - The server never creates a session at start. One is created only when `agent.session.create` is called.
- **Script mode for tests and demos.** `utility-entry` and `http-entry` accept `--agent-script <file>`, a versioned `AgentScript` JSON. It makes the server use a `ScriptedDriver`.
  - No flag means unavailable.
  - The real `SdkDriver` is **not** wired in this task, because it needs a live model.
- **Methods**, declared once in `methods.ts` and validated both ways:
  - `agent.status` → `{ available: boolean; reason?: string }`;
  - `agent.sessions` → `{ sessions: { id; kind: "research" | "code"; title; state: "idle" | "working" | "needs_you" | "error"; createdAt }[] }`;
  - `agent.session.create` `{ kind }` → `{ sessionId }`;
  - `agent.prompt` `{ sessionId; text }`;
  - `agent.abort` `{ sessionId }`;
  - `agent.dialog.answer` `{ sessionId; dialogId; answer: string | boolean | null }`;
  - `agent.transcript` `{ sessionId }` → the items so far, so that a reloaded window rebuilds the conversation. Sessions and transcripts live in the server's memory.
- **Events:**
  - `agent.item` `{ sessionId; item }`, where an item is a UI-safe trace element:
    - `{ kind: "user_text" }` and `{ kind: "agent_text" }`, with streamed text appended per turn;
    - `{ kind: "tool"; id; tool; state: "running" | "done" | "error"; summary }`. Tool names such as `library_retrieve` may appear, because they are tools and not agents;
    - `{ kind: "work"; id; label; state }` for delegated work.
  - `agent.dialog` `{ sessionId; dialogId; request }`;
  - `agent.state` `{ sessionId; state }`.
- **One agent in the UI** (ADR-0013 decision 17).
  - Map `subagent_start` and `subagent_end` to `work` items whose label describes the work, never the worker. Use one mapping table, for example literature search, independent review, writing, and writing and testing code. Its fallback is "Background work".
  - Drop `handoff` targets.
  - No item, event or error text may contain `gentle-pi`, `posture`, or the names scout, worker, verifier, critic, judge or writer. Enforce this with a test that scans every emitted payload.
- **Fixture script** `src/fixtures/agent-demo.json`, hand-written:
  - a prompt about the fixture library;
  - streamed text;
  - one `library_retrieve` tool call with a result summary;
  - one background work item (a literature search);
  - one `confirm` dialog that expects `true`;
  - the final text.

## Tests (node:test, RED then GREEN)

- **Unavailable:** with no driver, every method returns `agent_unavailable`, and the library methods still work.
- **Scripted run:** the items arrive in order and the transcript matches them.
- **Dialog:** answering it continues the run. A wrong answer surfaces as an `error` state with the script's message. Abort works.
- **Persistence:** the transcript survives a new subscriber.
- **Naming scan:** no forbidden name appears in any payload.
- **Contract:** extend `contract.test.ts` to cover the new methods and events.

## Allowed edit surfaces

packages/workbench-server/src/agent.ts
packages/workbench-server/src/agent.test.ts
packages/workbench-server/src/fixtures/agent-demo.json
packages/workbench-server/src/methods.ts
packages/workbench-server/src/server.ts
packages/workbench-server/src/contract.test.ts
packages/workbench-server/src/index.ts
packages/workbench-server/src/utility-entry.ts
packages/workbench-server/src/http-entry.ts
packages/workbench-server/package.json
packages/workbench-server/tsconfig.json
pnpm-lock.yaml
odd/tasks/workbench-server-agent.md

## Checks

From `/home/efirvida/Desktop/dev/gs-wt/agent`:

- `node_modules/.bin/tsc --build`;
- `node --test` in `packages/workbench-server`, with 74 or more passing;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

If the fixture JSON must be copied to `dist`, make the build do it without a new dependency, or load it from `src` relative to the package. Say which in `## Observed`.

## Rules

- No live model, no network, no credentials.
- Never read `~/.pi`, `~/.claude` or `~/.gentle-shell`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`.

## Observed

- RED: `agent.test.ts` written first against a missing `agent.ts` and a server without `agent`; `tsc --build` failed (TS2307 "Cannot find module './agent.js'", TS2339 `agent` not in `WorkbenchServerOptions`). GREEN after `agent.ts`, `methods.ts`, `server.ts`: 8/8 in `agent.test.ts`. A mutation (`clean` made the identity in `dist/agent.js`) fails the naming-scan test, so the scan bites; the dist file was restored.
- Checks: `tsc --build` clean. `node --test dist/*.test.js` in `packages/workbench-server`: 83 pass, 0 fail (was 74; 8 new in `agent.test.ts`, 1 new agent contract test). Plain `node --test` (no path) also picks up `src/*.ts` and fails on `.js` imports of `.ts` files; that is how the package already worked, so the check was run on `dist/*.test.js`, as `pnpm test` does. `biome check .`: 0 errors, 4 warnings, 2 infos.
- Fixture JSON: not copied to `dist`; tests load it from `src` relative to the package (`../src/fixtures/agent-demo.json` from `dist`). `--agent-script <file>` takes any path. The fixture is not in the package `files`.
- Wiring: `@gentle-science/driver` added as a workspace dependency and tsconfig reference (`pnpm install --offline`, lockfile changed only for that link). `agent.ts` imports only types from the driver and loads `ScriptedDriver` lazily in `scriptAgent`, so the server does not load Pi unless script mode is used. `utility-entry` and `http-entry` read the script synchronously at start (a bad file fails fast; smoke-tested http-entry with the fixture and with `{}`).
- Decisions where the spec was open:
  - `agent.status` answers `{available:false, reason}` when unavailable (its result shape says so); the other six methods answer `agent_unavailable`.
  - Items carry an `id` and are upserts (a tool or text item is re-announced whole with the same id); text starts a new `agent_text` item after a tool, work item or turn boundary. `agent_text`/`user_text` have `text`.
  - Added optional `message` to `agent.state` and to the `agent.sessions` rows (the error text, so a reload keeps it), and a `dialogs` array in `agent.transcript` (open dialogs), so a reload during `needs_you` can still answer.
  - `subagent_start` has no label, so the work label is looked up from the preceding `subagent` tool call's `input.agent` (or `tasks[0].agent`); the `subagent` tool itself is not shown as a tool item. Table: scout→Literature search; critic/verifier/judge→Independent review; writer→Writing; worker→Writing and testing code; else "Background work". `handoff` is dropped.
  - Forbidden names are replaced by "assistant" in tool names/summaries, work labels, dialog texts and error messages. Streamed model text and the person's own prompt are not rewritten.
  - `agent.prompt` returns at once (the run goes on in the background); a prompt while working or waiting gives `rejected`. `agent.abort` on an idle session is a no-op. Server `close()` disposes the drivers.
