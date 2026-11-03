/** The "Ask the agent for variants" protocol schema. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { nonEmpty, object } from "./schema.js";

export const KEYWORD_VARIANTS_METHODS = {
  /**
   * Starts a background agent task that looks for labels of this library that are the same concept as
   * a keyword or preferred term, and records each as a proposal in the review queue. It binds nothing.
   * `normalForm` is the keyword's (or a preferred term's) normal form; `libraryId` names the library the
   * proposals go to (ADR-0038); absent, the project's destination library. A read-only library is `read_only_library`. `taskId` is the id of the task's agent session:
   * its progress arrives as `agent.state` / `agent.item` events, and the proposals as
   * `vocabulary.proposals.changed`. Errors: `agent_unavailable` (no model reachable, the message says
   * what to do in Settings), `not_found` (no source in scope prints the keyword), `invalid_params`.
   */
  "keywords.variants.ask": {
    params: object({ normalForm: nonEmpty() }, { libraryId: nonEmpty() }),
    result: object({ taskId: nonEmpty() }),
  },
} as const;
