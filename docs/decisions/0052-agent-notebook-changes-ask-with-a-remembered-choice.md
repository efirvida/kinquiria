# ADR-0052 — The agent's notebook edits and runs ask, and the person can make the answer stick

**Date:** 2026-11-02
**Status:** Accepted (owner's decision; mockup approved 2026-11-02)
**Implementation (2026-12-24):** built. Edits and runs of a notebook or a script ask, with "Next time"; Settings lists what was remembered and forgets it. The same choice is offered for a command (this session) and for a site (this session or this project).
**Supersedes:** —
**Related:** [ADR-0046](0046-a-confirmation-shows-the-change-it-asks-for.md) (the confirmation shows the change); [ADR-0051](0051-a-notebook-is-saved-by-hand-or-by-each-run.md); [research note](../research/2026-11-claude-science-notebook-execution.md) §2 (Claude Science asks per call and shows the code)

## Context

The agent can edit a notebook cell and run one through its tools, and nothing asks the person first. Claude
Science asks before every local execution and shows the code. Asked how ours should behave, the owner chose a
dialog with a checkbox: the person decides whether to be asked every time or to let it proceed without asking.

## Decision

1. **An agent edit or run of a notebook cell asks first,** with a confirmation that shows what it asks for:
   the cell's change for an edit, the cell's code for a run (ADR-0046).
2. **The confirmation has a checkbox to remember the answer.** Left unchecked, the next one asks again. Checked
   with an approval, later ones of the same kind proceed without asking.
3. **The person chooses the scope of what is remembered,** in the same confirmation: this notebook, this
   project, or everywhere ("eso también debería ser elección del usuario", 2026-11-02). Edits and runs are
   remembered separately: approving runs does not approve edits.
4. **A remembered choice can be undone** by the person. Where it is shown and undone needs the mockup.
5. **Reading a notebook never asks.**
6. **A remembered choice also applies when nobody is present** (owner, 2026-11-02: "sí"). The person already said
   not to be asked; with no one to ask, a call that matches a remembered choice proceeds, and any other call refuses.

## Mockup

Approved by the owner on 2026-11-02 ("está bastante bien, y la aceptamos"):
`docs/design/mockups/notebook-agent-confirm.html` (the run and edit confirmations in the notebook's Agent dock,
with "Don't ask again" and the scope choice) and the section "Remembered notebook permissions" in
`settings-tools.html` (Settings › Tools and packages), each row with Forget. Every control is drawn unavailable
until it is built; the parity allowlist rows are added when the view is built.
