# Semantic-support procedure — M0-lite round 2 (frozen)

**Frozen:** before any round-2 check output, per the report's proposed revision 2
(`results/report.md`, finding 3) and the ADR-0001 amendment
(`docs/decisions/0001-scoped-versioned-checks.md`). Version: `semantic-support.m0-r2`, v1.
**Applies to:** the `semantic-support` dimension only. It does not decide locator
validity (`decideLocatorValidity`), execution reproduction or methodological assessment.

## Scope rule

1. Read the claim's declared `scope` (ClaimRecord, ADR-0001 amendment). If the claim
   declares one, that is the **only** reading under which you judge every evidence
   relation on this claim. Do not substitute or add readings.
2. If no scope is declared, judge against the plain text of the claim. Do not supply
   a reading silently; if the plain text is ambiguous, the outcome is `inconclusive`
   with a limitation naming the ambiguity.

## Judging an evidence relation

For each link, in this order:

1. **Locate.** Use the locator's structural address and quoted payload as evidence of
   *where* the content is. Do not judge the claim from the quote alone if the check
   record's limitations contradict it.
2. **Determine content.** What does the located content assert?
3. **Compare under the scope.**
   - The content supports the claim under the declared scope → relation `supports`,
     outcome `pass`.
   - The content merely mentions the claim's subject but does not entail it →
     outcome `fail` for a `supports` link (non-entailing citation).
   - The content implies the **opposite** of the claim under the declared scope →
     outcome `fail` for the `supports` link, **and** record a `refutes` link to the
     same locator (or propose one in the review output). A contradiction must not be
     absorbed into a `mentions`-style pass.
   - The content is about something else, or the located portion cannot be resolved →
     outcome `inconclusive`, limitation naming why.
4. **Computed outputs (run artifacts).** Semantic support asks only: does the output
   state the asserted result, at the asserted place, with the asserted units and
   precision? If yes → `pass`, regardless of whether the computation is a good idea.
   Physical plausibility and method validity belong to `methodological-assessment`;
   whether a rerun reproduces belongs to `execution-reproduction`. Never let a
   judgment about the method move the semantic-support outcome, in either direction.
5. **Refutation strictness.** `refutes` requires content that contradicts the claim
   under the declared scope. A different experiment, an unexplained number, a result
   for a different configuration, or a neighboring claim is **not** contradiction:
   record it as an observation in limitations, not as `refutes`.

## Output contract

The reviewer returns, per judged link: link id, outcome (`pass`/`fail`/
`inconclusive`), one-sentence reason under the declared scope, and — when rule 3's
third bullet fired — the proposed `refutes` link. Reasons must cite the declared
scope when one exists.

## Boundaries

- This procedure is for the M0-lite dogfood. It is a hypothesis test, not a
  general scientific method (ADR-0001: a complete record is not a proof of truth).
- Agent-authored claims and scopes are case-design artifacts; the blind reviewer
  must not see expectations, mappings or case-design notes (same blindness rules
  as round 1).
- Scope declarations are written before evidence is judged and are part of the
  frozen case design; they are not adjusted after seeing reviewer outcomes.
