# ADR-0031 — Replace bibliometrics design-sample notices with held-record provenance

**Date:** T8 work unit (feature log owns chronology)
**Status:** Accepted intent for T8, subject to production parity and visual verification
**Implementation:** React integration authored; Node controller tests and TypeScript checked separately. Browser journeys, structural parity and light/dark screenshots were done on 2026-12-24 (`tests/ui/src/bibliometrics.spec.ts`, `parity.spec.ts`).
**Related:** ADR-0011, ADR-0013, ADR-0030; `odd/tasks/literature-completion.md`, S3–S4, S6–S9

## Context

The owner approved `docs/design/mockups/library-bibliometrics.html` as a dashboard and a single functional tab row. Its synthetic data and design-only notices cannot truthfully label held-library records. The original dashboard RPCs provide a single-library selection, real provider assertions, coverage, bounded work pages and complete retained networks. Additive project-wide RPCs are defined below for the project aggregate; existing single-library RPC semantics remain unchanged. This decision changes only the explicitly named sample/live boundary below, not the approved layout, typography, icons or analytical regions.

## Decision

Keep the canonical dashboard structure and its ten analytical blocks. Bind their values and choices to the typed read-only RPCs. Do not ship fixture calculations or labels. These exact elements differ:

| Element / canonical text | Live replacement or absence | Reason |
| --- | --- | --- |
| `.dashboard-sample`: “Design sample · 214 synthetic works. Interactive local fixture, not a live library or a backend availability claim.” | Absent | The renderer reads actual selected-library records; retaining this would falsely describe them as synthetic. |
| `#library-scope-note`: “Library context comes from the sidebar: thesis · sample. Collection, period and work kind refine this view.” | “Library context comes from the sidebar: {library name}. Collection, period and work kind refine this view.” | Names the selected library without claiming sample data. |
| `#library-context-unavailable`: “Other library contexts are unavailable in this mockup. Switching context keeps the active functional view; it never opens another tab.” | Absent when library selection is operational; inaccessible libraries keep their actual status explanation. | Real libraries are selectable, without opening library-instance tabs or leaving the functional view. |
| Year expansion link title: “Original full-library chart illustration; dashboard filters are not transferred” | Absent; the action expands the same production panel in place. It reads “Collapse chart and return to Bibliometrics” while expanded. | Never navigate to a static illustration or lose selection. |
| Year details: “The separate expanded-chart page is the original full-library illustration, not this filtered sample. Use the table for exact selected values.” | “The expanded chart uses this selection; returning preserves its filters.” | The live chart and table share one RPC result. |
| Citation provider date: “As of 2026-10-24 · fixture date” | “As of {date}”, “As of {from} – {to}”, or “No dated snapshots” | Dates come from retained provider assertions, not the clock or a fabricated time trend. |
| Provenance: “Fixture snapshots: OpenAlex and Crossref, 2026-10-24. Synthetic sample assembled for design; no provider requests or refresh happen here.” | “Stored snapshots: {provider}. {date range}. No provider requests or refresh happen here. {count} invalid records excluded.” | Held assertions do not imply provider completeness or live refresh. |
| Refresh explanation: “Unavailable in the mockup: no provider connection or backend is invoked.” | “Unavailable: no dashboard provider-snapshot refresh operation is available.” | The retained control is honestly unavailable through the shared unavailable helper. |
| Work modal heading “Sample works” / “Sample work details”; description “Design fixture only · no library mutation or live lookup” | Actual ranking label / “Work details”; status names selected-work total and library ID. “Previous page” and “Next page” operate only the RPC's bounded work pages. | Actual paged results cannot claim fixture scope or imply all matching works fit one response. Native dialog Close/Escape/focus behavior stays intact. |
| Export filenames/caption `bibliometrics-sample.json`, `network-sample.json`, “Synthetic design fixture, not current-library data” | `bibliometrics-selection.json`, `bibliometrics-network.json`; explicit selection/library/provider/date/coverage metadata | Export is actual held data. Selection export refuses observed library/project changes while paging; it does not claim a transactional snapshot. Network export contains the full retained model, not just displayed nodes. |

Collection IDs, available years, valid work-kind enum values and provider IDs are actual RPC choices, not copy exemptions for new categories. Without a collection-label API the ID remains visible with a title identifying it as a collection record. Work-kind labels preserve the backend meaning: Journal article, Preprint, Book, Book chapter, Dataset, Software, Other, Unknown. Unknown provider metadata is not a zero citation count.

Loading, empty and error states occupy the same regions rather than inventing data; export is disabled until its real input is available. The UI formats and plots server-calculated quantities only. Inaccessible library status is not silently replaced by another library's data. Requests are library-keyed; an old answer cannot be displayed under a new name.

## Options considered

- **Keep the design notices:** rejected because they would misrepresent real data and filtered expansion.
- **Ship the synthetic dashboard unchanged:** rejected; approval of its look does not authorize production fixture arithmetic.
- **Broaden this into a layout exception:** rejected. This ADR is not permission to omit controls, simplify charts, redesign References, replace the dock, or suppress arbitrary parity failures.

## Consequences

Positive: the accepted dashboard reports real held-record denominators and provenance without claiming unavailable refresh, inferred impact or transactional export consistency.

Negative: work details and exports may require several reads. A concurrent change refuses export; the person must retry. Provider metadata and collection labels may be missing. Dense real labels still require visual inspection in both themes.

## Compliance and reconsideration

### Project aggregate RPC contract (T15b)

The three additive methods are `project.bibliometrics`, `project.bibliometrics.works`, and `project.network`. Project scope is implicit; their selection, paging, and network controls match the corresponding `library.*` operations, except that `collectionId` is qualified as `<libraryId>::<collectionRecordId>`.

| Contract | Behavior |
| --- | --- |
| Project membership | Read only the validated, ordered `project.yaml` library path. Registered libraries outside that path never contribute. |
| Unavailable libraries | Keep readable libraries, set `selectionStatus` to `incomplete`, and enumerate each omission by `libraryId`. Omission reasons are generic and do not expose underlying filesystem errors or paths. |
| Work identity | Deduplicate by normalized DOI or exact OpenAlex ID, never title. The first matching record in project order supplies all analyzed metadata. |
| Duplicate provenance | Work-page rows retain each duplicate's own library/source/reference and its winner's library/source/reference. Network attribution is limited to document nodes in that graph, with the same winner/duplicate mapping; work pages do not return an unbounded project-wide attribution list. |
| Collections | Filters match exactly one library-qualified collection. Equal local collection IDs in different libraries remain distinct. |
| Ranking and graphs | Compute totals, rankings, pagination and network limits over the deduplicated merged catalog, not merged per-library pages. Document nodes expose winning library/source/qualified-reference attribution; graph links keep node IDs so they join to the attributed nodes. |
| Capacity | Apply the existing interactive model limits to project-wide catalog totals and the existing 8 MiB response ceiling; reject oversized requests rather than silently truncating analytic inputs. |
| Compatibility | `library.bibliometrics`, `library.bibliometrics.works` and `library.network` retain their original single-library request/response behavior. |

Complies with the single-library/single-functional-row direction and the held-record semantics of ADR-0011/0030. No canonical mockup is modified and no blanket parity allowance is authorized. Reconsider the unavailable refresh wording or ID fallback only when a real RPC exposes that capability. Parent acceptance requires the structural parity gate and inspected light/dark app-versus-mockup screenshots; this document is not that evidence.
