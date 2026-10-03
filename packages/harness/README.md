# @gentle-science/harness

The Pi package: orchestrator contract, verification postures, research skills and prompt templates.

## Status

**Integration point reserved; content arrives in M2.** The `pi` manifest in `package.json` exists from the first commit so the surface is versioned, but there is no runtime code here yet.

## What arrives here

| Milestone | Contents |
|---|---|
| **M2** | The epistemic contract prompt, and the `scout` and `verifier` postures |
| **M3** | The `worker` and `critic` postures |
| **M5** | Domain review lenses |

## The five postures

Not job titles — **verification postures**. Delegation is admitted only for one of three reasons: a context budget, a required independence, or genuine parallelism. "The role exists" is not one of them (`ARCHITECTURE.md` §9.2).

| Posture | Charter |
|---|---|
| `scout` | Bounded read-only exploration; returns at most ~2k tokens with `path:line` evidence |
| `worker` | Bounded writing or computation, with a declared edit surface |
| `verifier` | Adversarial, independent context, and a mechanical oracle wherever one exists |
| `writer` | Synthesis that introduces no new claims |
| `critic` | Domain review of rigour — distinct from factual verification |

## Why the code lenses are not reused

`gentle-ai`'s review lens set is a frozen four-element constant, and its trigger heuristics are software-specific — `changedLines`, `hotPathChanged`, `executableChanged` against a 400-line threshold — and they live in code, not in assets. `changedLines` is a correct signal for software and meaningless for a manuscript. So code is reviewed by gentle, with gentle's lenses, and claims are reviewed here, with ours (§7.4.2).
