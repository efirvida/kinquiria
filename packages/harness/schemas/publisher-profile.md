# Publisher profiles (ADR-0070)

A publisher profile says where one publisher puts the open copy of an article, which hosts make its site, whether the
site shows a robot check, and the pace it needs. One generic engine reads them. The format is the JSON Schema
`publisher-profile.schema.json` in this folder; the loader is `src/publisher-profiles.ts`.

A profile never says how to get around a paywall, a login or a check. An address that answers one is recorded as such
and is not retried around it. A shadow library is never a profile.

## Where the files are

| Origin | Folder | Reaches |
|---|---|---|
| shipped | `packages/harness/publisher-profiles/*.yaml` (carried by the app) | every project |
| user | `<app data>/publisher-profiles/*.yaml` | every project of that person |
| project | `.kinquiria/publisher-profiles/*.yaml` | that project, and travels with it |

For one `id` the project's file wins, then the user's, then the shipped one. Profiles of different `id`s all apply;
a work takes the first that matches, in that order. A file that does not validate is reported with its path and the
reason and is ignored: it never stops a pass and never disables a shipped profile. Two files of one folder with the
same `id`: the first by file name serves, the other is reported. There is no editor in the app: edit the files.

## Fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | `^[a-z0-9][a-z0-9-]{0,62}$` |
| `name` | yes | for people |
| `version` | no (1) | whole number; bump it when the addresses change; recorded in every attempt the profile produced |
| `verified` | no (`null`) | `YYYY-MM-DD` of the live check that confirmed the addresses, `null` while none did |
| `doiPrefixes` | one of these two | a work whose DOI starts with one of them (`10.1016`) matches |
| `hosts` | one of these two | the publisher's site: exact hosts (`www.sciencedirect.com`) or `*.domain` for its subdomains (not the bare domain). A work whose landing page is on one of them matches; **a check the person passes on one host is passed for all of them**; `minIntervalMs` and `timeoutMs` apply to them |
| `ids` | no | name to a regular expression applied to the landing URL; its first group is the id (`pii: "/pii/(S[0-9A-Z]+)"`) |
| `fullText` | no | a list of `{ url, expect }`, tried in order before the generic landing-page step; `expect` is `pdf` or `jats`; `url` is an `https://` template with `{doi}` (slashes kept, the rest escaped) and `{name}` for each id of `ids`. A template whose id the landing URL did not carry is skipped |
| `checks` | no | `true`: the site is known to show a robot check, so the person's window opens at once on the site's first exact host, instead of a plain request failing first |
| `minIntervalMs` | no | least time between two requests to the site, across all works of a pass |
| `timeoutMs` | no | time limit of one request to the site |

## How the engine uses it

1. A work matches by its DOI prefix, or by the host its landing page ended on.
2. For a work matched by DOI, after the standard sources (Unpaywall, Crossref, …) and before the generic landing page:
   with `checks: true` the window opens on the site; then the `fullText` templates that need only `{doi}` are tried.
3. When the landing page is read, the ids are captured from its final URL and the remaining templates are tried, before
   the addresses the page itself advertises. The generic chain stays the fallback.
4. Every attempt a profile produced records `profile: { id, origin, version }`.

## Examples

Elsevier / ScienceDirect (the id comes from the landing URL):

```yaml
id: elsevier-sciencedirect
name: Elsevier / ScienceDirect
version: 1
verified: null
doiPrefixes: ["10.1016"]
hosts: [www.sciencedirect.com, pdf.sciencedirectassets.com, linkinghub.elsevier.com]
ids:
  pii: "/pii/(S[0-9A-Z]+)"
fullText:
  - url: "https://www.sciencedirect.com/science/article/pii/{pii}/pdfft?isDTMRedirect=true&download=true"
    expect: pdf
checks: true
```

A journal of your own, only a pace and a time limit (put it in `.kinquiria/publisher-profiles/slow-journal.yaml`):

```yaml
id: slow-journal
name: Slow journal
hosts: ["*.slow-journal.example"]
doiPrefixes: ["10.9999"]
minIntervalMs: 5000
timeoutMs: 90000
```

The shipped profiles in `publisher-profiles/` are the other examples. All of them have `verified: null` until
`tests/live/publisher-profiles.mjs` has been run with a network and a person to pass the checks.
