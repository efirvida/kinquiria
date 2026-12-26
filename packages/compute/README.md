# @kinquiria/compute

Runs commands for an analysis and records each run: what was executed, with which inputs and environment,
under which isolation, and what came out.

## Main modules

| Module | What it holds |
| --- | --- |
| `src/compute.ts` | `ComputeService` (submit, cancel, collect), `RunStore`, the `Grant` of a run (what it may read, write and reach), `toRunEntity` for the ledger, and `SimulatedBackend` for tests. |
| `src/local.ts` | `LocalBackend`: runs the command on this computer inside `RuntimeSandbox` (`@anthropic-ai/sandbox-runtime`; bubblewrap on Linux). |
| `src/isolation.ts` | What isolation the platform really gives, and `isolationRefusal` when it is less than what was asked. |
| `src/environment.ts` | Describing an environment and its lock file; refusing an environment that cannot be resolved. |
| `src/environment-sandbox.ts`, `src/platform.ts` | Running inside a pixi environment; platform names and paths. |

A run that asks for isolation the system cannot give is refused, not run with less. Runs happen on this
computer; the contract for another computer exists only with a simulated backend.

## Entry point

`@kinquiria/compute` (`src/index.ts`).

## Tests

```sh
pnpm --filter @kinquiria/compute test
```

The test of the real sandbox runs on Linux when `bwrap` is installed and is skipped without it. Where the
system forbids unprivileged user namespaces it fails; see
[Running and debugging](../../docs/guides/debugging.md#common-problems).

## Read next

- [ARCHITECTURE.md](../../ARCHITECTURE.md#security-boundaries)
