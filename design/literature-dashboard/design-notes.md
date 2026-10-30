# Bibliometrics · selection → evidence → connections

Feature: `odd/tasks/literature-completion.md`, T2; design coverage S3–S4, S6–S8. This replaces the rejected two-plot dashboard content, not the shell. Production implementation, parity and screenshot acceptance are not delivered by this artifact.

## Direction and review

One direction, intended viewport **1600 × 1000**, with natural vertical scrolling inside the preserved shell. Five compact selection KPIs precede production/type/venue analysis; people and affiliation rankings follow; keywords and provider citation snapshots lead into networks and provenance. Ten analytical blocks use a combination of compact rankings, a production figure, a citation table/distribution and a network explorer rather than identical oversized chart cards.

Canvas: `01-dashboard.html` — **Selection → evidence → connections**. Tradeoff: broad overview and honest denominators in the existing sidebar/dock width; detailed analysis continues below the fold. The preview inlines the canonical local CSS, tokens, theme controller and notification controller; no external asset requests, iframe, font downloads or chart dependencies. IBM Plex is declared first, with exact source fallback stacks. The canonical page retains its existing Google Fonts resource unchanged. Consequently offline and canonical text metrics may differ if IBM Plex is not installed locally. Rendering must be inspected by the parent in both themes.

`/gentle:design open literature-dashboard` opens the canvas when that tool is available. No canvas/browser tool was available to this worker; no canvas URL, screenshots, rendered comparison, axe result or production parity result is claimed.

## Original preserved inventory

- Title bar: geometric mark, product lockup, project switch, Search everything / ⌘K hint, theme button and System/Light/Dark radio menu. Theme: stored/query/system states; arrows, Home/End, Escape, Tab and outside click.
- Activity rail: Agent, Files, Manuscripts, Library, Maps and notes, Notebooks, Ledger, Environments, Settings.
- Library side panel: add reference, library/collection tree with original counts; Discover / Search literature; Vocabulary / Keywords, Review queue, Taxonomy, Keyword map; saved searches.
- Main, superseded by S8: open thesis and saved-search tabs plus a separate References / Bibliometrics row. Those instance/search tabs and their close affordances are removed. References remains chart-free; its filters/table/dock are preserved.
- Superseded content: Publications per year and Co-citation cards, original decorative cluster legend, export triggers. The owner requested a replacement of this content layout. The year expansion link and network expand/Fit/Escape capabilities remain.
- Reference dock: Agent, Reference, Review, Claim tabs; metadata, ORCID tooltips, identifiers/copy controls, citation snapshot, abstract Show more/less, keyword chips/add states, full text and PDF/DOI/replace/attach actions, notes, Used in, Ask the agent. Agent dock: trace disclosures, import confirmation, composer/model/thinking controls. Existing `#two-files` and `#no-fulltext` states retained. No new backend capability is implied by this inherited shell.
- Status bar: library/records, missing year, kernel/environment, sandbox. Shared notification injection remains: bell/badge, All/Agent/App/Failed filters, Mark all read, Needs you/Running/Earlier groups, Tasks drawer and close/escape behavior.

## New block / control / state inventory

