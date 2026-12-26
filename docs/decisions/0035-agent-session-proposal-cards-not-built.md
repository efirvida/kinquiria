# ADR-0035 — A code session draws no proposal card: the agent protocol has no proposal item

**Date:** 2026-10-30
**Status:** Accepted (2026-12-10, acceptance review; the rule is in force). History: Proposed (the maintainer's decision, 2026-10-30: build every structure and control the app can have; allow only the data-bearing card below to differ)
**Implementation:** the Agent view (`packages/workbench-app/src/renderer/views/agent`) follows `docs/design/mockups/agent.html`. The parity seed `tests/ui/src/agent-parity.ts` gives it the mockup's code session, "Basquin S–N fit".
**Implementation (2026-12-24):** the proposal item is built and the four allowances are gone. An answer also says where a statement that does not rest on the project comes from: the web, the agent's own knowledge, or not found (`packages/workbench-server/src/origins.ts`, `views/agent/OwnText.tsx`). The agent marks these itself; "the web" is accepted only for a database the session asked.
**Supersedes:** — (it narrows what ADR-0013 decision 4 and ADR-0029 leave unbuilt in the Agent view)
**Related:** [ADR-0013](0013-desktop-workbench.md) decision 4 (the agent's writes are proposals) and decision 17 (the Agent activity); [ADR-0029](0029-grounded-conversation-and-notes-from-answers.md); [ADR-0033](0033-map-and-notebook-agent-proposals-claims-and-backlinks-not-built.md) (the same limit on maps and notebooks)

## Context

`agent.html` draws, at the end of a code session's turn, a proposal card: "Agent proposes · a note for the research side", a level-3 title, a body, the place where accepting would write, and the buttons Accept and Reject. It is the only way a code session reaches the research side.

The agent protocol has no such thing. A session's items are `user_text`, `agent_text`, `tool` and `work`; its dialogs are `confirm`, `select`, `input` and `editor`. A confirm dialog is a question to a person, not a proposal to write a note: drawing one as the card would claim, for every confirmation, that accepting writes a note, which is false.

Load-bearing: the agent's changes are proposals that a person accepts (ADR-0013 decision 4); an interface never invents a proposal it does not have.

## Decision

1. **The card is not drawn.** No server-side proposal concept is added by this decision, and no proposal is made up.
2. **The only allowed differences from the structure of `agent.html` are the four elements of that card whose names carry sample data,** each named in `tests/ui/parity-allowlist.json` with this decision as its reason:
   - the **region** "Fatigue limit for the GFRP laminate not reported in the library";
   - its **level-3 heading**, with the same name;
   - its **Accept** button;
   - its **Reject** button.
3. Everything else on the screen is built as the mockup draws it, and what has no method behind it (grounding, session options, attaching a file, the model and thinking choice of one message) is present and drawn unavailable.

## Consequences

- The Agent screen passes the structural parity gate with exactly the four allowances above, in light and dark.
- When the protocol has a proposal item, the card is wired and the four allowances are removed from the allowlist in the same change.

## Amendment: acceptance review (2026-12-10)

**Accepted.** The sentence "passes the structural parity gate with exactly the four allowances" is true only of this record's own entries. The Agent screen has other entries in `tests/ui/parity-allowlist.json` that belong to [ADR-0059](0059-code-session-grounding-chip-says-not-reported.md) (the grounding chip) and to ADR-0055 (shell chrome). Each entry names its record; this record owns four.

**To build:** the proposal item of the agent protocol, so that the card with Accept and Reject shows a real proposal, and so that a rejected proposal is kept in the record of decisions (ADR-0014 decision 5). When it exists the four entries are removed.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.
