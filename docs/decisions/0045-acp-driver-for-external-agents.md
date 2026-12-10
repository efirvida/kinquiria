# ADR-0045 — An ACP v1 driver for external agents

**Date:** 2026-11-01
**Status:** Accepted (2026-11-24, the owner approved the audit). History: Proposed (implemented: `AcpDriver`, opt-in, not wired to any UI yet); still opt-in and not wired to a UI.
**Implementation:** `packages/driver/src/acp.ts`, `packages/driver/src/acp.test.ts`, `packages/driver/src/acp-agent.fixture.mjs` (a fake agent for tests only)
**Supersedes:** —
**Related:** [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md) (drivers behind an adapter); [ADR-0044](0044-local-python-kernel-for-the-notebook.md); [`docs/research/2026-11-agentic-notebook-landscape.md`](../research/2026-11-agentic-notebook-landscape.md); [`odd/tasks/agent-notebook-tools.md`](../../odd/tasks/agent-notebook-tools.md)

## Context

The driver package speaks two things today: Pi's SDK and a scripted replay. Every other agent would need
its own integration, which is the exact problem the **Agent Client Protocol** exists to remove.

The landscape research established the terms: ACP is JSON-RPC 2.0 over **stdio only**, newline-delimited;
the client spawns the agent as a subprocess; the protocol version is an integer and **1 is stable while 2 is
Draft**; and about fifty agents implement it (Claude Agent, Codex, Gemini CLI, Copilot, Goose, OpenCode,
Cursor, and more). One adapter is the difference between integrating agents and integrating a protocol.

Two properties of ACP decide the design. Capabilities are all optional and **an omission means unsupported**,
so a host declares what it will not do and the agent must not ask. And permission handling is **advisory**:
the spec says an agent *may* ask and a host *may* auto-approve, so any guarantee has to be ours.

## Decision

1. **Target ACP v1 over stdio**, newline-delimited JSON-RPC 2.0. v2 is not implemented: it is Draft, it
   removes `fs/*` and `terminal/*`, and it restructures completion.
2. **Declare `fs` and `terminal` off and implement neither.** `clientCapabilities` carries
   `fs:{readTextFile:false,writeTextFile:false}` and `terminal:false`. Notebook access is not an ACP
   primitive: it will arrive as an MCP server passed in `session/new`, which is also how Jupyter AI v3 does
   it.
3. **Every permission request goes to the person** through the driver's `DialogHandler`, with the tool's
   title, kind, absolute paths and the offered options in the message. `true` selects the first `allow_*`
   option, `false` the first `reject_*`, and no answer is `cancelled`. Nothing is auto-approved from a title
   or a kind. Selection is also not remembered on our side: `allow_always` is the agent's to remember, and
   our policy is per-request.
4. **Map only what the workbench renders.** `agent_message_chunk` → `text`; `tool_call` → `tool_start`;
   `tool_call_update` with `completed`/`failed` → `tool_end`. Every other `session/update` variant is dropped
   deliberately and the list is written where the mapping lives, not left implicit.
5. **`steer` fails with a reason.** ACP has no steering; pretending otherwise would silently drop a person's
   correction.
6. **Abort is cooperative and complete.** `abort()` aborts the turn signal, answers every pending permission
   request as `cancelled` (an unanswered request hangs the agent), and sends `session/cancel`; a cancelled
   turn is not an error.
7. **`dispose()` is idempotent** and closes the subprocess: stdin closed, `SIGTERM`, `SIGKILL` after a
   grace. A later call throws `Driver is disposed`, as the other drivers do.

## Alternatives considered

- **ACP v2.** Rejected for now: Draft, and it deletes the very capabilities we refuse to implement, so
  targeting it buys nothing today.
- **The official TypeScript SDK (`@agentclientprotocol/sdk`, Apache-2.0).** Not adopted in this slice. The
  codec we need is about a hundred lines, the implemented subset stays visible, and it avoids a new runtime
  dependency in the package that boots the app. The SDK is the **named replacement** for that codec if the
  protocol surface grows; the decision is reversible and recorded here rather than rediscovered later.
- **One driver per agent.** Rejected: exactly what ACP removes.
- **Implementing `fs`/`terminal` because agents ask for them.** Rejected: `fs/*` writes would bypass the
  proposal-and-confirm path, and `terminal/*` would be a second unsandboxed execution path beside ADR-0044.

## Consequences

### Positive

Any ACP agent can drive the workbench through one adapter, and the option is invisible until a UI wires it.
The protocol's own tests are the fake agent's seven scenarios: happy path, permission granted/rejected/
undecided, tool call mapping, cancel, wrong version, unknown session, silence.

### Negative

- The codec is ours to maintain, and ACP is still moving. Mitigated by the small surface and by the SDK
  being the documented replacement.
- An external agent gets our **conversation** but not our **notebook tools** until the MCP server exists, so
  it can talk and call its own tools, not edit cells.
- Permission handling is only as good as the person's reading: the card shows text, not a diff (ADR-0043's
  consequence, unchanged here).
- Nothing is wired: no setting, no picker, no UI. Wiring it is a separate change with its own review.

## Corrections (2026-12-10)

Found by the audit of this date against the code and the later records. The text above is kept as history.

- ADR-0066 listed external agents over ACP as waiting; since its amendment of 2026-12-10 the wiring to the interface is built before the release. Today the driver is in `packages/driver`, opt-in and wired to no interface.