| Region | Controls and states |
|---|---|
| Context | Sidebar alone selects the library (thesis sample; other contexts honestly unavailable with an in-words reason); collection, period, work kind, Reset; polite selected-work/missing-year count; JSON selection export |
| KPI strip | Selected distinct works, dated period, represented author identities with authorship denominator, distinct declared venues with coverage, selected-provider snapshot coverage |
| Production | Inline SVG and exact-value table disclosure; preserved link to separate original full-library year illustration, explicitly **not** carrying dashboard filters |
| Document types | Known kinds plus Unknown; clicking a kind re-scopes every panel |
| Sources/venues | All fixture venues ranked; each opens a modal containing its selected sample works |
| Productive authors | Top five represented identities; drill to works, retaining version-level authorship counts |
| Institutions | Authorship-based ranking and selected-work drill-down |
| Countries | Affiliation-country ranking, no ornamental map or nationality inference; selected-work drill-down |
| Keyword themes | All normal-form keywords and distinct-source frequencies; drill to matching works; no project concept expansion |
| Citation snapshots | OpenAlex/Crossref select shared by KPI, ranking, distribution and coverage; top-five work details; zero/1–9/10–49/50–99/100+ bands; missing counts remain separate |
| Network | Five kinds; co-author entity Author/Organisation/Country; entity disabled for other kinds with words naming actual nodes; Full/Fractional; occurrence and strength thresholds; Fit; expand/restore; full model JSON export; retained nodes/links disclosure |
| Provenance | Field coverage table; units, missingness and provider completeness explanation; Refresh snapshots disabled, `aria-disabled`, with explicit mockup/backend reason |

Network states: default co-citation; no nodes when thresholds/filters eliminate them; top 20 retained nodes displayed (first six labelled to limit collisions), all retained data inspectable/exportable; dropped-by-threshold accounting is separate from omitted-for-display counts. Node size encodes source occurrences, not external citations; circular position is a schematic, not a geographic or inferred community claim. Focus figure and use +/− or arrows to zoom/pan; Fit resets. Expand hides sidebar/dock and other dashboard content without removing it; Escape restores previous dashboard scroll and focuses the toggle. Notification/theme/task overlays have Escape priority. Native modal details have a Close action and Escape; default focus/return focus is browser-managed and needs real-browser inspection.

## Single-level functional navigation · S8

One workbench tablist, **References · Bibliometrics · Libraries · Same work · Import**, replaces the open-library/saved-search row on References, Bibliometrics, the expanded-year chart, manager, folder import and Discover. All five entries are real canonical links, never library instances or closeable documents:

| Function | Canonical target | Current state |
|---|---|---|
| References | `library.html` | References page |
| Bibliometrics | `library-bibliometrics.html` | Dashboard and expanded-year chart |
| Libraries | `library-manager.html#libraries` | Manager default / Libraries hash |
| Same work | `library-manager.html#same-work` | Same work hash, synchronized on load and hash/back-forward changes |
| Import | `folder-import.html` | Folder import page |

Links expose `role="tab"`, `aria-selected` and consistent `aria-current="page"`; manager links control their existing local panels. Left/Right and Home/End move focus with one tab stop; Enter follows the real link. Discover remains a sidebar route outside these five functions, so its functional row has **no** current/selected link (References is the entry focus stop). Its **Ask the agent / From sources / Build the query** task modes are unchanged, not another workbench level. Dock tablists are also unchanged.

The sidebar has one active library, thesis; the dashboard no longer offers a Library select. Alternate contexts stay visible but `aria-disabled` with a visible explanation: this mockup contains no alternate catalogs. No switch is faked, no tabs are opened, and the active functional view must be retained when a real library switch is implemented. Manager/import sidebar thesis context is marked current; registry, path configuration and Same work metadata remain project-wide, not simultaneous open libraries. Manager removal actions unregister/project-path configuration; they are not close-library affordances and remain intact. Discover's sidebar selection and expanded-year title, Collapse, analytical controls/export/Escape are preserved. The previous independently unverified early-Escape timing is not fixed or claimed here.

`navigation.js` is the shared inline functional-navigation controller. `build.py` generates the row/controller across all six canonical mockups and the self-contained dashboard preview, including canonical sibling links with manager hashes. Shared layout additions are scoped to `.literature-main > .library-views`; unavailable sidebar styling uses the Literature-specific explanation ID. No production route or component changes.

## Units and denominator contract

