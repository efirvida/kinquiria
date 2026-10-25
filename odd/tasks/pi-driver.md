# pi-driver: our adapter over the Pi SDK (#185)

Implement issue **#185** (ADR-0013 decision 2) as a new package `packages/driver` (`@gentle-science/driver`).

- **The one dependency:** `@earendil-works/pi-coding-agent@1.4.0`, exact, the same version the harness targets. Read its SDK docs (`node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`, `rpc.md`, `extensions.md`) once installed.
- **Interface `PiDriver`:** create a session (cwd, agent dir, model, extensions to load including our harness package and pi-subagents when given, an inline extension factory), prompt, steer, abort and dispose. It emits **one typed, normalised event stream** (turn start and end, streamed text, tool call start and end, subagent start and end when visible, dialog request, error).
- **Dialogs:** they are forwarded to a callback the caller provides, and the answer goes back. A key typed by a person must never appear in emitted events or logs; test that.
- **Isolation:** any use of private or undocumented Pi APIs is confined to named compatibility seams in one module.
- **`SdkDriver`** implements the interface over the SDK.
- **`ScriptedDriver`** (ADR-0015 decision 2) replays a versioned JSON agent script and **fails if the UI sends a prompt or a dialog answer the script does not expect**.
- **A contract suite** runs the same tests against both drivers. For `SdkDriver` without any real model, find a supported offline way (a fake or test provider in pi-ai, or a custom provider pointing at a local in-process HTTP server you start in the test that speaks the OpenAI-compatible protocol). If none works, cover lifecycle and dialog forwarding without prompting, and say exactly what stays unverified.
- No Electron, no UI, no RPC transport.

## Allowed edit surfaces

