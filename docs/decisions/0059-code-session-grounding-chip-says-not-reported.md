# ADR-0059 — The code session's grounding chip says "not reported", not "on"

**Date:** 2026-11-03
**Status:** Accepted (2026-11-24, the maintainer approved the audit). History: Proposed (a difference the structural parity gate would list; it needed the maintainer's word, like [ADR-0035](0035-agent-session-proposal-cards-not-built.md)). Evidence: the chip reads "not reported" in `views/agent/SessionView.tsx`; the two allowances are in `tests/ui/parity-allowlist.json`.
**Implementation:** `packages/workbench-app/src/renderer/views/agent/SessionView.tsx` and `SessionPopover.tsx`. The two allowances are in `tests/ui/parity-allowlist.json` (screen `agent`).
**Related:** [ADR-0013](0013-desktop-workbench.md) decision 17 (the code session is grounded in the project); [ADR-0035](0035-agent-session-proposal-cards-not-built.md) decision 3 (what has no method behind it is present and drawn unavailable)

## Context

`agent.html` draws, in the header of a code session, a chip "Grounding · Project knowledge: on" and a popover that lists
six read-only tools. The server does not report which tools ground a session, or whether they are on. The chip's
accessible name carries that state, so a chip that says "on" would state something the app does not know.

## Decision

1. **The chip is drawn, with its popover, and says "not reported" where the mockup says "on".** Its accessible name is
   "Grounding · Project knowledge: not reported". The popover keeps its heading, its note about read-only access, and
   shows the list of tools as unavailable, with the reason in words.
2. **The allowance names one element:** the button "Grounding · Project knowledge: on" (missing) and the button
   "Grounding · Project knowledge: not reported" (extra).

## Consequences

- When the server reports the grounding pack, the chip shows the mockup's words and the two allowances are removed in the same change.
