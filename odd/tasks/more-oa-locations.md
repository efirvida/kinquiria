# More lawful open-access locations for full text (#155)

Implement the remaining items of issue **#155**:
- OpenAlex `locations[]`, tried after the current chain and validated by bytes;
- never accept an Elsevier PDF unless `x-els-status` is `OK`;
- for an open-access Elsevier article, keep the XML (structure) and the PDF (pages for locators) together as two assets of the same source version.

Read the issue for the other candidate locations it lists, and implement the lawful ones with recorded fixture responses. Do not scrape sites that forbid it (the issue explains ResearchGate). Live verification is out of scope; say so in `## Observed`.

## Allowed edit surfaces

packages/discovery/src/**
packages/library/src/**
packages/harness/**
odd/tasks/more-oa-locations.md

## Common rules (every unit)

- **Read the issue first:** `gh issue view <N> --repo efirvida/kinquiria` (read only; never comment, edit or close an issue). Its acceptance criteria are the spec, together with the ADRs it cites in `docs/decisions/`.
- **Test-first** for every behaviour: record the RED, then the GREEN.
- Follow the local style of the package you edit: TypeScript in `src/`, tests next to the sources, records that are readable files, append-only, consistent with the existing `records.ts`/`catalog.ts` patterns.
- No network installs. Do not change `pnpm-lock.yaml`. No live model calls, no credentials, no network calls in tests (use the existing injectable HTTP/fakes).
- Anything that changes the scientific record needs a person's confirmation, following the existing pattern in `packages/harness/src/write-tools.ts`. The agent can ask; it cannot decide.
- New agent tools are exposed lazily through `packages/harness/src/manifests.ts` (`capability_search`/`capability_describe`), with honest `limitations`.
- Checks: `node_modules/.bin/tsc --build`; `node --test` on the packages you touched (`packages/<pkg>/dist/*.test.js`, plus `packages/harness/extensions/*.test.mjs` if harness); `node_modules/.bin/biome check .` at the repo root, which must stay at the baseline of 4 warnings and 2 infos.
- Do not commit. Fill `## Observed` in your task file with what was built, the RED and GREEN evidence, and what remains open, with issue items mapped to evidence. Return a summary of at most 1.5k tokens.

## Observed

Done by the orchestrator directly; the worker failed at startup with no tool calls.

- **OpenAlex `locations[]`:** a new descriptor field `morePdfUrls` (list) holds every open location's PDF beyond the best one, with no duplicates and closed or blank locations dropped. `describeSource` and `mergeDescriptorFields` offer them after the best address, so `acquireFullText` tries them in its first step, validated by bytes. RED: 2 tests failed. GREEN: library 441/0.
- **Elsevier PDF only with `x-els-status: OK`:** when the open-access XML is kept, the same API is asked for the PDF (`Accept: application/pdf`, key in the header). It is kept only when the header is exactly `OK` and the bytes are a PDF. A `WARNING`, or a missing header, records the attempt as `not_open` with the header's value, and the XML is still kept. RED: missing `companions` and `not_open`. GREEN: 4 tests (`acquire-oa.test.ts`).
- **XML and PDF together:** `FullTextResult.companions` is passed by `acquireForSource` to `attachFullText({companions})`, which adds them to the same version as further originals (not derived). RED: the version held only XML and text. GREEN: library `attach-fulltext` and harness `acquire-tools` tests.
- **CORE:** a keyed step (`CORE_API_KEY`, added to the sorted credential names) tried last, after the landing page. It searches `api.core.ac.uk/v3/search/works` by DOI with the key in an `Authorization` header (never in a URL) and tries each `downloadUrl` as a PDF validated by bytes. Without a key it is recorded as skipped.
- **Checks:** full typecheck; core, library, discovery and harness 991/0; biome at the baseline.

**Not done:** live verification. The CORE and Elsevier PDF responses are shaped from the providers' documentation, not recorded live. No scraping of sites that forbid it (ResearchGate stays excluded).

## T4.8: acquisition from open sources, robustness (2026-12-08)

Owner's report: downloading from free sources fails. Cause seen live (no contact email, no keys): Unpaywall skipped, Europe PMC and Crossref gave nothing, the publisher page is behind an anti-bot check, so `not_found`, while OpenAlex lists open copies of the same DOIs.

**Built (packages/discovery):**
- `acquire-sources.ts` declares the sources once, in order; each is a small function returning candidate locations (`pdf`, `jats`, or `landing`). `acquire.ts` keeps the one pipeline: fetch, 5 redirects at most (in `http.ts`), size cap, magic-byte validation, landing-page parser. Order: metadata, arXiv, Unpaywall, Europe PMC, PMC OA service, Crossref, Elsevier, SpringerNature, OpenAlex (published copies), DOI landing page, OpenAlex (accepted manuscripts and preprints), CORE.
- **`openalex` source:** `works/doi:<doi>?select=best_oa_location,locations`, open copies only, de-duplicated against the metadata URLs and each other, at most 8. Ranked: direct PDF, then a repository page, then the publisher's page; within that published > accepted > submitted. Key via the existing connector's `authorize`, never recorded; `mailto` only when the saved contact email is given; works with neither.
- **Decision (version vs. order):** copies declared published (or no version) are asked before the DOI landing page; accepted manuscripts and preprints after it, still before `not_found`. Reason: a literal "all OpenAlex copies before the landing page" stored a Zenodo preprint for 10.5194/wes-11-1123-2026 where the landing page serves the published PDF. Cost: when the publisher page is blocked, the person sees the pass-the-check prompt before an accepted manuscript is tried.
- Blocked or failed locations never end the search: 401/403 is `blocked` (detail says "anti-bot check (Cloudflare)" when `cf-mitigated: challenge`), an HTML check page served instead of a file is `blocked`, other statuses `http_error`; every outcome is in `attempts[]`. A repository page whose addresses were all tried records that.
- Repository pages (OpenAlex locations, not the DOI's own page): same landing parser, plus same-host `.pdf` anchors when the page declares no PDF address (not for publisher pages: their PDF links are often supplements).
- `Accept: application/pdf,application/xml;q=0.9,*/*;q=0.8` on file requests only; user-agent stays the honest one.
- `fetchHttp`: manual redirects (max 5), in-memory per-client cookie jar keyed by exact host (no `Domain`, no sibling hosts, never persisted, `Secure` only over https), request headers (keys) dropped on cross-host redirects except accept and user-agent.
- **PMC OA service** (`oa.fcgi?id=PMCID`, PMCID from the Europe PMC search): its `ftp://` PDF link is fetched over https. The `tgz` package is not unpacked; recorded as no location. No PMID path: the candidate carries DOI and arXiv only.
- **Version:** `AcquiredAsset.version` and the stored attempt's detail ("accepted version"). `acquireForSource` maps published to `publication`, submitted to `preprint`, accepted to `other` (the library has no accepted-manuscript kind; owner decision if one is wanted); no declared version stays `publication`.

