# Agents

Subagent definitions use Markdown with frontmatter (`name`, `description`, `tools`), the format of Pi's example subagent extension and of the Pi Subagents extension. Two are defined in [`agents/`](../agents): `scout` and `verifier`. **Loading them is not yet observed:** Pi 1.4.0 core has no subagents and ignores the `pi.subagents.agents` manifest key; whether the Pi Subagents extension reads it was not checked. The report each returns is validated by `validateScoutReport` and `validateVerifierReport` in `@gentle-science/core`. See the [package README](../README.md).

## Reviewer separation

A verifier receives a bounded brief with research/question identities, subject/input revisions, allowed surfaces, permissions, output contract and review profile—not an unrestricted parent conversation. Record which author rationale or previous judgments were exposed. Blind and exposed review are distinct conditions in the [M0 protocol](../../../odd/tasks/srh-m0-spike.md).

Use separate contexts and, where justified and available, different model families as precautions. Neither identity nor family separation guarantees independence; shared errors remain possible. If separation is unavailable, disclose it rather than invent an independent confirmation.

## Output boundary

Report **locator validity, semantic support, execution reproduction and methodological assessment** separately, using version-bound `pass`, `fail`, `inconclusive`, `not_run` with reasons and limitations. Never produce a global scientific `verified` badge. Retain counterevidence and unresolved disagreement. A new input revision requires reassessment; it does not make the claim false automatically.

Tool lists and frontmatter permissions must be determined for the real bounded task. File/network/secret/resource authorization is required before execution; this planning document grants no tool or compute access. Durable records must remain interpretable outside the originating Pi session.
