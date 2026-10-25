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

- **Read the issue first:** `gh issue view <N> --repo efirvida/gentle-science` (read only; never comment, edit or close an issue). Its acceptance criteria are the spec, together with the ADRs it cites in `docs/decisions/`.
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