| Metric | Unit | Denominator / missing |
|---|---|---|
| Selected works | Distinct SourceRecord-like works | All matches, including undated works unless a period is selected |
| Period / production | Earliest parsable issued year, once/source | Selected works; undated explicit, never assigned a guessed year |
| Represented authors | Distinct author IDs | Version-level authorships of selected works; no author-name identity merging |
| Productive authors | Version-level authorship records | All selected authorships; none excluded; repeated versions count again; not unique papers |
| Document types | One source work per work kind | All selected works; Unknown explicit |
| Venues | Source works with a declared container | Selected works; fixture has one venue per work across its versions; missing explicit. Production needs a declared policy for multiple containers rather than silently choosing one |
| Institutions | Once/institution/authorship | Selected version-level authorships; no-affiliation missing; multiple affiliations may overlap in real data |
| Countries | Once/affiliation country/authorship | Selected authorships; missing-country separate; not nationality |
| Keywords | Distinct sources per normal form | Selected works; no usable keyword missing; rows overlap, no approved-concept or project-taxonomy substitution |
| Citation ranking | Provider cited-by assertion | Only selected works with the chosen provider's snapshot dated 2026-10-24; missing is not zero |
| Citation distribution | Works in each selected-provider count band | Same snapshot-covered works as ranking; never sums providers or invents a citation time series |
| Network node weight | Source occurrences before thresholds | Selected sources; requested entity-field/references coverage explicit |
| Network strength | Full or fractional pair contribution | Full pairs 1; fractional pairs 1/(n−1); citation 1/outdegree; coupling 1/(selected citing sources−1). Citation endpoints restricted to selection; stored-reference outdegree still includes external targets |
| Network coverage | Counted/missing source works | Selected sources; thresholds additionally report dropped items and links; display limit separately reports omitted nodes/links |
| Quality table | Counted / selected works; missing works | Field-specific coverage; authorship denominators appear in the affiliation panels, not mixed into this work-level table |

No h-index, normalized impact, citation time trend, geographic coordinates or inferred communities are shown. All fixture snapshots share an explicit as-of date; no 'live/current library' label appears.

## Fixture and capability provenance

`dashboard.js` is the single pure fixture/calculation source plus the view handlers. `build.py` inserts that script and dashboard markup into the canonical page, synchronizes functional navigation across the six Literature mockups, and copies shared assets inline into the preview; it writes only the allowed design surfaces. `verify.mjs` writes nothing and uses a DOM/event double, never a browser.

The synthetic library has 214 distinct works, 202 with years and 12 without. Its year distribution matches the existing full-library illustration: 2013–2026 counts 5, 8, 11, 14, 17, 21, 24, 23, 28, 19, 14, 10, 6, 2 (sum 202). Collections are overlapping source memberships matching the original tree: 61, 47, 18, 39. Some works have two versions; author rankings therefore intentionally differ from unique-source counts. Fixture affiliation entries are single and resolved where present; missing affiliations and missing countries are independently represented. Normal-form keywords are deduplicated per source. Snapshot absence, zero counts and differing provider counts are distinct.

Backend evidence, not a claim of UI/RPC availability:
- `packages/library/src/bibliometrics.ts`: earliest parsable year, version authorships, normal-form keyword source counts, institution/country authorship coverage.
- `packages/library/src/networks.ts`: five kinds, co-author entities, full/fractional semantics, thresholds, missing/dropped accounting; completeness unknown.
- `packages/library/src/records.ts`: source workKind/collectionIds, version issued/container, authorship affiliations, descriptor provider/asOf/count fields. Source/venue/type coverage can be derived; no production query was added.
- ADR-0011 decisions 7–11; ADR-0013 decisions 9, 15–16; ADR-0030 decision 10: source metadata versus project-local vocabulary scope.

## Source token sync

Not a proposed starter. `design/system.md` records exact declarations and source paths; `design/system.html` renders token swatches, typography, spacing, radii, elevation and core control roles, with a light/dark toggle.

| Source | Count |
|---|---:|
| `docs/design/tokens.css` default root | 82 tokens: 47 color/derived-color, 15 typography, 7 spacing, 5 shape/elevation/focus, 5 layout, 3 motion |
| `docs/design/mockups/notebook.css` | 5 additional derived syntax-color tokens |
| `docs/design/mockups/notifications.css` | 2 root layout tokens (`--drawer-h: 276px`, `--nc-w: 380px`); 2 scoped `--bar` semantic assignments, not new palette tokens |

