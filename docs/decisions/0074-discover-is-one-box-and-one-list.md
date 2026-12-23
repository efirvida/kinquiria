# ADR-0074 — Discover is one box to search and one list to decide

**Date:** 2026-12-23
**Status:** Proposed. The owner had reserved this redesign and on 2026-12-23 asked the agent for the first proposal.
**Implementation:** none. Mockup: [discover-search.html](../design/mockups/discover-search.html); a new search is `discover-search.html#start`.
**Supersedes:** if accepted, the layout of the discovery modes in [ADR-0013](0013-desktop-workbench.md) decision 9, and `discover.html` and `discover-citations.html`
**Related:** [ADR-0008](0008-external-discovery-connector.md), [ADR-0010](0010-acquisition-and-enrichment.md), [ADR-0020](0020-watching-the-literature-and-retractions.md), [ADR-0047](0047-discovery-and-indexing-after-claude-science.md)

## Context

Discover has four modes with a page each, and the form stays above the results. A saved search can be opened but not saved from the screen. The owner asked for a way to save *results*. Every search already keeps its results and judgments in the project (`discover-store.ts`); no screen says so.

## Decision

1. **One question, "What do you want to find?", and three ways to start:** *A question*, *Words*, *Works I have*. *Citations* and *From sources* become one: works that cite them, works they cite, or both.
2. **Years, sources and limits are one line** that opens. The typed query is under *See and edit the queries*.
3. **After a search the form goes away.** The question becomes the title, and the list takes the page.
4. **The list is for deciding.** Each work has one state: relevant, unclear, not assessed or not relevant. The mark says whether the agent suggested it or the person decided. R, U and N decide from the keyboard.
5. **One main action:** *Add N relevant to library…*. It counts only works that are not in the library, and lists them before adding.
6. **Every search is kept,** with its results and judgments, under *Your last searches*. *Save* gives it a name and a row in the side panel.
7. **Watching is a tick in *Save*:** look for new works every week, while the application is open (ADR-0020). New works appear in the same list, marked as new.
8. **What is missing is said beside the count:** which sources did not answer, and works left out because their DOI does not exist.

What the records protect stays: the agent only suggests, nothing enters the library by itself, and an empty or partial answer is never shown as "nothing exists".

## Alternatives

- **Keep four modes and only restyle them.** Rejected: a person has to know how the search works before starting.
- **Only the agent.** Rejected: Discover must work with no model, and an expert needs the query.

## Consequences

- *Positive:* no method of the server is dropped; most of the change is in the view.
- *Negative:* an expert reaches the query builder with one more click. The two mockups and their tests are replaced. Watching still has to be built.
- **Open:** how long unnamed searches are kept.
