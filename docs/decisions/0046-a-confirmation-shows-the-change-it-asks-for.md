# ADR-0046 — A confirmation shows the change it asks for

**Date:** 2026-11-01
**Status:** Proposed (mockup only; the card in the app still carries plain text)
**Implementation:** `docs/design/mockups/agent.html` (the confirmation card with a diff). Parity rows in `tests/ui/parity-allowlist.json` are **pending**: the app build fails on this branch for unrelated work in progress, so the parity gate cannot run and this is not "done" under `AGENTS.md` §2.
**Supersedes:** —
**Related:** [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md); [ADR-0013](0013-desktop-workbench.md); [`docs/design/identity.md`](../design/identity.md) (the cell context menu's "Ask the agent ▸ …" and the proposal path); [`odd/tasks/agent-notebook-tools.md`](../../odd/tasks/agent-notebook-tools.md) (S5)

## Context

A person approves an agent's change through one card. Today that card is a title, a note and a
`message: string`: `ConfirmUi` is `(title, message) => Promise<boolean>`
(`packages/harness/src/write-tools.ts`), the driver carries `{kind:"confirm", title, message}`
(`packages/driver/src/types.ts`), the protocol validates it (`methods.ts`), and `DialogCard.tsx` renders it
as one paragraph. The workbench already renders a real diff **elsewhere** — `Proposals.tsx` draws
`<div class="diff">` for manuscript proposals — so the same person approves a manuscript change with a diff
and an agent's file change with prose.

The owner approved drawing the diff in the confirmation card, in `agent.html`, before any protocol change.

## Decision

Draw one additional inline confirmation in `agent.html` that asks for a **file change** and shows the change
itself, reusing the existing `.diff` idiom from `mockup.css` (`ctx`, `gutter`, `del.tc` / `ins.tc` with
`by-agent`) rather than inventing a second diff style. The existing import-confirmation card is untouched:
it has no diff to show, and removing it would lose the case it covers.

| Region | Element (accessible name) | State drawn |
| --- | --- | --- |
| Confirmation card | Title `Change the run-out criterion in analysis/qc.py?` and its note | Present; the file path and operation are part of the title, so the person reads what is at stake first |
| Confirmation card | Group `The change this confirmation asks for: one line replaced in analysis/qc.py` | Present; the removed line is `del.tc`, the added line is `ins.tc`, both `by-agent` |
| Confirmation card | Note `Unavailable: the confirmation card carries plain text today, so this diff is drawn and not shown. Nothing was written.` | Present; the honest state, in the house's own wording |
| Confirmation card | `Cancel` / `Confirm` | Present and unchanged: the confirmation itself works today; only the diff is missing |

## Alternatives considered

- **Textual before/after inside `message`.** Rejected as the specification: it fits today's contract without
  any change, which is exactly why it would hide the gap instead of naming it. It stays available as a
  fallback, and the note says so.
- **A second diff style for the card.** Rejected: `mockup.css` already defines the tracked-change idiom, and
  two styles for one idea is how a design system rots.
- **Changing the protocol first.** Rejected by the house rule: the mockup is the specification. The protocol
  work is listed below as the follow-up it is.

## Consequences

### Positive

The card that asks for permission now shows the thing being permitted. The gap between "a diff exists in the
manuscript" and "a diff does not exist here" is visible to a reader of the mockup instead of being a
discovery made later in the source.

### Negative

- **Not built.** `DialogRequest` (`packages/driver/src/types.ts`), the schema (`packages/workbench-server/src/methods.ts`),
  `cleanRequest` (`packages/workbench-server/src/agent.ts`), `ConfirmUi` (`packages/harness/src/write-tools.ts`)
  and `DialogCard.tsx` must change together, and every `ConfirmUi` caller with them
  (`compute-tools.ts`, `proposals.ts`, `candidates-tool.ts`, `discover-tools.ts`). Until then the card shows
  plain text and this record's note is the truth in the UI.
- The diff is drawn for a Python file because that is the case the notebook produces today; a diff for a
  generated artifact is out of scope here.
- Sample content (`1e7` → `5e6`) is illustrative and must not be read as a measurement or a recommendation.
