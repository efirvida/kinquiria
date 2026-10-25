# Expose Runs to the agent through grants and a sandbox (#187)

Implement issue **#187** (ADR-0013 decisions 10 and 13; ARCHITECTURE.md D8 and §15.3.1; read `packages/compute`, which already has grant-bound recoverable Runs against a simulated backend).

- **The one dependency:** `@anthropic-ai/sandbox-runtime` at its latest version, pinned exactly, added to `packages/compute`. Apache-2.0, a beta research preview, so it sits **behind our own `Sandbox` interface**. On Linux it needs `bwrap`, `socat` and `rg`, which are present on this host.
- **Fail closed:** when the sandbox is unavailable, the run tool refuses. It never falls back to running unsandboxed.
- **A local backend** runs a command inside the sandbox with explicit grants (read paths, write paths, network off by default or an explicit host list, a timeout). Every execution is a `Run` with the code hash, inputs, outputs and an environment digest. Execution reproduction stays a separate check.
- **Agent tools** are lazy under `compute.*`, following the harness pattern. Granting execution follows the existing compute grant model; read it first. Where that model needs a person, use the confirmation pattern of `packages/harness/src/write-tools.ts`.
- **Tests:** fakes for unit behaviour, plus **one real sandboxed test** on this host. In it, `echo` succeeds; reading a path outside the grants fails; a network request fails with network off. Skip it with a clear message if `bwrap` is missing.
- No remote or HPC backend, and no Jupyter.

## Allowed edit surfaces

packages/compute/**
packages/harness/**
pnpm-lock.yaml
odd/tasks/compute-sandbox.md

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

Implemented #187 against the acceptance criteria read with `gh issue view 187 --repo efirvida/gentle-science`, ADR-0013 decisions 10/13, ARCHITECTURE.md D8/§15.3.1 and ADR-0015. No model calls, credentials, remote backend or Jupyter were used; no commit was made.

### Issue items → evidence

1. **Lazy compute capability:** `packages/harness/extensions/compute.js` registers inactive `compute_execute`; `compute.execute` is discoverable/activated through the existing manifest and capability registry. `compute.test.mjs` proves discovery, activation, no-UI refusal and decline without stored state. Package manifest and TypeScript references connect the existing workspace compute package to harness.
2. **Run provenance:** `packages/compute/src/local.ts` adds `localSpec` and `LocalBackend`, reusing `ComputeService`/`RunStore` for durable intent and terminal outcomes. Records include the exact command/code hash, input hashes, output-file hashes (or explicit capture limitation), logs, exit code and local environment digest. Input bytes are captured after approval. Execution reproduction is not fabricated or changed. Fake tests assert these fields and failed outcomes.
3. **Sandbox adapter, fail closed:** our `Sandbox` interface hides the research-preview API. `RuntimeSandbox` serializes the dependency's global manager, sets explicit deny-by-default policy, uses a fixed child environment, and cleans up in `finally`. Missing dependencies/warnings, unavailable platforms, setup failures and nonzero exits never start an unsandboxed fallback. The real Linux test ran (not skipped): echo succeeded, an ungranted fixture read failed, the same explicitly granted read succeeded, timeout killed a sleeping command, and curl failed with network off. No personal or sensitive file was probed.
4. **Per-run grants:** the existing service additionally checks write paths and host lists without changing legacy boolean-network grants. Harness asks a person to approve each exact command/read/write/host/timeout scope; a dedicated Run store cannot be granted to the command. Tests cover rejected writes, rejected hosts even with network granted, legacy behavior, approved scopes, unavailable sandbox and no execution on rejection.

### RED → GREEN

- Before implementation, `node --test packages/compute/local.test.mjs` failed on missing `dist/local.js` (after a successful base build); `node --test packages/harness/extensions/compute.test.mjs` failed on the missing compute extension.
- The confirmation/input test then failed with the pre-confirmation input hash instead of the executed input hash; moving input capture after confirmation made it pass.
- The output-file test failed because no output hash was recorded; output capture made it pass.
- The real test initially exposed that root-deny hid the runtime's seccomp helper; adding only that explicit read-only runtime path made it pass. Curl reports `Proxy CONNECT aborted` on this host; the assertion recognizes this connection failure as well as explicit policy-denial responses, never a missing executable.
- Final focused command: `node --test packages/compute/local.test.mjs packages/harness/extensions/compute.test.mjs` — **10 passed, 0 failed, 0 skipped**.
- Preservation: all existing compute recovery/budget/cancellation/entity tests and harness tests pass. The new explicit-host test also pins the previous boolean-network grant behavior. No existing CLI command/parser was changed, so a sibling-command/base-CLI differential is not applicable.

### Dependency and checks

- The single new third-party dependency is **`@anthropic-ai/sandbox-runtime@0.0.81`**, exactly pinned in compute, latest resolved from the registry during this task; **Apache-2.0** per its installed package metadata. Added with `pnpm --filter @gentle-science/compute add --save-exact @anthropic-ai/sandbox-runtime@latest`. The other dependency addition is only the internal `@gentle-science/compute: workspace:*` harness link; no other external dependency was added/upgraded. Lockfile additions are the runtime, its transitive dependencies and that internal link.
- `node_modules/.bin/tsc --build` — passed.
- `node --test packages/compute/dist/*.test.js packages/compute/local.test.mjs packages/harness/dist/*.test.js packages/harness/extensions/*.test.mjs` — **314 passed, 0 failed, 0 skipped**.
- `node_modules/.bin/biome check .` — passed at the required existing baseline: **4 warnings, 2 infos**, no errors. No unrelated baseline findings were edited.

### Limits / remaining open

The local implementation supports Linux only; other platforms refuse. Read/write declarations currently accept existing regular files up to 64 MiB, not directories or creation of new output paths. The fixed read-only toolchain baseline is disclosed in the confirmation and harness README. The digest captures host/runtime metadata, shell bytes and the fixed child environment; it is not a managed-environment lockfile or a complete scientific dependency snapshot. Local commands are synchronous and timeout-bounded, with 1 MiB logs; no background-resume or in-flight cancellation tool is added. Runs use the existing readable store and are not automatically promoted into the ledger. Other Pi tools and code-delegation subprocesses are not overridden by this unit. Concurrent external filesystem writers remain unsupported. Explicit-host network allowances are covered with fakes; no successful live external request was authorized or attempted. These limits are documented without claiming execution reproduction or global Pi isolation.
