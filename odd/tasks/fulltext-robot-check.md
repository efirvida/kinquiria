# Full texts after a robot check: the PDF is fetched with the session the person passed

Objective: an open-access article whose site shows a robot check is stored once the person passes the check, as
ADR-0028 decision 4 promises ("the rest of the pass uses that session for that site"), instead of ending as
"Open yourself".
Owner report (2026-12-09, library `test`, "Get full texts"): the check appears, the person passes it, the window
closes and the journal's article page opens, but no PDF is stored; the reference is listed "Open yourself · Robot check".
Branch `main`, working tree. Other sessions have uncommitted files (Welcome.tsx, readiness.ts, startup.css, map.css,
main.ts, project-lifecycle.ts, environments.ts, server index.ts, methods/project.ts, tests/ui/src/folder-import.spec.ts,
host-only.ts, settings.spec.ts, startup-electron.ts, welcome-ready.*) and a worker edits Discover files: never touch them.

## Findings (read from the code, not reproduced live)
- `site-gate.ts` `route()` sends a request through the browser session only when its exact host was passed; the
  landing page's `citation_pdf_url` is often on another host (asset/CDN host), so it goes out plain, is blocked again
  and the work ends `open_it_yourself`.
- `workbench-app/src/main/browser.ts` `navigate` resolves at `dom-ready` without waiting for the check to clear.
- `acquire-batch.ts` `outcomeOf` reports `open_it_yourself` when ANY attempt was blocked, even if a later step passed.
- `FullTexts.tsx` `reasonWords` always says "Robot check".

## Rules (ADR-0028 d.4)
The person passes every check; the app never solves, waits out or hides from a check and never changes its user agent.
The session the person passed may be used only for that site: the passed page, what it redirects to, and the links it
gives (its `citation_pdf_url`/PDF link), never a site the person did not pass.

## Units
### U1 harness: the passed session reaches the article's PDF
- A URL that a passed page links to as the article's full text (or that a passed request redirects to) is fetched
  through the browser session, even on another host. Nothing else changes host routing.
- `outcomeOf`: `open_it_yourself` only when the work's last relevant attempt is blocked; the reason is that attempt's.
### U2 app main: the hidden page is read after the check has cleared
- `navigate` takes the page only once it no longer shows a check (same two-look rule as `showCheck`), bounded by its timeout.
### U3 renderer: the reason in words
- The "Open yourself" row shows the recorded reason using the copy the mockup has for it; no new copy without a mockup.

## Log

### U4 discovery: after a pass, the addresses the check refused are tried again
- Live run (owner, 2026-12-09, trace /tmp/fulltexts-trace.log): Wiley's PDF addresses were tried plain first (Crossref
  links, 403 / text/html), the person passed the check, the passed page listed the same addresses, and `acquire.ts:361`
  ended "the page's full-text addresses were already tried": `grant` lines, no `granted request`.
- When `onBlocked` answers passed, the addresses whose attempt ended `blocked`, `not_pdf` or `not_jats` are tried once
  more (through the session the gate now routes); an address that was stored or failed otherwise is not retried.
- Done (2026-12-09): `acquire.ts` keeps a `refused` set (filled by `note` on blocked/not_pdf/not_jats); when `onBlocked`
  answers true those addresses leave `tried` once and the set is emptied. Tests in `acquire-landing.test.ts` (pass → PDF
  stored on the second fetch; no pass → one fetch). RED: landing file 6 pass / 1 fail (the suite of two, first-run). GREEN:
  landing 7/0, discovery 204/0 (baseline 202), harness 618/0.

### U5 the person is offered the window for an open copy in a repository
- Live run 3: the open copies of 10.1016/j.rser.2022.112489 (flore.unifi.it) and 10.1016/j.rser.2023.114092
  (orbit.dtu.dk) are behind Cloudflare; only the DOI landing page is interactive, so the person never sees a window.
  Open-access locations (Unpaywall, OpenAlex, metadata) that show a check get the same `onBlocked` treatment.
