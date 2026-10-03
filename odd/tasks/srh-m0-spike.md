# srh-m0-spike — the thesis spike

Locator: `odd/tasks/srh-m0-spike.md`. Feature branch: `spike/m0-derived-status`.

## Objective

Answer **one** question before any package receives real implementation:

> Does a `Claim.status` derived from a real `EvidenceLink` carrying a locator
> produce value that is actually usable — or is it just bookkeeping that costs
> more than it returns?

This is the exit criterion of milestone **M0** and the gate on the whole design.
It exists because the cheapest way to falsify the central decision (D1/D3,
`ARCHITECTURE.md` §1.3) is a script, and the most expensive way is to build the
ledger first and discover three months later that nobody would ever read it.

## Problem / why

The architecture's load-bearing claim is that a *typed* ledger with locators and
derived status is worth its cost. Everything else — the library tier, the
capability manifest, the five postures, the oracle coverage metric — is
downstream of that claim being true.

The predecessor project's failure was not a wrong abstraction; it was building
the abstraction's *machinery* before validating that the abstraction paid off.
Nine design documents, zero completed milestones. This task is the explicit
antidote: validate the abstraction with the least possible machinery.

## Scope

**In scope**

- One throwaway script. Hard-coded. No packages, no abstraction, no tests.
- One **real** paper that we actually care about (not a toy example).
- Three claims extracted from it, each with a locator: page, section, or figure.
- Mechanical validation of each locator: does the span exist, does the text match,
  does the cited number appear on the cited page.
- Derived status for each claim, printed, with the reason.
- A one-page written verdict.

**Out of scope** (explicitly, so it does not creep)

- No `srh-core`, no `srh-ledger`, no package structure.
- No LLM integration beyond whatever is needed to extract three claims.
- No capability manifest, no provenance events, no index, no database.
- No reuse of any predecessor code.

## Constraints and decisions

- The script is **deleted** when the verdict is written. Its output is the verdict,
  not a module. If the verdict is "yes", the real work starts at M1 with the
  knowledge of what actually mattered.
- The paper must be one we would read anyway. A toy paper proves nothing: the
  question is whether the ledger saves *our* effort.
- If the script starts growing abstractions, that is the signal to stop and
  reconsider, not to refactor.

## Checklist

- [ ] **T1** — Pick the real paper. Record why it is the paper.
- [ ] **T2** — Extract three claims by hand first, without any tooling. Record how
      long it took and what was hard. *(This baseline is what the scripted version
      must beat for the verdict to be "yes".)*
- [ ] **T3** — Write the script: extract those three claims with locators.
- [ ] **T4** — Implement the mechanical locator check and **prove it can fail**:
      deliberately corrupt one locator and confirm it is rejected.
- [ ] **T5** — Derive status for the three claims. Print each with its reason.
- [ ] **T6** — Write the verdict: is reading the output cheaper than trusting
      memory? What surprised us? What would have to change?
- [ ] **T7** — Delete the script; keep the verdict. Close the gate issue.

## Acceptance criteria

- Three claims exist, each with a locator that resolves mechanically.
- At least one locator was **observed to be rejected** after deliberate corruption.
- Each claim shows a status **and the derivation that produced it** — an arrow we
  can point at, not a label.
- A written verdict answers the question, including if the answer is "no".

## Checks

| Check | Method | Observation |
|---|---|---|
| Locator gate can fail | Corrupt one locator deliberately | *(pending)* |
| Locator gate passes on real evidence | Run against the untouched paper | *(pending)* |
| Status derivation is explainable | Read each output line and trace the arrow | *(pending)* |
| The ledger beats the manual baseline | Compare T2 time against T6 reading time | *(pending)* |

## Falsation

**If the verdict is "no" — the ledger costs more than it returns — then
`ARCHITECTURE.md` §6 and §8 are revised before M1 begins.** The design is not
defended because it is written down; it is defended because a real paper produced
a useful result.

A "no" at this gate is a **success** of this task. It is the cheapest possible way
to find out, and finding out late is what killed the predecessor.

## Progress

| Task | State | Evidence |
|---|---|---|
| T1 | pending | — |
| T2 | pending | — |
| T3 | pending | — |
| T4 | pending | — |
| T5 | pending | — |
| T6 | pending | — |
| T7 | pending | — |

## Next step

T1: pick the paper. Then measure the manual baseline (T2) before writing any code,
because after writing code the honest baseline is no longer recoverable.
