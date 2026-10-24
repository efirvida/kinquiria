# ORCID public record lookup (ADR-0011 decision 6)
Objective: read what ORCID itself says about an ORCID iD already known (name variants, employments with ROR and country), as an enrichment input. It is never used to find an author by name.
Branch: `feat/discovery-orcid-lookup` (checked out in this worktree). Package: `packages/discovery`. Already installed offline.

## Specs
- **S1** `lookupOrcidRecord(orcid, http, options?)` in `packages/discovery/src/orcid.ts`, exported from `index.ts`. Validates the iD with the library's `normalizeIdentifier("orcid", value)` (import from `@gentle-science/library`; checksum and URL-prefix handling already there); invalid input returns `{status: "invalid"}` and makes NO request. Request: `GET https://pub.orcid.org/v3.0/<orcid>/record` with header `Accept: application/json`. Statuses: `found`, `not_found` (404), `failed` (other HTTP error, thrown error, unreadable JSON; the message must not contain anything but the status or the error text).
- **S2** On `found` return `{orcid, displayName?, otherNames: string[], employments: {organization: string, ror?: string, country?: string, startYear?: number, endYear?: number}[]}` parsed from the documented v3.0 shape: `person.name` (`given-names.value`, `family-name.value`, `credit-name.value`), `person.other-names.other-name[].content`, `activities-summary.employments.affiliation-group[].summaries[].employment-summary` with `organization.name`, `organization.address.country`, `organization["disambiguated-organization"]` where `disambiguation-source` is `"ROR"` (id is a URL; strip `https://ror.org/`), `start-date.year.value`, `end-date.year.value` (null end = current). A field that is absent is absent in the output; never invent one. The ORCID record is the person's own assertion, not a verified fact: the doc comment says so.
- **S3** Throttle-free and key-free (the public API needs no key). Uses the existing `HttpClient` interface only; no new dependency; no live request in tests.

## Tasks
- **T1** | S1-S3 | test-first | write `packages/discovery/src/orcid.test.ts` first and observe it FAIL. Use `recordedHttp` and hand-written JSON in the documented v3.0 shape. Cases: found with name, other names and two employments (one current, one ended, one with ROR and one without); a record with no employments; 404; 500; unreadable body; a thrown network error; invalid iD (bad checksum, wrong shape) makes zero requests; ORCID given as `https://orcid.org/...` is accepted.
- **T2** | S1-S3 | implement until green.
- **T3** | docs | append a Log section here: RED line, GREEN counts, and the fact that no live request was made and the shape is from the public documentation.

## Rules
No AI attribution anywhere; Do NOT commit and do NOT push (the parent verifies and commits), no network, no new dependency. Before committing run `node_modules/.bin/biome check .` from this worktree root: exactly 4 warnings and 2 infos, no errors. Tests: `cd packages/discovery && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js | grep -E "^# (pass|fail)"` (discovery was 82 passing).

## Log
- RED: `src/orcid.test.ts(3,27): error TS2305: Module '"./index.js"' has no exported member 'lookupOrcidRecord'.` The test-first build exited 2 (also reporting two contextual implicit-any errors before the API existed).
- GREEN: discovery `# pass 91`, `# fail 0` (82 existing tests plus 9 ORCID tests).
- No live request was made. Hand-written fixtures use the documented public ORCID v3.0 record shape; all HTTP responses are recorded or injected.
- **Parent review**: tests and lint repeated by the parent (discovery 91/91; lint 4 warnings and 2 infos). Behaviour checked with a hand-written v3.0-shaped record: the iD given as a URL is normalized and requested once with `Accept: application/json`; the ROR URL is stripped to the bare id; the current employment has no `endYear`; a bad-checksum iD and a person's name both return `invalid` with zero requests.
