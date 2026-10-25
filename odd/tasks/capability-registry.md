# Capability registry with lazy exposure (#28)
Objective: capabilities are discovered from manifests and exposed through `capability_search` and `capability_describe`; the model sees namespaces at startup and a capability's tool only after describing it.
Branch: `feat/harness-capability-registry` from `77384f0`.

## What can be observed without a model or credentials

Checked in the dev container with Pi 1.4.0 (`--mode rpc`, no model configured, a probe extension calling `pi.getAllTools()` / `pi.getActiveTools()` on `session_start`):

| #28 criterion | Observable without a model? |
| --- | --- |
| Namespaces visible at startup; capabilities materialise on demand | **Yes**: the active tool set after startup and after a `capability_describe` call, through the registered tool and `pi.setActiveTools`. |
| `capability_describe` returns the manifest and the parameter schema | **Yes**: the tool is a plain function over the registry; called directly in tests and through Pi's `ToolDefinition.execute`. |
| Measured: system-prompt token cost is O(namespaces), not O(capabilities) | **Partly.** The declared tool payload (`JSON.stringify` of name, description, parameters of every active tool) is measurable in bytes, and its growth with N registered capabilities can be shown. **Tokens and the real system prompt are not**: they need a model/tokenizer. Recorded as not measured in tokens. |
| A model chooses to call `capability_describe` | **No.** Needs a model. |

## Specs

- **S1 — Registry.** `CapabilityRegistry` in `packages/harness/src/registry.ts`: `register(entry)` validates the manifest with `validateCapability` and rejects a duplicate id; `namespaces()` lists namespaces that have at least one capability; `search({query?, namespace?})` returns summaries (`capability`, `namespace`, `kind`, `description`); `describe(id)` returns the manifest.
- **S2 — Manifests.** The two existing evidence tools get manifests (`evidence.extract_claims`, `evidence.verify_locator`) and a capability-to-tool-name mapping, kept in `packages/harness/src/manifests.ts`.
- **S3 — Lazy exposure.** A Pi extension `extensions/capabilities.js` registers `capability_search` and `capability_describe`. The evidence tools register with `defaultActive: false`. `capability_describe` returns manifest, parameter schema (read from `pi.getAllTools()`) and activates the capability's tool via `pi.setActiveTools`.
- **S4 — Cost shape.** A test registers N synthetic capabilities and shows the active declared payload is constant in N until a capability is described, then grows by that one tool only.

## Tasks

- **T1–T3** | S1–S4 | test-first | done in one unit (the pieces do not work apart)

## Log

- **L1 — RED**, in the container, `cd packages/harness && pnpm test` with only the tests present:
  ```text
  src/exposure.test.ts(4,15): error TS2305: Module '"./index.js"' has no exported member 'CapabilityEntry'.
  src/registry.test.ts(4,10): error TS2305: Module '"./index.js"' has no exported member 'CapabilityRegistry'.
  [ELIFECYCLE] Test failed.
  ```
- **L2 — a test failed for a test bug** (GREEN pass 1): the declared-payload growth assertion was off by 2 because `one` stringified an array (`[]`) instead of the element. Fixed in the test, not the code: `1229 !== 1231`.
- **L3 — GREEN**, container: harness 64/64 (core 121, ledger 170, compute 13, library 209, writing 36, cli 19); `pnpm typecheck` clean; `pnpm lint` 4 warnings and 2 infos (baseline).
- **L4 — Observed on real Pi 1.4.0** (`--mode rpc`, no model, probe extension on `session_start`): `capability_search` 428 B and `capability_describe` 321 B active; `evidence_extract_claims` (1343 B) and `evidence_verify_locator` (1419 B) registered, **inactive**. Declared bytes for the two evidence tools drop from 2762 to 749, and the 749 stays constant as capabilities are added (S4 shows this with 4, 20 and 200 synthetic ones).

## Not observed

- System-prompt cost in **tokens**: needs a model or a tokenizer. Bytes of the declared tool payload are the proxy.
- That a model calls `capability_describe` and then the activated tool. In the real host only registration and the initial active set were observed; the activation after describe is tested against a fake host that implements `setActiveTools` as Pi's type documents ("Set the active tools by name"), not against Pi itself, because `ToolInfo` exposes no `execute`.
- Whether Pi applies a mid-turn `setActiveTools` to the next request. The tool description says "from the next turn" on that reading of the type documentation.