### U6 an HTML answer in place of the file is read once as a page
- Live run 3: SSRN `Delivery.cfm` (and ScienceDirect `/pdfft`, IEEE `getPDF.jsp`) answer HTML where a PDF was expected.
  Such a body is read once with `readLandingPage`: a redirect or a full-text address it gives is followed (same
  `tried`/grant rules); a paywall, login or check page stays what it is. With GS_TRACE_FULLTEXTS the first 2 KB of
  each such body (no cookies, no headers) are written to the trace, to see what each publisher answers.

## Next: ADR-0070 publisher profiles (after U1-U3 are verified)
- P1 schema + loader (harness): `schemas/publisher-profile.schema.json`, YAML files shipped/user/project, precedence, invalid files reported and ignored.
- P2 engine (discovery): profile matching by DOI prefix / landing host, `fullText` templates before the generic landing step, `checks` pauses for the window at once, `minIntervalMs`/`timeoutMs`, `hosts` as "that site" for the passed session; the profile id/origin/version in the attempt.
- P3 first profiles (Elsevier/ScienceDirect, Wiley, ASME, IEEE, SSRN, Copernicus) with fixture tests; templates verified live before `verified` is set.
- P4 live script: per profile, whether its addresses still answer.
- 2026-12-09 U1: site-gate.ts. The gate learns, from each page it answers through the passed session, the exact
  full-text addresses the page links to (`readLandingPage` pdf/xml) and the address a passed request ended on after a
  redirect; a request for exactly that URL goes through the session only while the site that gave it is `passed`.
  No host or domain rule. `outcomeOf` (acquire-batch.ts): `open_it_yourself` only when the last judged attempt
  (blocked/stored/not_pdf/not_jats/too_large) is blocked; its reason. RED: harness 613/0 baseline; new batch test
  "PDF on another host" failed (open_it_yourself instead of stored); after: 617/0 (+2 batch, +2 gate), extensions 143/0.
- 2026-12-09 U2: `ClearLooks` + `readWhenClear` (workbench-server/src/browser.ts, tests fulltext-clear.test.ts, 4 tests) and
  main/browser.ts `navigate`/`showCheck` use them. main/browser.ts imports electron: no node test can drive it. The helper
  tests were written after the helper (not RED first). Server tests: fulltext*/browser* 16/0.
- 2026-12-09 U3: `reasonWords` gives the mockup's "Sign-in page" for a sign-in/login/HTTP 401 reason, else "Robot check".
  library.fulltexts.spec.ts 6/6 (light+dark); no new screenshots (copy only, markup untouched).
- 2026-12-09 U2 ruling (parent): waiting on a page of a site NOT passed is waiting out a check (d.4). `navigate` reads at
  dom-ready, as is, unless the gate says the site was passed: `BrowserSession.afterPass` (a second HttpClient the gate uses
  for passed/granted routes; the quiet try uses `http`), carried over the port as `afterPass` on the fetch request and as
  the 5th arg of `BrowserHost.fetch`; then `readPage` gives it up to 10 s (`AFTER_PASS_MS`) for two clear looks. `showCheck`
  unchanged (two-look rule). RED: new tests failed to compile (no `afterPass`, `readPage`). GREEN: server fulltext*/browser*
  19/0 (7 in fulltext-clear.test.ts, incl. unpassed read = 1 look, no wait; afterPass waits for clear, 10 s bound; flag
  over the port); gate test for quiet vs after-pass client in harness.