All theme overrides are copied verbatim from `tokens.css`, including system-dark and reduced-motion rules. Dashboard styles introduce no hex colors, fonts or custom design tokens. Used color tokens: paper, surface, sunken, border, border-strong, ink, ink-muted, ink-faint, primary, primary-soft, series-1, series-2, series-3, series-8. New dashboard SVG/text uses font-sans; preserved shell also uses font-serif/font-mono. Fallback stacks are the source declarations, not substitutes invented for this design.

## Verification evidence and limits

Prior dashboard verification (before S8): `node design/literature-dashboard/verify.mjs` passed **4,626 assertions**, 75 filter combinations × 2 providers; 750 networks plus threshold accounting; independent tiny-network meanings; manifest/navigation/resource integrity, no preview external assets, exact theme/font tokens, ten blocks, inline syntax, empty/reset/provider/drill/maximize/Escape/Fit/keyboard state checks. First run exposed a navigation-normalization error in the verification expectation; second exposed a fixture year total error; the expectation and source year array were corrected, then the final run passed. No RED/GREEN claim: this is design-only structural/functional verification.

S8 correction verification: `python3 design/literature-dashboard/build.py` ran once with a 30-second timeout and exited 0, stdout `Canonical dashboard + offline canvas + manifest assembled.`, stderr empty. `node design/literature-dashboard/verify.mjs` ran once with a 30-second timeout and exited 1 with `AssertionError [ERR_ASSERTION]: Discover sidebar route library-chart.html`; stdout was empty and the final assertion count was not emitted. All six-page navigation/link/current/icon/inline-syntax checks before that assertion completed. The assertion incorrectly required a Discover sidebar route on the expanded-year page, which did not previously have one. It was narrowed to References/Bibliometrics, preserving the actual existing routes, but was **not rerun** because this task explicitly permits one build and one verifier run only. The later DOM-double/hash checks and existing arithmetic/network suite did not execute in this S8 run. Prior 4,626-assertion evidence is historical, not a passing S8 run. Parent must authorize/run fresh verification before acceptance. This is design-only structural/functional checking, not a meaningful RED/GREEN behavior cycle; runner invocation count follows the explicit task constraint.

No browser was available. Parent must inspect canonical and preview at 1600×1000 in light/dark, scroll every section, check graph label spacing, native select/modal focus and theme/notification overlays, and own screenshot review. Production remains unchanged, so production parity is neither run nor expected to establish design acceptance yet. The standalone expanded-year page changes only its navigation/sidebar-context presentation and retains its previous independently unverified early-Escape timing behavior. Unrelated pre-existing dirty files and `.playwright-mcp/` were not changed by this work.

Task mirror: Engram observation **3092**, topic `odd/literature-completion/tasks`, project `kinquiria`; document/log reconciliation remains parent-owned.

## S13 / T11 · independent analytical stacks

Owner-authorized layout revision only: Production & sources now places year → venues in the first stack and document types in the second. People & affiliations places authors in the first stack and institutions → countries in the second. Subjects retains its keyword/citation pair. Group headings, all ten panels, controls and labels remain; networks and provenance remain full width. The first stack is read/tabbed top-to-bottom before the second, in both canonical markup and React; the existing ≤1400px breakpoint collapses the stacks in that same DOM order. Ranking lists within the narrowed venue/author cards read vertically rather than adding nested columns. No keyword limit was chosen: the owner's literal `b` remains unresolved, and keyword slicing is unchanged.

`build.py` now refreshes only the canonical dashboard script and `01-dashboard.html`; the older six-page generation descriptions above are historical. Its narrowed write scope was preserved. No new color/font tokens: the revision uses the existing s-3 gap, existing two-column ratio, IBM Plex font stacks and inherited light/dark tokens.

