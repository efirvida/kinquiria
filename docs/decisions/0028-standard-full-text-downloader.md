# ADR-0028 — Full texts are found through the article's own pages by published standards, with a browser renderer only for pages that need one

**Date:** 2026-10-27
**Status:** Accepted (intent; maintainer, 2026-10-27)
**Implementation (2026-10-27):** decisions 1, 2, 4, 5 and 6 built. `packages/discovery/src/landing.ts` reads landing pages; `acquire.ts` adds Crossref links, follows redirect pages, records `blocked`, and takes an optional `PageRenderer`; `fetchHttp` reports the final address; the batch shares its budget per work (at least 12 requests while that much is left) and the app's download timeout is 60 s. Imports record OpenAlex's landing page as the address and its work id as an `openalex` identifier; Semantic Scholar's page is no longer recorded; the source detail no longer shows a provider page as the work's URL (it stays in the provenance). Measured on the maintainer's library (36 works with a DOI, plain HTTP, no keys, no renderer): 9 full texts (2 from metadata, 7 from landing pages), against 1 of 24 before; 25 blocked by anti-bot checks or access pages (Elsevier, IOP, MDPI, Wiley, SSRN, ASME). Decision 4 as amended is built (2026-10-27): `packages/harness/src/site-gate.ts` pauses every work on a site, queues one window at a time and routes a passed site through the browser; `packages/workbench-server/src/browser.ts` is the port between the server and Electron's main; `packages/workbench-app/src/main/browser.ts` keeps a lasting `persist:fulltexts` session and shows the visible window, which closes when the page no longer shows a check. Tested with a fake browser; the real window has not been passed by a person yet. Built later: the offscreen window for pages that need scripts (decision 3, `main/browser.ts`) and the record of the DOI's own agency (decision 7, 2026-12-30).
**Supersedes:** —
**Related:** [ADR-0010](0010-acquisition-and-enrichment.md) decisions 4 to 7; [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0008](0008-external-discovery-connector.md); [ADR-0013](0013-desktop-workbench.md)

## Context

Acquisition (ADR-0010) found a PDF for 1 of 24 works in the maintainer's library. Probing seven of their DOIs (2026-10-27) showed why:

- Copernicus and DSpace pages advertise the PDF in `citation_pdf_url`, but attempts died of a spent request budget first: one budget is shared by a whole batch, so one work can starve the rest.
- MDPI and Elsevier answer the DOI with a small redirect page (meta refresh, a script, or Elsevier's `redirectURL` field); the code read that page and found no PDF.
- IOP's page shows no PDF meta tag to a plain client, while Crossref's record of the same DOI lists the publisher's PDF link.
- Wiley and SSRN answer 403 with an anti-bot check.
- The landing-page parser only matched `<meta name=… content=…>` in that attribute order.
- DOI content negotiation (`Accept: application/x-bibtex`) answered BibTeX for all seven.

Separately, imports from OpenAlex and Semantic Scholar recorded the provider's own record page as the work's `url`, so a work appeared to come from OpenAlex rather than its journal.

Load-bearing:

- Accept bytes by what they are (ADR-0010): a PDF starts with `%PDF-`; a landing or login page is never stored as the article.
- Lawful access only. The person's own network access (an institution's IP range) is theirs to use; access controls are not to be circumvented.

## Decision

