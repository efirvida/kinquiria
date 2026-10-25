# Bibliometric networks with denominators and VOSviewer export (#180)

Implement issue **#180**. Read it first with `gh issue view 180 --repo efirvida/gentle-science`; do not comment on or edit the issue. Its acceptance criteria are the spec.

## Allowed edit surfaces

packages/library/src/**
packages/harness/**
odd/tasks/bibliometric-networks.md

## Rules

- **Builders:** one builder per network kind, in `packages/library/src`, next to `bibliometrics.ts`. Each returns items, weighted links and a coverage report (what was counted, what was missing and why). No model, no network.
- **Counting:** full and fractional counting, with thresholds that report what they dropped.
- **Citation networks:** co-citation and bibliographic coupling come from `CitationEdge`, and report how many sources had no stored references.
- **Keyword co-occurrence** declares its expansion (`none`, `normal-form` or `concepts`) and never expands through a pending proposal. The catalog's `concepts` already holds only the bindings in force.
- **Export:** VOSviewer JSON (`network.items`, `network.links`, optional cluster, x, y and weights, `config`) and VOSviewer map and network text files, using the documented columns. Check the structure in VOSviewer's documentation if you can reach it; otherwise follow the issue's description, and say which you used.
- **Agent tools:** read-only, lazy, following `packages/harness/src/library-tools.ts`.
- **Test-first** for every behaviour. No network installs; do not change `pnpm-lock.yaml`.
- **Checks:**
  - `node_modules/.bin/tsc --build`;
  - `node --test packages/library/dist/*.test.js packages/harness/dist/*.test.js packages/harness/extensions/*.test.mjs`;
  - `node_modules/.bin/biome check .`, which must stay at 4 warnings and 2 infos.
- Do not commit. Fill `## Observed` with what was built, the RED and GREEN evidence, and what is open.

## Observed

### Built

- Pure `buildCoauthorship`, `buildKeywordCooccurrence`, `buildCitation`,
  `buildCocitation` and `buildBibliographicCoupling` views in `networks.ts`, exported
  from the library entry point. No model calls, network requests or library writes.
- Each accepts `collectionId` (otherwise the whole library), `counting` (`full` by
  default), `minOccurrences` and `minLinkStrength` (both default to zero). Invalid
  counting choices or negative/non-finite thresholds throw. Threshold equality is
  retained. Item weights are distinct source occurrences, not fractional weights.
- Coauthorship supports `author`, `organisation` and `country`. Only author-role
  authorships participate; versions and repeated affiliations are deduplicated per
  source. Organisations require a stated ROR or a person's decision in force;
  unresolved free text is counted in coverage rather than silently identified.
- Keywords declare `none`, `normal-form` or `concepts`; concepts replace bound
  labels using only the catalog's bindings in force, retaining unbound raw labels.
  Pending proposals are inert.
- Citation kinds support `document`, `source` (journal) and `author`. Journals use
  exact stored version container strings, without inferred journal identity.
  Repeated citation edges across mentions/versions count once per source pair.
  Network endpoints are restricted to the selected sources. Coupling can share
  references outside the selection; co-citation follows selected citing sources.
- Full pair counting contributes 1 per distinct pair. Fractional coauthorship and
  keyword pairs contribute `1/(n-1)` for `n` entities on a source. Co-citation uses
  `1/(reference count-1)` per citing source. Coupling uses
  `1/(selected citing source count-1)` per shared reference. Fractional citation
  contributes `1/outdegree` (including all stored references); projection to
  author/journal endpoint pairs divides that share by the endpoint cross-product.
  Links are undirected; reciprocal citations sum and self-links are omitted.
- Coverage is pre-threshold: `counted + missing = denominator` (selected sources),
  with disjoint missing reasons and separate dropped-item/link totals. Citation
  kinds explicitly count sources with no stored references as missing, never as
  observed zero-reference bibliographies. Unresolved affiliation occurrences and
  provider imports declaring fewer returned records than entries (or no coverage)
  are reported separately. Provider completeness remains explicitly unknown:
  current records cannot establish that a reference list/provider was complete.
- `exportVOSviewerJSON` returns `network.items` with numeric ids, labels, named
  occurrence weights and optional cluster/x/y; links carry source_id, target_id
  and strength; config carries the description. `exportVOSviewerText` returns a
  headed map (`id`, `label`, `weight<Occurrences>`, optional `cluster`, `x`, `y`)
  and a headerless three-column network (`id`, `id`, strength), with shared ids.
  Text labels are quoted/escaped and multiline/tab content is flattened. Keep
  the returned companion description with both text files: it carries counting,
  thresholds and the source denominator, as does the JSON config description.
- Lazy, sequential, read-only `library_network` / `library_network_export` tools
  are discoverable as `lit.network` / `lit.network_export`. They return views or
  export strings; they do not create export files. Their schemas describe defaults,
  scope, supported entities, expansion and counting semantics.

### RED and GREEN evidence

- RED: after adding builder tests, `node_modules/.bin/tsc --build` failed because
  `networks.js` did not exist. Export/tool tests likewise failed compilation for
  missing `vosviewer.js` and unrecognized `network` / `network_export` queries.
  `node --test packages/harness/extensions/library.test.mjs` observed three failing
  assertions for absent tool registration/discovery before implementation.
- GREEN: the focused network/export/library-tool/extension tests passed. Fixtures
  check three-author weights (1 full, 0.5 fractional), every document link in the
  citation fixtures, three-way co-citation/coupling shares, author/journal
  projections, deduplication, thresholds, missing-reference falsification,
  affiliation decisions, inert proposals, export structure/counts/columns and
  unchanged library files. Existing query and lazy-tool behavior remains green.
- Final checks: `node_modules/.bin/tsc --build` passed;
  `node --test packages/library/dist/*.test.js packages/harness/dist/*.test.js packages/harness/extensions/*.test.mjs`
  passed (737 reported tests, no failures).
- Final `node_modules/.bin/biome check .` remains failing on one formatting-only
  assertion at `packages/library/src/networks.test.ts:233`: Biome wants the
  `assert.deepEqual` call split across four lines. It reports exactly the baseline
  4 warnings and 2 infos plus this one formatting error. Implementation handoff is
  partial; the bounded correction attempts are exhausted. No functional check is
  failing.

### Open / limitations

- Export structure follows the issue's permitted fallback description, not a
  fetched VOSviewer schema/manual. No live VOSviewer import was performed.
- No layout, clustering, term extraction or import support was added. Callers may
  supply existing cluster/coordinate fields for export.
- No dependency, lockfile, git staging or commit changes. The task file was already
  untracked and is retained. No base-commit differential runner was authorized;
  preservation evidence comes from existing public-interface tests and the suite.

