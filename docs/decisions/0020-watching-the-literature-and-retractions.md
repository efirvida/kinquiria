# ADR-0020 — Watching the literature and retractions: scheduled re-runs that only propose

**Date:** 2026-10-26
**Status:** Accepted (intent, 2026-12-10, acceptance review; built in part on 2026-12-24, see the note at the end). History: Proposed (no spike run)
**Implementation:** built (2026-12-30): retraction checks the person starts and that run again every month, and saved searches looked at every week for what is new and what changed. See the notes at the end.
**Supersedes:** —
**Related:** [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0008](0008-external-discovery-connector.md); [ADR-0010](0010-acquisition-and-enrichment.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md)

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
- **Reconsider if:** a trial on the maintainer's real library shows retraction signals are mostly missing from the providers used, or that catch-up on opening produces more noise than a person will review.

## Amendment: acceptance review (2026-12-10)

**Accepted as intent.** ADR-0066 listed it as waiting; it is now built before the release. `retractSource` exists in the ledger; nothing proposes a retraction.

**Changes to the decision, to build:**
1. Each source keeps "retraction last checked: date, provider". A source that was never checked, or that a provider no longer returns, reads "not checked", never "not retracted".
2. What arrives when a project opens after a long time is grouped by saved search with a count, and is admitted only by the person. Nothing enters the library by itself.
3. A retraction proposal lists the claims and the manuscript passages that rest on the source before the person decides.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Note 2026-12-24: what is built

- **Retractions.** *Retractions* is a step of *Complete this library*, which the person starts. It asks Crossref and OpenAlex about every reference with a DOI and records each answer with its date (`library/retraction-checks`). A reference that no source knows reads "not checked", and a source that stops reporting has not taken its report back. A report waits in *For you* and in the dock of the reference, with the claims, passages and notes that rest on it; the answer is recorded (`library/retraction-decisions`) and, when accepted, retracts the source in the ledger of the project.
- **Saved searches.** The tick in *Save* (ADR-0074 decision 7) runs a search every week while the application is open, and at start-up when it was due. A work is new when no earlier run had it, and only against sources that had answered before. New works wait in *For you*, one row for each search, and are marked in the list. A look where some source did not answer is said and tried again the next day; it is never read as "nothing new".

Not built, or not decided here:

- No schedule for the retraction check: no record gives one.
- A correction or an expression of concern (decision 3) makes no proposal yet: only a retraction does.
- Records whose descriptors changed (decision 2) are not part of what is new.
- No answer with a retraction was ever recorded from the live services: the tests use invented ones, and the shape of Crossref's `updated-by` is to be checked live.

## Note 2026-12-26: corrections, expressions of concern, and where a mark is seen

- **What a journal publishes about a work, short of taking it back, is kept with the same check**: corrections (also errata, corrigenda, addenda and clarifications), expressions of concern, and the retraction of a part. Only Crossref says it. The types are written by hand by publishers ("Erratum", "expression-of-concern"), and are read whatever their case and hyphens. A work its journal *withdrew* or *removed* is reported as a retraction, and waits for the person.
- **None of them asks for a decision.** An expression of concern, or a partial retraction, marks the reference wherever a retraction would. A correction makes no mark, since many good works have one: it stands in the details of the reference, with its date and a link to the notice.
- **The check before submitting lists both** for each work the manuscript cites, so that a number that was corrected is read again.
- **The mark is seen where the work is used**: in the library, in the manuscript, on the card of a map, and in the list of what an answer cites. An old answer shows the mark of today.
- **Checked live on 2026-12-26** with four works: a retraction with an earlier correction, a work with two expressions of concern, a corrected one and a withdrawn one. The shape of `updated-by` is the one the code expects; OpenAlex did not report the withdrawn work.

Of the list above, the schedule and the records whose descriptors changed are still not built.

## Note 2026-12-30: works whose details changed

- **A saved search also says which works changed** since the run before: the title, the year, where it was published, or a retraction. The number of citations and the abstract are not compared: they change often, and nobody has to act on it.
- **A source is only compared with itself**: the same source, the same record of it, and the same way of reading its answer. Two sources that describe a work differently have changed nothing, and a value that a source stops giving was not taken back (constraint 1). Other capitals or stops are not another title.
- **The same record of a source is the same work though its DOI changed**: a preprint that a journal published keeps its row, its decision and its history, and the DOI it had is kept as a former one. The versions of an arXiv work are one work. The journal reference that arXiv gives is not read yet.
- **What was there before is kept and shown** in the details of the work, with the source that says it and since when. The first entry stays as it came.
- **A work that is in a library counts here**, though it never counts as new. Its reference is not changed: what the library says is the person's.
- They wait in *For you* on the same row as the new works, and are no news once the list was opened.

A source gives what it says of a work only when a search asks it, so a change is seen when a search that is watched finds the work again. The schedule of the retraction check is still not built (it is since the next note).

## Note 2026-12-30: the check runs by itself every month

- **Each reference with a DOI is asked about again when a month has passed** since anybody asked, while the application is open. A retraction comes years after the publication and takes the sources weeks to report, so asking more often says nothing more.
- **At most 200 references each hour**, kept as one record, so a large library neither fills the project nor presses the sources.
- **It says nothing when it finds nothing.** A report waits in *For you* as before, and only the person decides. It is listed while it runs and can be stopped; then it rests for a day.
- **When three in a row get no answer it stops.** Those rest for a day, and nothing is recorded about them: "last checked" stays the day when somebody answered.
- **A person can turn it off**: *Check for retractions every month*, in Settings, Library and sources, for all the projects or for one. It is on, for the reason of ADR-0010 decision 2: only the DOI is sent.

## Measured on 2026-12-27 and 28: how often the databases report a retraction

Two questions: does a source that is asked about a retracted work say so, and how many reports does a library of real size give.

**Works known to be retracted.** 654 works with a DOI that PubMed marks as retracted, and 393 ordinary works.

| Source | Reported of 654 | Reported of the 393 ordinary |
| --- | --- | --- |
| OpenAlex | 653 | 0 |
| Crossref, by its notices | 614 | 0 |
| Crossref, by its notices or the title of the work | 627 | 0 |

Crossref often has no notice for a work whose own title says "RETRACTED:". Reading the title as well recovered 13 of the 40 that were missed.

**Libraries of real size.** The records of two published reviews, screened in full by their authors.

| Library | Works | With a DOI | Held by OpenAlex | Held by Crossref | Retracted | Other notices |
| --- | --- | --- | --- | --- | --- | --- |
| Viguié 2020 | 6,684 | 5,277 | 5,195 | 5,067 | 2 | 35: errata 17, corrections 17, addendum 1 |
| Wassenaar 2017 | 7,744 | 6,204 | 6,130 | 6,079 | 3 | 18: errata 8, corrections 6, expressions of concern 3, withdrawal 1 |

Both sources reported each of the 5 retractions. PubMed confirms the 3 of Wassenaar; it does not hold the 2 of Viguié.

**What follows.**

- The two sources are enough, and asking both is worth it: neither has all.
- Proposals will be few, about one for every 2,300 works with a DOI. They do not become noise.
- **One work in five has no DOI and is not checked.** The application says "not checked" for them, and the person should not read it as "not retracted".

**Limits.** The 654 come from PubMed, so other fields can be covered worse. A retraction that neither source nor PubMed has would not be seen here.