packages/driver/**
tsconfig.json
pnpm-workspace.yaml
pnpm-lock.yaml
odd/tasks/pi-driver.md

## Common rules

- **Read the issue first** with `gh issue view <N> --repo efirvida/gentle-science` (read only; never comment, edit or close it). Also read ADR-0013 (`docs/decisions/0013-desktop-workbench.md`), the decisions this unit names, and ADR-0015 for tests. The issue's acceptance criteria are the spec.
- **Test-first** for every behaviour: record the RED, then the GREEN.
- **No live model calls and no credentials.** Never read `~/.gentle-shell`, `~/.claude` or `~/.pi`.
- **Only one new dependency:** the one this task names, pinned exactly (no `^`), added with `pnpm add` in the package this task names. You may reach the npm registry for it, and for Playwright browsers if this task says so. Do not upgrade or add anything else. Commit-worthy lockfile changes may come only from that single addition.
- Follow the local style: TypeScript in `src/`, tests next to the sources, ESM, the existing `tsconfig` patterns. A new package goes into the root `tsconfig` references and the pnpm workspace the way the existing packages are.
- **Checks:**
  - `node_modules/.bin/tsc --build`;
  - `node --test` on the packages you touched;
  - `node_modules/.bin/biome check .` at the repo root, which must stay at the baseline of 4 warnings and 2 infos.
- Do not commit. Fill `## Observed` in your task file with what was built, the RED and GREEN evidence, the dependency added (with name, version and license), and what remains open, with issue items mapped to evidence. Return a summary of at most 1.5k tokens.

## Observed

### Built

Implemented `@gentle-science/driver` in `packages/driver` with exported `PiDriver`,
`SdkDriver`, `ScriptedDriver`, normalized event/dialog types, an example version-1
JSON script and package documentation. Added the root TypeScript project reference;
the existing `packages/*` workspace pattern already includes it. No commits made.

Issue #185 acceptance mapping (the task has no S-numbered specs):

| Issue item | Implementation and observed evidence |
| --- | --- |
| Interface and SDK implementation; harness and pi-subagents loading | `src/types.ts`, `src/drivers.ts`: explicit cwd/agent directory/model, local package/file paths, named harness/subagents paths and inline factory, prompt/steer/abort/dispose. Shared contract uses real SDK sessions, an inline provider/tool factory and a manifest-loaded fixture package. `/handled` proves its command was loaded. Actual harness/subagents integration remains open below. |
| Dialog forwarding and key isolation | All four dialog kinds return answers to an SDK extension. Shared tests capture console log/warn/error and events; the synthetic key is absent, including when echoed in two streamed chunks. Additional tests cover nested payloads/object keys, generic callback errors, pending-dialog abort/dispose and synchronous abort from an event listener. Answers are never events. |
| One typed normalized stream | `DriverEvent`: turns, streamed text, correlated tool executions, visible subagent tool lifecycle, explicit cooperating-extension handoffs, dialogs and errors. Shared tests exercise tools/subagents and `driver:handoff` custom messages, plus loopback-provider errors. Hidden child events are not fabricated. |
| Same contract against SDK and scripted fake | `src/contract.test.ts` runs five contract cases against each driver. SDK requests go only to an in-process server bound to `127.0.0.1` on an ephemeral port, speaking OpenAI-compatible SSE; no real model or credentials. `src/lifecycle.test.ts` adds scripted replay, mismatch, cancellation and redaction coverage. |
| Private API isolation | `src/compat.ts` contains named auth/UI/event seams. Pi 1.4.0 does not publicly export `AuthStorage`; the auth seam resolves its internal module and reuses `AuthStorage.inMemory()` rather than opening credential files or copying storage logic. |

### Test-first evidence

- Initial RED: `node_modules/.bin/tsc --build packages/driver && node --test packages/driver/dist/*.test.js`
  compiled and ran; all four initial tests failed against explicit unimplemented
  driver factories. Initial GREEN: all four passed after implementation and correction
  of the fixture's unsupported steering of a slash command (ordinary steering is queued).
- Split-key RED: both drivers emitted the concatenated synthetic key across two text
  chunks. Added prefix-aware streaming redaction; both contracts passed.
- Pending-dialog RED: scripted abort rejected at the dialog step. Implemented the
  explicit cancellable-dialog/abort script sequence; cancellation tests passed.
- Synchronous-abort RED: listener-triggered cancellation timed out after 1000 ms.
  Rechecked cancellation after dialog emission; the test passed.
- Nested-key RED: a tool-result object key still contained the synthetic secret.
  Redacted object keys as well as nested values; all tests passed.
- Preservation: ordinary JSON text replay, manifest-loaded commands, exact tool
  payloads, lifecycle cleanup, callback failure handling and cursor preservation on
  rejected input pass. This is a new package, not a change to existing commands;
  no previous driver implementation exists for a base-versus-change CLI differential.

### Dependency

Only new direct dependency: `@earendil-works/pi-coding-agent@1.4.0`, exact, MIT
(verified from its installed manifest). Added with
`pnpm --filter @gentle-science/driver add --save-exact @earendil-works/pi-coding-agent@1.4.0`.
The lockfile additions are its importer and transitive dependency tree; existing
importers were not upgraded. The initial addition exited with
`ERR_PNPM_IGNORED_BUILDS`: pnpm 11 generated placeholder build-policy entries.
Replaced those with explicit `allowBuilds: false` entries for `@google/genai` and
`protobufjs`, preserving the existing no-build-script policy; the exact addition
command then passed. No dependency build scripts were enabled.

### Final checks

- `node_modules/.bin/tsc --build`: passed.
- `node --test packages/driver/dist/*.test.js`: 17 passed, 0 failed/cancelled/skipped.
- `node_modules/.bin/biome check .`: passed, exactly the baseline 4 warnings and
  2 infos, all in untouched library/writing files. No new diagnostics.

Tests use fresh `gs-driver-*` directories under the system temporary directory and
remove them in teardown (including failure paths); no repository scratch or cache
was left. No credential files or forbidden home locations were read.

### Still open / boundaries

- The issue's budget-authorized live recording was deliberately not performed:
  this task prohibits live model calls. Model prompting, streaming, tools, errors
  and dialog forwarding *were* exercised offline through the real SDK.
- The actual harness plus installed pi-subagents package, real child spawning,
  background child progress and utility-process hosting need integration validation.
  The offline fixture supplies a visible `subagent` tool, not a real child agent.
- Pi supplies no public typed child/handoff protocol. Subagent start/end are inferred
  only from visible `subagent` tool execution; handoffs use documented host-owned
  `driver:handoff` custom messages. No opaque child events are guessed.
- Extensions are trusted in-process code, not sandboxed. Driver-owned events redact
  known dialog answers and the driver does not log them; it cannot prevent a hostile
  extension from independently logging or transmitting an answer. Hosts must mask
  input and avoid logging answers. Script fixtures must contain synthetic answers.
- Script input is a typed, trusted parsed JSON object; arbitrary untrusted JSON schema
  validation is not provided. Terminal-only UI rendering is intentionally unsupported.
