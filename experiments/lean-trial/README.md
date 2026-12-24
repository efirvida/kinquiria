# Trial of Lean, 2026-12-24 (ADR-0085)

Lean 4.37.1 and Mathlib v4.37.1 on the owner's computer (8 cores, 23 GB), beside other work. The owner had no derivation to give and asked for problems from Lean's own site.

| File | What it is | Result |
|---|---|---|
| `Primes.lean` | There are infinitely many primes, as on [Lean's front page](https://lean-lang.org/) | Checked in 1.5 s, without Mathlib |
| `Trial/Banach.lean` | Banach–Steinhaus, the "challenging exercise" of [Mathematics in Lean, 12.2](https://leanprover-community.github.io/mathematics_in_lean/C12_Differential_Calculus.html), its gaps filled by the agent | Accepted at the first try, 8 s |
| `Trial/Miner.lean` | Applied, from textbooks: the equivalent stress of a load spectrum with Miner's rule and a Basquin line | Accepted at the second try (a module was not imported), 3 s |
| `Trial/Traps.lean`, `rests_on_gap` | A proof without `sorry` that uses a lemma with one | Compiles; `#print axioms` shows `sorryAx` |
| `Trial/Traps.lean`, `plain_mean_is_wrong` | That the plain mean of the stresses is not the equivalent one | Proved with a counterexample |

Measured: 11 GB on disk (7.7 the project with Mathlib, 3.4 Lean) and 4 minutes to install. With `server.py`, a plain client of the language server: 7.5 s to open and check `Miner.lean`, 1.1 s after an edit, 0.02 s for the goals at the cursor. About 0.4 GB of memory of its own, and up to 2.4 GB more of Mathlib's files mapped, which the system can take back.

Run: `lake update && lake build`, then `python3 server.py <absolute path of this folder> Trial/Miner.lean 32 2`.

**What it does not show.** The statements were written by the same agent that proved them, and nobody else has read them. The three are well-known mathematics. Nothing here says how a new derivation of a real paper would go, or one with derivatives, integrals or tensors.
