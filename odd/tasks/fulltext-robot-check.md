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

## Next: ADR-0070 publisher profiles (after U1-U3 are verified)
- P1 schema + loader (harness): `schemas/publisher-profile.schema.json`, YAML files shipped/user/project, precedence, invalid files reported and ignored.
- P2 engine (discovery): profile matching by DOI prefix / landing host, `fullText` templates before the generic landing step, `checks` pauses for the window at once, `minIntervalMs`/`timeoutMs`, `hosts` as "that site" for the passed session; the profile id/origin/version in the attempt.
- P3 first profiles (Elsevier/ScienceDirect, Wiley, ASME, IEEE, SSRN, Copernicus) with fixture tests; templates verified live before `verified` is set.
- P4 live script: per profile, whether its addresses still answer.
