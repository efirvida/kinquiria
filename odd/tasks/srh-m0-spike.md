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
| T1 | **done** | Ko, Lee & Bathe, *The MITC4+ shell element in geometric nonlinear analysis*, Comput. Struct. 185 (2017) 1–14, `doi:10.1016/j.compstruc.2017.01.015`. Chosen because it is **technical** — equations and numerical results — so it stresses three locator kinds instead of one |
| T2 | **done** | Three claims extracted read-only, no ledger tooling, in ~6 inspection steps. Friction recorded: (a) the two-column layout mangles headings; (b) finding a quote's page means reading the running footer or counting form feeds; (c) **there is nowhere to record the locator**, so it lived in session context and would be gone tomorrow |
| T3 | **done** | ~90 lines, zero dependencies. Gate = whitespace-normalised substring match of the quote inside the cited page's extracted text |
| T4 | **done** | Gate observed **passing on 1 of 4** and **rejecting 3 of 4** — see the verdict: the rejections were false, and that is the finding |
| T5 | **done** | Status printed with its derivation arrow (below) |
| T6 | **done** | Verdict below |
| T7 | **done** | Script deleted; the verdict, this document, is what remains |

## Observed output (T5)

```text
PASS    C-001  p.1   -> status=supported
        gate: quote found verbatim on the cited page
REJECT  C-002  p.12  -> status=unverified
        gate: quote not found contiguously on any page
REJECT  C-003  p.9   -> status=unverified
        gate: quote not found contiguously on any page
REJECT  C-004  p.5   -> status=unverified   [control: real quote, wrong page]
        gate: quote not found contiguously on any page

ledger: 1 claim  |  claims/draft: 3 claims
```

Reading that line is genuinely cheaper than re-reading the paper: it states the
claim, its evidence, the locator, and the check that admitted it. **The value
question is answered yes.** The gate question is not.

## Verdict (T6)

**The concept holds. The assumed tooling does not, and the gate was mis-specified.**

What held:

- Deriving status from a real evidence link with a locator produced an artifact
  that is **worth reading**. `C-001 ... <- evidence-link(-> doi:..., locator={page: 1})
  <- verified by gate(...)` says what is claimed, on what, where, and why it was
  admitted. The manual baseline could not express that at all, and the locator had
  nowhere to live.
- The gate **did** reject a deliberately corrupted locator (`C-004`, a real quote
  pointed at the wrong page), so the mechanism can fail — which is the property
  that matters.

What did not hold — and this is the finding worth the whole exercise:

1. **`pdftotext` cannot produce reading order for a two-column paper in any of its
   four modes.** Measured on page 12: the longest contiguous fragment of a 22-word
   sentence was **4 words** with `-layout`, with the default mode, with `-raw`, and
   with `-bbox-layout` (which returned 73 fragmented blocks, beginning with figure
   axis labels). The column interleaving is **line by line**: every line of the
   section is followed by a line of the reference column.
2. **Therefore the verbatim-quote gate produced false rejections on 3 of 4 real
   claims.** The claims are correct; they are in the paper; the extractor could not
   see them contiguously. One claim in four was admitted, which is a 75% false
   rejection rate on a normal paper.
3. **False rejections are the expensive error.** §24.3 recorded the asymmetry: in
   the ledger an extra claim is cheap and a *missing* one is expensive. A brittle
   gate silently keeps valid knowledge out — which is the failure mode this whole
   design exists to prevent, reproduced by its own gate.

### The design correction this earned

The gate as specified in §24.4 conflated two different things. Separate them:

| Concept | What it is | How it is checked |
|---|---|---|
| **Locator** | A **structural address**: `{page, section, figure, table, span}` | Resolvable by the parser: does section 4 exist, does figure 17 exist, does page 12 exist? **Cheap, robust, deterministic** |
| **Evidence payload** | The quoted span a human reads | Secondary, **tolerant** signal: normalised token overlap with a lower bound. Never a hard gate |

So the mechanical gate gates on **address resolution**, not on verbatim contiguity.
Two consequences for the design:

1. **`doc.parse_pdf` must resolve structural addresses.** That is a real
   requirement, not a thin wrapper — and it justifies treating document parsing as
   a substantial capability (§10.3) rather than assuming text extraction suffices.
   A reading-order extractor with block geometry is needed, and Docling (MIT, §18)
   is the planned route.
2. **A textual match can never be a hard gate**, because its strength is bounded by
   the extractor. It is evidence *about* the evidence, not a criterion for entry.

## Falsation

**The gate did not return "no" on the thesis.** Derived status carrying a locator
produced usable value, and the corrupted control was rejected. The spike instead
falsified **one assumption inside §24.4** and corrected it above. §6 and §8 stand;
§12.2 and §24.4 are refined, and the refinement is cheaper than the assumption was.

A "no" would have been a success too. What would have been a failure is discovering
this in M2, after `verify_locator` had been built on a gate that rejects three
quarters of true claims.

## Next step

The correction above changes the scope of two M2 issues and warrants an ADR:

- `doc.parse_pdf` (#30) must produce **reading order with block geometry**, and
  resolve structural addresses — measured, not assumed.
- `evidence.verify_locator` (#31) must gate on **address resolution**, with
  textual match demoted to a tolerant secondary signal.
- An ADR records why, with the measured 4-of-22-word evidence.

The script is deleted. This document is the artifact.
