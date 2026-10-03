# Agents

Subagent definitions, as Markdown with frontmatter — the convention proven independently by both [gentle-shell](https://github.com/efirvida/gentle-shell) (`assets/agents/*.md`) and Feynman (`.feynman/agents/*.md`).

Populated from **M2**. See the package [`README.md`](../README.md) for the posture table and the delegation admission rule.

Frontmatter fields to use, matching the established convention:

```yaml
---
name: verifier
description: Adversarial verification of a claim against its evidence, with an independent context.
tools: read, bash, grep, find, ls, write, evidence_verify_locator
thinking: high
defaultProgress: true
---
```

Two rules that are easy to get wrong:

1. **`verifier` must not share the author's context**, and for high-stakes claims must not share its model family. If no alternative model is available the system degrades honestly, recording `verification_degraded` — a claim never silently reaches `verified` on a degraded check (`ARCHITECTURE.md` §17.4).
2. **A posture receives a bounded brief**, never the parent's conversation: the research id, the relevant questions verbatim, the allowed edit surfaces, the output contracts, and the content hashes of its inputs (§9.3).
