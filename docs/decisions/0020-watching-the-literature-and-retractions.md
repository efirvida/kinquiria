# ADR-0020 — Watching the literature and retractions: scheduled re-runs that only propose

**Date:** 2026-10-26
**Status:** Proposed (no spike run)
**Implementation:** none. Saved searches exist in Discover; nothing re-runs them, and the `retracted` descriptor is read once.
**Supersedes:** —
**Related:** [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0008](0008-external-discovery-connector.md); [ADR-0010](0010-acquisition-and-enrichment.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [research note](../research/2026-10-competitive-landscape.md)

## Context

Elicit Routines (2026-09), Undermind and Litmaps keep a topic current: they re-run a search, say what is new and, in Elicit's case, update a document. Scite and Zotero flag retracted papers. A recent Nature news analysis estimates that tens of thousands of 2025 publications carry invalid references.

Here the pieces exist and are disconnected:

- Discover has saved searches and runs with per-provider coverage.
- The library keeps `retracted` as a **dated provider claim** and states that it never writes a ledger retraction (`packages/library/src/descriptors.ts`).
- The ledger can retract a source and show what depends on it.

So a retraction published next month changes nothing until a person happens to look, and a saved search is only as fresh as the last click. Constraints:

1. **Absence is not evidence** (ADR-0005). A provider that stops reporting a retraction has not un-retracted the paper.
2. **A provider claim is not a ledger fact.** A retraction flag is a claim by Crossref or OpenAlex. Only a person retracts a source.
3. **The desktop app is not always running.** Scheduling must say what it can and cannot promise.
4. **The agent proposes** (ADR-0014).

## Decision

1. **A watch re-runs a saved search** on a schedule the person chooses, with the same providers and the same query text. The run is recorded like any run, with coverage per provider. A provider that failed is reported as failed, not as "nothing new".

2. **The result is a diff**: new records, records whose descriptors changed, and the providers that did not answer. New records enter as **candidates**, as in ADR-0010. Nothing enters the library by itself.

3. **A retraction watch re-reads the descriptors** of library sources with a DOI, from the providers that expose a retraction or correction signal. A change from not-retracted to retracted, a new correction, or an expression of concern creates a **retraction proposal**: the source, the provider and date of the claim, and the **ledger impact**: claims and manuscript passages that depend on it.

4. **A person decides.** Accepting a proposal retracts the source in the ledger with the provider claim as the reason. Rejecting it records why. Neither is automatic.

5. **Schedule honesty.** The app runs watches when it is open and at start-up for the ones that were due (catch-up). It says so in words, and shows the last successful run per watch. A server-side scheduler is a different decision.

6. **Notifications** use the existing notification centre. A watch with no change produces no notification. A watch with a failed provider does.

7. **Everything reports its denominator**: sources checked, providers answered, providers that could not say.

## Options considered

### Option A — Auto-retract in the ledger when a provider flags a paper

- **Pros:** No delay.
- **Cons:** Providers disagree and make mistakes. It violates the rule that only a person retracts.
- **Rejected because:** constraint 2.

### Option B — Rely on Zotero or Crossref email alerts

- **Pros:** Nothing to build.
- **Cons:** The alert does not know which ledger claims depend on the paper.
- **Rejected because:** the impact view is the point.

### Option C — A cloud scheduler

- **Pros:** Runs while the app is closed.
- **Cons:** A server, accounts, keys held remotely. Against local-first.
- **Rejected because:** of the scope; revisit if catch-up proves too weak.

### Option D — An agent that "keeps the summary up to date" like Routines

- **Pros:** Convenient.
- **Cons:** Rewrites documents without a person; breaks the proposal rule.
- **Rejected because:** the watch proposes candidates and retractions; updating a manuscript stays a proposal.

## Consequences

### Positive

- A retraction reaches the claims that depend on it without a manual search.
- Saved searches become useful over months.
- Coverage failures are visible instead of looking like quiet periods.

### Negative

- Re-reading descriptors costs API calls; rate limits need a budget and a per-provider back-off.
- Retraction signals differ by provider and were noted as unverified in the adapters ("absence is not false"). The watch can miss a retraction.
- Catch-up scheduling can surprise a person who opens the app after weeks, with many candidates. A cap and an "older than N days" grouping are needed.
- Another thing that can fail silently if the status line is not kept honest.

### Neutral

- Does not decide relevance. That stays with #152.

## Compliance

- **ADR-0005:** absence of a flag is not evidence.
- **ADR-0008/0010:** the same providers, the same candidate path.
- **ADR-0014:** proposals, bound to revisions.
- **Reconsider if:** a trial on the owner's real library shows retraction signals are mostly missing from the providers used, or that catch-up on opening produces more noise than a person will review.