- Live run 2 (owner, trace /tmp/fulltexts-trace2.log): with U4 the refused addresses were retried through the session, but Wiley `/doi/pdf/` answers its HTML reader (not_pdf) and ASME answers its crawl-governor captcha (too many requests); with the U1 "last judged attempt" rule those works fell to "No open copy", which is false. Rule restored: any blocked attempt and nothing stored is `open_it_yourself`, with the last check met as reason. RED (no_open_copy) / GREEN harness 619/0. Wiley `/doi/pdfdirect/`, ASME spacing, SSRN and ScienceDirect go to ADR-0070 profiles.
- 2026-12-09 T5 ADR-0070 P1-P4 (not committed, not run live; no network here). Tests first everywhere.
  - P1 harness: `schemas/publisher-profile.schema.json`, `schemas/publisher-profile.md` (format, precedence, examples), `src/publisher-profiles.ts`
    (`validateProfile`, `loadPublisherProfiles`, `profileFolders`, folders shipped/user/project; invalid file -> `{path, reason}` problem and ignored;
    project > user > shipped by id; result order = matching order). Validation is hand-written like `validateProject`; a test checks the schema file lists
    the same fields as the validator. No layout entry added: the project folder is `layoutPath(root, "applicationFolder", "publisher-profiles")`
    (core untouched). `package.json` "files" ships `publisher-profiles`.
  - P2 engine: discovery `publisher-profile.ts` (types, `matchProfile` by DOI prefix or landing host, `hostMatches` exact or `*.domain`, `capturedIds`,
    `fullTextAddresses`, `entryUrl`, `SitePacer`/`profileHttp` for `minIntervalMs`/`timeoutMs`) and `acquire.ts` (`profiles`, `pacer` inputs; the profile
    step runs right before the generic landing-page source; ids come from the landing page's final URL; `checks: true` opens the window on the site's first
    exact host before anything is requested of it; attempts the profile produced carry `profile: {id, origin, version}`, source `landing-page`).
    Gate: `SiteGate(browser, onChange, profiles)` makes all hosts of a profile one site (one window, one pass, skip ends all); U1 exact-URL grants unchanged.
    Harness `AcquireContext.profiles` (acquire-tools.ts). Library: attempts keep an optional `profile` (records.ts validation, acquisitions.ts), old records read as before.
    Server: `profilesFor()` in fulltext.ts (user folder = `dirname(credentialsPath)/publisher-profiles`, as `subscriptions.json`), passed to the gate, `runAcquisition` and `acquireForSource`.
  - P3 six shipped profiles, all `verified: null`. Copernicus also has `hosts: ["*.copernicus.org"]` (without a host its `timeoutMs` would apply to nothing).
    Wiley hosts: `onlinelibrary.wiley.com`, `*.onlinelibrary.wiley.com`. Each has a fixture test (DOI + landing URL -> expected addresses, DOI and host matching).
  - P4 `tests/live/publisher-profiles.mjs` + README section (not run).
  - Known limit: for a `checks` profile the generic landing request (`doi.org`) still goes out plain once and is recorded `blocked` before the passed session
    re-reads it; the profile's own addresses never go out plain first. Other sources before the profile step (Crossref links) can also record a plain block; after a pass those are retried.
  - RED/GREEN: discovery new tests failed to compile (no module, `profiles`, `profile`) -> 229/0 (baseline 204, +25); harness gate tests: 2 failed on first run
    (a request to an unqueued site does not queue it; test fixed, behaviour correct) and profile/batch tests failed to compile -> 661/0 (baseline 619), extensions 143/0;
    library failed to compile (`profile`) -> 671/0 (baseline 669); server fulltext-profiles 2/0, whole server 914/0; app `tsc --noEmit` clean.
  - Owner, to set `verified`: `node tests/live/publisher-profiles.mjs <library root>` with a network; for the profiles with `checks: true` (ScienceDirect, Wiley, ASME, SSRN) a plain run
    only reports "check/refused", so confirm them in the app (Get full texts, passing the check yourself) and then write `verified: "YYYY-MM-DD"` in the file. IEEE and Copernicus can be confirmed by the script.
