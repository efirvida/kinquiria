# ADR-0074 — Discover is one box to search and one list to decide

**Date:** 2026-12-23
**Status:** Accepted (2026-12-23: the owner asked the agent for the first proposal and approved it).
**Implementation:** built (`packages/workbench-app/src/renderer/views/discover/`, `discover.*.spec.ts`), except decision 7: nothing watches a saved search yet, so its tick is not drawn. Mockup: [discover-search.html](../design/mockups/discover-search.html); a new search is `discover-search.html#start`.
**Supersedes:** the layout of the discovery modes in [ADR-0013](0013-desktop-workbench.md) decision 9, and `discover.html` and `discover-citations.html`
**Related:** [ADR-0008](0008-external-discovery-connector.md), [ADR-0010](0010-acquisition-and-enrichment.md), [ADR-0020](0020-watching-the-literature-and-retractions.md), [ADR-0047](0047-discovery-and-indexing-after-claude-science.md)

## Context

Discover has four modes with a page each, and the form stays above the results. A saved search can be opened but not saved from the screen. The owner asked for a way to save *results*. Every search already keeps its results and judgments in the project (`discover-store.ts`); no screen says so.

## Decision

1. **One question, "What do you want to find?", and three ways to start:** *A question*, *Works I have*, *Build a search*, in this order: the agent first, then from references, and last the most advanced, by hand (owner, 2026-12-23). *Citations* and *From sources* become one: works that cite them, works they cite, or both.
2. **Years, sources and limits are one line** that opens; in *Build a search* it is open from the start.
   **An expert builds the search by hand, with no agent** (owner, 2026-12-23: the first version had lost this). *Build a search* has:
   - rows of alternatives joined by *and* or *or*, and a row to leave out;
   - for each term, where it is searched (title and abstract, title, abstract, author);
   - the same search as text, folded under *Write it as text*, where it can be written, edited or pasted; when it is too nested for rows it runs as written;
   - the person's vocabulary beside it: themes as a tree, preferred terms with their variants, and keywords, of this project or of all libraries. What is ticked enters as one concept (*or*), as one concept each (*and*), or is left out. A theme searches its keywords and those of the themes below it, and any word of a theme or term can be unticked;
   - before searching, which sources cannot run this search, and why.

   *Search literature with it* in a theme, a keyword or a selection of keywords opens the builder with them already in it. The searches the agent wrote open in the same builder, from *See and edit the searches* under the title of the results.
3. **After a search the form goes away.** The question becomes the title, and the list takes the page.
4. **The list is for deciding.** Each work has one state: relevant, unclear, not assessed or not relevant. The mark says whether the agent suggested it or the person decided. R, U and N decide from the keyboard.
5. **One main action:** *Add N relevant to library…*. It counts only works that are not in the library, and lists them before adding.
6. **Every search is kept,** with its results and judgments, under *Your last searches*. *Save* gives it a name and a row in the side panel.
7. **Watching is a tick in *Save*:** look for new works every week, while the application is open (ADR-0020). New works appear in the same list, marked as new.
8. **What is missing is said beside the count:** what each source has, how many were read and kept, which did not answer, and works left out because their DOI does not exist.

What the records protect stays: the agent only suggests, nothing enters the library by itself, and an empty or partial answer is never shown as "nothing exists".

## Alternatives

- **Keep four modes and only restyle them.** Rejected: a person has to know how the search works before starting.
- **Only the agent.** Rejected: Discover must work with no model, and an expert needs the query.

## Consequences

- *Positive:* no method of the server is dropped; most of the change is in the view.
- *Negative:* the builder shows more controls than the other two ways; it is for who asks for it. The two mockups and their tests are replaced. Watching still has to be built.
- **Crossref** has no *or*: a search that is at most six simple ones is asked in that many requests; any other, and any with *not*, is not asked, and the page says so.
- **Open:** how long unnamed searches are kept.

## Amendment (2026-12-23): two things that the mockup does not draw

Building the page showed two functions of the former one with no place. They fold into the new page, since simplifying must not take away what an expert uses (owner, 2026-12-23):

- *Works that are not listed*, a closed line under the table of sources: which works were left out and why (their DOI does not exist).
- *Ask the agent to assess them…* in the *…* menu, only for a list found from works, which nobody has assessed.

## Note 2026-12-24: watching is built

Decision 7 is built, with the state `#new` of `discover-search.html`, an agent draft: new works have a mark and a *New* filter in the same list. *Save* on a search that is saved already changes its name or its week instead of saving another. See the note of [ADR-0020](0020-watching-the-literature-and-retractions.md).
