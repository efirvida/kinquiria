# OpenAlex API key (optional)
Objective: the OpenAlex connector can use an API key when one is supplied, and works as before without it. Verified live with the owner's key: `GET /works?...&api_key=<key>` answers HTTP 200 with `x-ratelimit-*` headers (daily credit limit); a key raises the allowance, it is not required.
Branch: `feat/discovery-openalex-key` (checked out here, installed offline). Package: `packages/discovery` (and one line in `packages/harness` docs if a list of credential names is stated there).

## Pattern to copy
`semanticScholar()` in `packages/discovery/src/providers-more.ts`: `optionalAuth: ["SEMANTIC_SCHOLAR_API_KEY"]` and an `authorize` that adds the key only when present. `CREDENTIAL_NAMES` in `packages/discovery/src/credentials.ts`.

## Specs
- **S1** Add `OPENALEX_API_KEY` to `CREDENTIAL_NAMES` (keep the list sorted).
- **S2** `openalex()` in `packages/discovery/src/providers.ts` gets `optionalAuth: ["OPENALEX_API_KEY"]` and `authorize(url, credentials)`: when the key is present, add it as the `api_key` query parameter of the URL and return `{url: signed}`; when absent return `{url}` unchanged. The URL returned by `translate` and the URLs recorded in coverage `requests` must never contain the key (the run records the unsigned URL; the existing `authorize` flow already does this: assert it). An error message that echoes the signed URL must be redacted: `runDiscovery` already redacts values of the connector's `auth`/`optionalAuth` credentials; add a test with a thrown error containing the signed URL.
- **S3** The existing `mailto` option is unchanged and still goes in the unsigned URL.
- **S4** `discovery_credentials status` (harness) lists the new name automatically because it iterates `CREDENTIAL_NAMES`; add or adjust a harness test asserting `OPENALEX_API_KEY` appears in the status list as unset, and `searchProviders` with the key in `env` sends it (use `recordedHttp` capturing the requested URL) while the returned result and coverage do not contain it.

## Tasks
- **T1** | S1-S4 | test-first | tests first (in `packages/discovery/src/providers.test.ts` or a new `openalex-key.test.ts`, and `packages/harness/src/discovery-tools.test.ts`); observe them FAIL.
- **T2** | S1-S4 | implement until green.
- **T3** | docs | append a Log: RED line, GREEN counts (discovery and harness).

## Rules
Do NOT commit and do NOT push (the parent verifies and commits); no network; no new dependency; never print, search for or write any API key. Tests: `cd packages/discovery && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js | grep -E "^# (pass|fail)"` (discovery is 105 passing), `cd packages/harness && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js extensions/*.test.mjs | grep -E "^# (pass|fail)"` (harness is 199 passing), and `node_modules/.bin/biome check .` from the root: exactly 4 warnings and 2 infos, no errors.

## Log
- RED (tests first): discovery `# pass 106`, `# fail 4`; harness `# pass 198`, `# fail 2`.
- GREEN: discovery `# pass 110`, `# fail 0`; harness `# pass 200`, `# fail 0`.
- **Parent review, live**: discovery 110, harness 200 and lint (4 warnings and 2 infos) repeated by the parent. With the owner's OpenAlex key from the environment (never written to a file): 5 results, the key present in the request actually sent and absent from the run record; without a key, 2 results. Key valid: HTTP 200 and the `x-ratelimit-*` headers (daily credit limit) seen earlier.
