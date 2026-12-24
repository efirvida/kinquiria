# Pi session drivers

`@kinquiria/driver` is the server's transport-independent boundary to Pi 1.11.0.
It contains no UI, Electron or RPC transport. Its only direct dependency is
`@earendil-works/pi-coding-agent@1.11.0` (MIT).

## Create and use a session

```ts
import { SdkDriver } from "@kinquiria/driver";

const driver = await SdkDriver.create({
  cwd: projectDirectory,
  agentDir: applicationAgentDirectory,
  model: { provider: "configured-provider", id: "configured-model" },
  harnessPackage: installedHarnessDirectory,
  helperExtensions: { analysis: notebookTools }, // tools of the host a helper may name
  extensions: [], // additional installed local packages or extension files
  extensionFactory: workbenchTools,
  tools: ["read", "delegate"], // explicit allowlist; default: no tools
  onDialog: async (request, signal) => hostDialogs.ask(request, signal),
});
const unsubscribe = driver.subscribe((event) => hostTrace.receive(event));
try {
  await driver.prompt("Describe the evidence");
  // While a run is active: await driver.steer("Focus on the methods").
  // To cancel it: await driver.abort().
} finally {
  unsubscribe();
  await driver.dispose();
}
```

`PiDriver` is the session interface implemented by both drivers. `prompt` resolves
after the SDK run; `steer` queues input for the current run (it is not a second
prompt). The SDK rejects steering extension commands. Disposal is idempotent;
subsequent prompt/steer calls reject. Subscriptions return an unsubscribe function.

The caller installs packages in advance and supplies their local paths. The driver
never installs extensions. Resource loading uses Pi's own package resolver, including
`pi.extensions` manifests. Inline extension factories can register host tools and
providers. Sessions, settings and credential storage are in memory; default user
credentials, settings, skills, project context and implicit extensions are not loaded.
The explicitly supplied agent directory owns Pi's model cache. Provider setup belongs
to the trusted host/extension, not to a driver credential option.

## Events and dialogs

One discriminated `DriverEvent` union carries turn start/end, text deltas, tool
start/end with correlated IDs, handed-over work, handoffs, dialogs and errors.
A turn is a model request plus its tool execution, not the entire multi-turn run.
A cooperating extension can emit a custom Pi message with
`customType: "driver:handoff"` and `details: { id, target }` to report a handoff.

## Helpers

An extension of the session can open more sessions beside it (`src/helpers.ts`). It
emits a function on the event `kinquiria:helpers` and is given a `HelperHost`. A
helper starts with nothing of the conversation, with its own instructions and a closed
list of tools, and shares the models and keys that the session holds in memory. What
its tools ask goes to `onDialog`. `abort()` and `dispose()` end every helper; the end
of a helper starts nothing. The extension tells the work with `announce`, which
becomes `subagent_start`, `subagent_step` and `subagent_end`.

`confirm`, `select`, `input` and `editor` requests reach `onDialog`, and its result
returns directly to the extension. Undefined means cancellation (false for confirm).
The host receives an abort signal on abort/dispose, the extension's signal, or a dialog
timeout. A callback failure produces a generic error, never its thrown payload.

Dialog answers are not emitted or logged. All nonempty string answers are treated
conservatively as sensitive for the session lifetime: subsequent event strings and
nested tool payloads are redacted. Text prefixes are held across chunks so a key
split between deltas cannot escape. The host must mask key entry and avoid logging
answers itself. Extensions are trusted in-process code: this is not a sandbox and
cannot stop an extension from logging or deliberately sending a key to a provider.
Presentation-only terminal updates are ignored; unsupported terminal capabilities
fail explicitly. No terminal renderer or RPC transport is created.

`src/compat.ts` contains the named Pi compatibility seams. In particular Pi 1.11.0
does not export `AuthStorage`; the seam resolves its internal module to reuse
`AuthStorage.inMemory()` without copying credential-storage logic. Upgrading Pi
requires checking this seam, headless UI capabilities and event conventions.

## Scripted sessions

Pass a parsed version-1 JSON object to `ScriptedDriver.create(script, onDialog)`.
See [`examples/hello.v1.json`](examples/hello.v1.json). The exported `AgentScript`
type describes steps:

- `prompt` / `steer`: exact expected caller text;
- `event`: a normalized event (dialogs use a separate step);
- `dialog`: request plus exact expected answer, omitted for cancellation;
- `abort`: an expected caller abort.

The driver emits steps until it needs the next caller input. A mismatch names the
zero-based step and expected action, without echoing either value. A rejected input
does not consume its expected step. A pending cancellable dialog followed by an
`abort` step is cancelled by `abort()`. Disposal cancels dialogs without requiring an
abort step. Scripts must be trusted fixtures and contain synthetic answers, never
recorded real keys. Schema validation of arbitrary untrusted JSON is not provided.

## Offline verification

From the repository root:

```sh
node_modules/.bin/tsc --build
node --test packages/driver/dist/*.test.js
node_modules/.bin/biome check .
```

The same behavioral contract runs against ScriptedDriver and real SDK sessions.
SDK tests start a loopback OpenAI-compatible SSE server, register a fixture provider
through the supported extension API, and use fresh system-temp directories removed
in teardown. No real provider or credentials are used. A fixture package exercises
manifest-based extension loading. Helpers are tested with the harness in
`packages/workbench-server/src/helpers.test.ts`. Live-model recording and utility-process hosting remain
integration checks; these tests do not claim to prove them.