- Live run 3 (owner, 2026-12-09): 3 stored (Wiley 2 via `/doi/pdfdirect/`, ASME 1). OpenAlex says 10 of the 13 still missing are closed access (7 ScienceDirect, IEEE, 2 ASME): their HTML is the paywall, correctly not stored; the ScienceDirect and IEEE templates stay unverified (no open article to test them). Wiley and ASME set `verified: 2026-12-09`. Open but missing: 2 green copies in repositories (flore.unifi.it, orbit.dtu.dk) behind Cloudflare, where the person is never offered the window (only the DOI landing page is interactive), and SSRN (Delivery.cfm answers HTML: template wrong).
- 2026-12-09 T6 U5+U6 (not committed, no network). Tests first: `acquire-check.test.ts` (9) — RED 7 fail / 2 pass on the first run (two fixtures were not
  HTML documents, so a check body was not recognised; fixed to `<!DOCTYPE html>`), GREEN 9/0.
  - U5 `acquire.ts`: `OPEN_COPY_SOURCES` (metadata, arxiv, unpaywall, openalex, europepmc, pmc, core). `fetchFullText`: a direct address of those sources
    refused with a check (403 + `cf-mitigated`, a 403 whose body is a check page, or a check page served 200) asks `onBlocked(url)` once per work (`asked`
    set, shared with the landing step); on a pass `retryRefused()` and the address is fetched again (through the session). Plain 401/403 without a check is
    never offered. `fromLandingPage`: the offer is made for `interactive` or an open-copy source's page (a repository record page), same once-per-address rule.
    Crossref/Elsevier/Springer links keep the old behaviour (U4 retry only).
  - U6 `acquire.ts`: an HTML body where pdf/jats was expected (`not_pdf`/`not_jats`, recorded as before) is read once with `readLandingPage`: redirect, then
    pdf, then xml addresses are fetched through `fetchFullText(..., hopped=true)` (same `tried` rules; no second hop). Paywall/login pages have no addresses,
    so they stay `not_pdf`. A check page is `blocked` (and offered for open-copy sources). `GS_TRACE_FULLTEXTS`: the first 2 KB of each such body (`side:"acquire"`,
    `what:"html instead of file"`, url, body; no headers/cookies) written by a small function in acquire.ts (no harness plumbing needed).
  - `site-gate.ts` `#learn`: a passed site's HTML answer that only redirects (meta refresh/script) grants the address it sends to, like an HTTP redirect.
    RED harness site-gate 12/1 -> GREEN 13/0.
  - Checks: discovery 238/0 (baseline 229, +9); server fulltext*/browser* 21/0; harness 661 pass / 1 fail: `publisher-profiles` "none is verified yet" is stale
    (Wiley and ASME were set `verified` by the owner after T5); not in this task's surfaces, not touched.
- Live run 4 (parent, Playwright-driven Electron, visible windows, copy of the owner's library; checks never touched): 13 left, 8 no open copy (closed access), 5 open yourself. U5 works: the check window opened for orbit.dtu.dk (before, never offered). Checks do not clear in a Playwright-controlled browser (Cloudflare stayed "Just a moment..." 90 s): an automated run cannot pass them, by design; only the person's ordinary window can. Every lawful source was checked for the three open works still missing (flore.unifi.it, orbit.dtu.dk, SSRN): OpenAlex lists one open location each, Semantic Scholar the same orbit page, CORE none; each copy exists only behind Cloudflare. IEEE and the two ASME papers are closed (OpenAlex). Not verified: what SSRN Delivery.cfm gives after a person's pass (U6 follows one HTML hop and traces its first 2 KB). `tests/live/electron-fulltexts.mjs` gains KINQUIRIA_LIVE_VISIBLE=1; it ended with a TimeoutError reading the final list after the task was done (script only).
- Profiles, live (parent, 2026-12-09, tests/live/publisher-profiles.mjs on a copy of the owner library): Copernicus set verified (timeout-only profile; its 7 works are stored). IEEE stays unverified: HTTP 418 to a plain client and its only work in the library is closed; an open IEEE article reached through the app browser would be needed. ScienceDirect, SSRN, Wiley answer Cloudflare to plain requests (confirmed only in the app after a person passes).
