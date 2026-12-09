# ADR-0070 — Full texts use publisher profiles: where each publisher puts its open copy, and which hosts make its site

**Date:** 2026-12-09
**Status:** Accepted (intent; owner, 2026-12-09: rules per journal, shipped by the app and extendable by files)
**Supersedes:** —
**Related:** [ADR-0010](0010-acquisition-and-enrichment.md) (lawful sources only); [ADR-0028](0028-standard-full-text-downloader.md) (standards first, the person passes every check, the passed session serves "that site")

## Context

ADR-0028 finds full texts through published standards (Unpaywall, Crossref links, the landing page's `citation_pdf_url`) and
knows no publisher. The attempt records of the owner's `test` library (2026-12-09, 46 references, last attempt each) show
that what still fails is publisher-specific, not generic:

| Publisher (DOI prefix) | Without full text | What the records show |
|---|---|---|
| Elsevier / ScienceDirect (10.1016) | 8 of 9 | the landing page advertises no full-text address (ScienceDirect publishes no `citation_pdf_url`) |
| ASME (10.1115) | 2 of 2 | Cloudflare check; the `proceedings-pdf` download is interrupted |
| Wiley (10.1002) | 2 | HTTP 403 and a Cloudflare check |
| SSRN (10.2139) | 1 | Cloudflare check, then HTML instead of a PDF |
| IEEE (10.1109) | 1 | the landing page advertises no full-text address |
| Copernicus (10.5194) | 0 | stored, but only after repeated timeouts |
| MDPI, IOP, Frontiers, Nature | 0 | stored |

Two of these causes are also why a check the person passed still ends as "Open yourself"
(`odd/tasks/fulltext-robot-check.md`): the publisher's PDF lives on another host than the page that showed the check
(for example an asset host), and ADR-0028 does not say which hosts form "that site".

## Decision

1. **A publisher profile is data, not code, in an open format anyone can extend.** A profile is a YAML document
   validated by a published JSON Schema (`packages/harness/schemas/publisher-profile.schema.json`), the pattern of
   `project.schema.json`. One generic engine reads them. A profile matches a work by DOI prefix or by the host of its
   landing page.
   - **Shipped:** the app carries its profiles (`packages/harness/publisher-profiles/*.yaml`), one file per publisher.
   - **Added by the person:** the same format in the user's folder (`<app data>/publisher-profiles/*.yaml`, for every
     project) and in the project (`.kinquiria/publisher-profiles/*.yaml`, travels with it). They add publishers and
     may replace a shipped profile with the same `id`; precedence is project, then user, then shipped.
   - A file that does not validate is reported with its path and reason and ignored; it never stops a pass and never
     disables the shipped profiles. Which profile served a work (its `id`, origin and version) is recorded in the
     acquisition attempt.
2. **What a profile says** (every field optional except `id`, `name` and one matcher):
   - `doiPrefixes`, `hosts`: the matchers. `hosts` is the publisher's site: its landing and asset hosts.
   - `fullText`: where the publisher puts the full text of an article it serves openly, as URL templates from the DOI
     or from identifiers the landing page carries (for example an article id), tried in order.
   - `checks`: whether the site is known to show a robot check, so the work is paused for the person's window at once
     instead of failing first with a plain request.
   - `minIntervalMs`, `timeoutMs`: the spacing and the time this site needs.
3. **"That site" is the profile's `hosts`.** When the person passes a check on one host of a profile, the session they
   passed serves every host of that profile for the rest of the pass (ADR-0028 decision 4). Without a profile, the
   session serves the passed host and the full-text links its pages give (the generic rule of the robot-check fix).
4. **Lawful copies only, unchanged.** A profile says where a publisher serves an open copy; it never says how to get
   around a paywall, a login or a check. A profile URL that answers a paywall, a login or a check is recorded as such
   and is not retried around it. No shadow library is ever a profile (ADR-0010 decision 5).
5. **Profiles come before the generic landing step for the works they match; everything else is unchanged.** A work no
   profile matches goes through ADR-0028's chain as today, which stays the fallback for matched works too.
6. **Every profile is tested and dated.** Each has a fixture test (a synthetic landing page and the expected full-text
   address) and a `verified` date set by a live check; a live script reports, per profile, whether its addresses
   still answer. A profile that stops answering is reported, not silently dropped.
7. **First profiles:** Elsevier/ScienceDirect, Wiley, ASME, IEEE, SSRN and Copernicus (timeout only), from the table
   above. Their URL templates are written from what the publishers serve today and are verified live before this ADR
   is accepted; none is taken on memory alone.

## Consequences

- The failures above become per-publisher, testable facts instead of generic "no full-text address".
- Profiles need upkeep when a publisher changes its addresses; decision 6 makes that visible.
- The person extends profiles by files (owner, 2026-12-09: "los trae la app, pero también podrían ser un formato
  editable y extendible a más revistas"). The app has no editor for them: there is no mockup for one; if one is wanted,
  it needs a mockup page.
- The format is documented next to the schema, with the shipped profiles as examples.