**Tests:** discovery 145 to 163 (`acquire-robust.test.ts`: repository copy stored, publisher blocked then repository, all blocked lists every attempt, no DOI asks nothing, OpenAlex error continues, citation_pdf_url, same-host anchors only, key not recorded, PMC pdf and tgz-only, Accept only on files, cookie jar same host only, 5 redirects, no browser UA, ordering, version preference). Harness 741 unchanged. Biome and tsc clean on both.

**Observed live (2026-12-08, no email, no keys, real code):**
- 10.5194/wes-11-1123-2026: stored (published PDF via the landing page).
- 10.1002/we.64, 10.1016/j.renene.2024.122265, 10.1016/j.renene.2024.120927: not stored. Every open copy OpenAlex names (Wiley pdfdirect, research.utwente.nl file, re.public.polimi.it bitstream, SSRN and polimi pages, ScienceDirect) answers 403 with `cf-mitigated: challenge` (Cloudflare managed challenge, also to curl). Recorded as `blocked`; nothing disguised and not circumvented. These need the person's browser (the workbench's pass-the-check prompt) or a file attached by hand.
- Not verified: a PDF stored from a repository copy live (the one repository PDF in the live set, flore.unifi.it, was also challenged); the PMC OA route (no PMC-indexed DOI tried); the cookie jar against a real host (tested with a fake `fetch`). Europe PMC timed out once in a run (60 s), recorded as `error`.