1. **Standards first, in this order** for a work with a DOI: addresses the metadata gave, arXiv, Unpaywall, Europe PMC, **Crossref's `link` list** (publisher PDF and XML), the Elsevier and Springer APIs with keys, **the DOI's landing page**, CORE.
2. **The landing page is read by published conventions, whatever the attribute order:** Highwire `citation_pdf_url` / `citation_xml_url`, `fulltext_pdf_url`, bepress, eprints, Dublin Core identifiers that are PDFs, `<link rel="alternate" type="application/pdf">`, and schema.org JSON-LD `encoding` with a PDF format. Redirect pages are followed, up to four hops: meta refresh, a literal `location` assignment in a script, and Elsevier's `redirectURL`.
3. **A page that needs a browser is rendered by one, behind a port.** `PageRenderer.render(url)` returns the final address and the rendered HTML. The workbench supplies an offscreen Electron renderer; Node and tests use plain HTTP. The rendered HTML goes through the same reader as decision 2.
4. **An anti-bot check, captcha or login wall is the person's to pass** (amended 2026-10-27, maintainer request).
   - In the workbench, every work on that site pauses, not only the one that met the check: asking the site again would only meet it again. Works on other sites go on.
   - The app opens a visible browser window on the page, with its own lasting session. One window at a time for the whole pass: sites waiting for a check queue, and each site is shown once, however many of its works wait.
   - The person passes the check themselves. When the window shows the article, it closes and every paused work of that site goes on through the same browser session (its cookies and its user agent, to which such checks bind their pass); the rest of the pass uses that session for that site.
   - If the person closes the window or skips the site, its paused works are recorded as `blocked`, for them to open later.
   - Without the workbench (plain HTTP), a check is recorded as `blocked` with its address, as before.
   - Never: the HTTP client or the renderer solving, waiting out or hiding from a check, or changing its user agent to pass as something else. The browser session identifies as itself.
5. **Each work gets its share of the batch's budget.** A work that spends its share is recorded as such; the batch continues with the next work until the whole budget is spent.
6. **The work's address is the article's, not the provider's.** An import records the publisher's landing page (OpenAlex `primary_location.landing_page_url`), or nothing when the provider gives only its own page; the provider stays recorded as the source of the descriptor. Existing records are not rewritten (append-only); acquisition never relies on that field.
7. **Bibliographic data from the DOI itself.** DOI content negotiation (BibTeX, CSL-JSON) is the standard way to fetch a work's metadata from its registration agency. Storing it beside the work is a follow-up, not part of this change. **Built 2026-12-30:** a DOI that neither Crossref nor OpenAlex knows is asked of its own agency through doi.org, as CSL-JSON (`lookupDoiRecord`, `packages/discovery/src/lookup.ts`), for a reference that is added, filled or completed. Its fields are kept with where they came from, like those of the other two; it answers for data sets, programs and theses. BibTeX is not asked for: it says less, and with less structure.

## Options considered

### Option A — Keep the chain, raise the budget
- **Rejected because:** redirects, attribute order, Crossref links and blocked pages are not budget problems.

### Option B — Zotero's translators
- **Pros:** thousands of site-specific scrapers, maintained.
- **Cons:** AGPL code in an MIT project; one scraper per site to keep running.
- **Rejected because:** of the licence, and because the published standards above cover most publishers.

### Option C — A browser for every page
- **Cons:** slow, heavy, and unnecessary for pages that publish their metadata.
- **Rejected because:** the renderer is the fallback, not the default.

### Option D — Automated passing of anti-bot checks
- **Rejected because:** it circumvents an access control, breaks publishers' terms, and can get an institution's access blocked.

## Consequences

### Positive
- More open full texts found without keys; every miss says why, including "blocked: open it yourself".
- One reader for plain and rendered pages.

### Negative
- Publishers change their pages; standards help but do not guarantee.
- The renderer adds an Electron dependency to acquisition inside the app, and a slower path.
- Crossref text-mining links often need a publisher token; without one they fail with a recorded reason.

### Neutral
- Subscription content reachable from the person's network is fetched as their browser would; nothing is fetched that they could not open.

## Compliance

Complies with ADR-0010 (accepted by bytes; every attempt recorded) and ADR-0005 (records not rewritten). Reconsider the order of decision 1 after measuring which step finds what on real libraries.

## Corrections (2026-12-10)

Found by the audit of this date against the code and the later records. The text above is kept as history.

- Decision 3 is built (`PageRenderer` in `packages/discovery/src/acquire.ts`, an offscreen window in the app's `main/browser.ts`); the Implementation line omits it. ADR-0066 listed script-rendered full text as waiting although the code exists; by the maintainer's decision of 2026-12-10 it stays reachable and is part of the first version.