Public-browser content-height test: synthetic public RPC rows produce genuinely wrapped author labels and thirty document kinds, without injected heights. RED failed in both themes with a 958.828125px year→venue gap instead of 12px; GREEN passes both left and right same-column geometry assertions. Preservation checks pass for ten panels/five headings, full-width network/provenance, single-column geometry/DOM order, year/network expansion and Escape/focus restoration. App typecheck and 68 unit tests pass; targeted dashboard browser regression suite passes 16/16, excluding the explicitly deferred network-transform scenario in both themes. No shared command/parser code changed, so CLI differential checks do not apply.

Visual capture now includes group-aligned production/people/subjects images as well as top/middle/bottom, for app/mockup and both themes under `tests/ui/test-results/literature-visual/`. Worker inspected production and people pairs in both themes: independent stacks and the same card widths/gaps are visible. Remaining visible differences include actual fixture records versus synthetic mockup records (counts, rankings, chart labels/bars, notes and heights), empty app reference dock versus populated sample dock, differing sidebar collections/counts/saved searches, project/product/status/notification text and indicators, and live provider-unavailable state versus sample snapshots. Shorter stacks still have trailing whitespace before the next full-width group heading; group boundaries are retained, not interleaved. These images are review evidence, not final visual acceptance. Parent must inspect the artifacts and refresh the canvas.

Structural parity remains failing in both themes (51 missing / 6 extra): differences include inherited dock/shell controls, year link versus live expansion button, provider metadata state, and connected sample nodes versus the honest no-relations live fixture. No ADR or parity allowance was changed; resolving those differences is outside this layout-only revision. S13 layout has browser evidence, but S13 keyword limit and final feature acceptance remain pending.

## S14 / T11 · global columns and top-ten keywords (supersedes per-group S13 layout)

Owner selected ten keywords and independent columns throughout the dashboard. The first global column contains Production & sources (year → venues), then Subjects & citation snapshots (keywords → citations). The second contains document types followed immediately by People & affiliations (authors → institutions → countries). Existing headings sit inside those columns; no analytical section waits for the opposite column. Network and provenance remain full width below both analytical columns. DOM/tab order traverses the first column, then the second, then network/provenance, and is unchanged at the responsive single-column breakpoint. No extra control or heading was introduced.

Only the displayed keyword ranking uses the existing Ranking top parameter, set to 10. Existing domain order already ranks by actual selected-work frequency and deterministic normal-form tie order; no second sorting implementation or backend change was added. The canonical fixture uses its existing rank function before slicing. Coverage, work drill queries, summary data and selection export remain complete. The existing Top N denominator copy now says Top 10 for keywords in both sources. No tokens or font families changed; source IBM Plex Sans/Serif/Mono and all inherited color tokens remain intact.

Public-browser RED: global authors remained in the left column rather than continuing below right-column types (328px versus 827.71875px x coordinate); actual seventeen-keyword fixture rendered seventeen instead of ten. Fixture setup first failed because a BibTeX article lacked its closing brace, which was corrected before claiming the keyword behavior RED. GREEN: all eight layout/keyword/preservation scenarios pass across both themes, including independent heading spacing below types, naturally unequal content heights, exact top-ten order/counts and tied frequencies, 15/15 keyword coverage, full fifteen-work drill, full seventeen-row summary export and omitted-keyword public query, reset, ten cards, five headings, responsive/full-width geometry and expansion/Escape focus restoration. App typecheck and 68 tests pass. No shared command code changed; differential CLI verification does not apply. Previous network-transform timeout scenarios were not run.

Parity remains failing at the same 51 missing / 6 extra in each theme; no allowances or ADRs changed. Capture artifacts remain under tests/ui/test-results/literature-visual with app/mockup × light/dark × top/production/people/subjects/middle/bottom. Parent owns final screenshot acceptance and canvas refresh. The earlier per-group keyword-pending/trailing-group-boundary limitations above are historical, not this revision's verdict.

