# @kinquiria/driver

The adapter between the application and the agent runtime. The rest of the code talks to the `Driver`
interface and never imports the Pi SDK; this is the only package that does.

## Main modules

| Module | What it holds |
| --- | --- |
| `src/types.ts` | The `Driver` interface, session options, the items of a transcript, and the dialogs a session can open (a choice, a confirmation, a confirmation with "Don't ask again"). |
| `src/drivers.ts` | `SdkDriver`: runs the agent in-process with the Pi SDK (`@earendil-works/pi-coding-agent`). `ScriptedDriver`: replays a recorded script with no model, for tests and demos. |
| `src/acp.ts` | `AcpDriver`: talks to an external agent over the Agent Client Protocol on standard input and output. |
| `src/confirm.ts` | The two ends of a confirmation that can be remembered, kept apart from the SDK so they are tested alone. |
| `src/helpers.ts` | Sessions of helpers beside the main one: each starts empty, with its own instructions and a closed list of tools. |
| `src/catalog.ts`, `src/subscription.ts` | The model providers the runtime knows, and which of them sign in with a paid plan. |
| `src/packages.ts`, `src/plugins.ts`, `src/plugins-worker.ts` | The application's own runtime folder; installing, listing and removing plugins in it. |
| `src/compat.ts` | A small shim for what the SDK does not export. |

## Entry points

`@kinquiria/driver` (`src/index.ts`) and `@kinquiria/driver/catalog`.

## Tests

```sh
pnpm --filter @kinquiria/driver test
```

The tests use `ScriptedDriver` and a fixture agent (`src/acp-agent.fixture.mjs`). No test calls a model.

## Read next

- [ARCHITECTURE.md: the agent](../../ARCHITECTURE.md#the-agent)
- [Adding an agent tool](../../docs/guides/adding-an-agent-tool.md)
