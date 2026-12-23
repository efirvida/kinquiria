/** The "propose themes" protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { array, bool, int, nonEmpty, object, oneOf } from "./schema.js";

const libraryId = nonEmpty();
const proposalState = oneOf(["pending", "accepted", "rejected"] as const);

export const THEME_PROPOSALS_METHODS = {
  /**
   * Starts a background agent task that reads the library's keywords (with how many sources print
   * each), a sample of its titles and abstracts and its current themes, and proposes NEW themes: name,
   * optional parent, definition, the keywords it includes and quotes of sources as evidence (an
   * abstention is allowed). No theme is saved: proposals wait in `taxonomy.themes.list`.
   * `sourceRefs` (at most 25 qualified refs) restricts the sample; absent, the sample is the first 25
   * sources of the library, those with an abstract first; with `withoutTheme`, only of the sources no
   * theme has, confirmed or proposed. `keywordCount` is how many keywords it was
   * given (the most used 200 at most), `sampleCount` how many sources it was shown. `taskId` is the
   * agent session: progress arrives as `agent.state` / `agent.item`, the proposals as
   * `vocabulary.proposals.changed`. Errors: `agent_unavailable` (no model reachable; the message says
   * what to do in Settings), `not_found` (no keyword, or a ref that is not a source of the library),
   * `read_only_library`, `invalid_params` (more than 25 refs).
   */
  "taxonomy.themes.ask": {
    params: object({}, { sourceRefs: array(nonEmpty()), withoutTheme: bool(), libraryId }),
    result: object({ taskId: nonEmpty(), keywordCount: int(), sampleCount: int() }),
  },
  /**
   * The theme proposals of one library (absent: every library), oldest first. `includes` and
   * `excludes` are keyword normal forms of the library, as `taxonomy.theme.save` takes them;
   * `parentThemeId` is a theme id of the taxonomy. A proposal is `accepted` when a person saved a
   * theme from it (`taxonomy.theme.save` with its `proposalId`) and `rejected` when a person rejected it.
   */
  "taxonomy.themes.list": {
    params: object({}, { libraryId, state: proposalState }),
    result: object({
      proposals: array(
        object(
          {
            id: nonEmpty(),
            libraryId: nonEmpty(),
            name: nonEmpty(),
            definition: nonEmpty(),
            includes: array(nonEmpty()),
            rationale: nonEmpty(),
            evidence: array(
              object({
                ref: nonEmpty(),
                field: oneOf(["title", "abstract", "venue", "subjects"] as const),
                quote: nonEmpty(),
              }),
            ),
            model: nonEmpty(),
            ts: nonEmpty(),
            state: proposalState,
          },
          {
            parentThemeId: nonEmpty(),
            excludes: array(nonEmpty()),
            decidedBy: nonEmpty(),
            decidedTs: nonEmpty(),
            /** The theme a person saved from it. */
            themeId: nonEmpty(),
          },
        ),
      ),
    }),
  },
  /**
   * A person rejects a pending proposal; the rejection is logged with who and when, and the same
   * proposal (its name) is not proposed again. Errors: `not_found` (no pending proposal with that
   * id), `read_only_library`.
   */
  "taxonomy.themes.reject": {
    params: object({ id: nonEmpty() }, { libraryId }),
    result: object({}),
  },
  /**
   * A person undoes their decision: the proposal is pending again, and the change is logged. A theme saved from it
   * stays; `taxonomy.theme.delete` takes it out. Errors: `not_found` (no decided proposal with that id), `read_only_library`.
   */
  "taxonomy.themes.reopen": {
    params: object({ id: nonEmpty() }, { libraryId }),
    result: object({}),
  },
} as const;
