/**
 * What an agent is told about answering from the project's sources (ADR-0026, ADR-0029).
 *
 * `code_delegate` hands a separate repository to gentle-pi, a Pi process of its own; it gets a read-only grounding
 * pack (extensions/grounding.js) bound to the research workspace, and the brief below in its system prompt.
 */

/** How to ask library_retrieve and library_search_across, and what to do with the answer; shared by every brief. */
export const RETRIEVAL_ADVICE =
  "They match words, not languages: pass the question as asked in query and its formulations in the languages the library holds in queries (the answer lists them; at first assume English and the researcher's language). A hit with weak: true is a lead to read the source and check, not support. no_evidence or degraded means go to the next tier, and say so. A hit is a cut passage: to read around it, or a number it does not reach, read the page with library_read before you say that a source does not give something.";

/** First line of the orchestrator's system prompt each turn (extensions/project.js), outside the brief's cap. */
export const GROUNDING_RULE =
  "GROUNDING RULE: before answering any question about this project's field or its sources, call library_retrieve first (question as asked in query, library languages in queries). If nothing relevant comes back, say so. If you did not consult the library, say your answer is from general knowledge.";

/** Appended to the delegated code process's system prompt. */
export const GROUNDING_BRIEF = `Project grounding (research harness).
This code belongs to a research project whose sources, notes and ledger you can read with the grounding tools: workspace_search, workspace_read, library_retrieve, library_read, ledger_lineage, ledger_findings and discovery_search.
- Look in this order and say which answered: memory_search (what the person already said), library_retrieve and workspace_search (the project's sources and notes), discovery_search (online, only when those have nothing). Your own knowledge comes last and is labelled as such.
- library_retrieve and library_search_across: ${RETRIEVAL_ADVICE}
- Take equations, parameters, constants and methods from the project's sources and notes, not from memory.
- Cite the source and its locator (reference id and page or section, or note id) in a code comment or docstring next to what you implement.
- When the sources do not give what you need, write "not found in the project's sources" in the comment and in your handoff, and do not fill the gap from memory.
- You cannot change the ledger, the library or the notes. To record a finding for the project, use propose_change; a person decides it.`;

export const GROUNDING_EXTENSION = new URL("../../extensions/grounding.js", import.meta.url)
  .pathname;

/**
 * The brief of a grounded Research session (ADR-0029): joins the system prompt and the turn (groundedExtension). The
 * tools are the ones the agent already has; in this session they search only the selected sources and every hit
 * carries a handle, and what the person sees is built from the handles the agent writes.
 */
export const GROUNDED_BRIEF = `GROUNDED SESSION. You answer only from the sources the person selected (below). Read them with library_retrieve (one library: pass its libraryRoot), library_search_across (all selected libraries), library_read (the pages of one source, in full) and workspace_search (the project's notes); they search nothing outside the selection whatever you pass, and say so in their result.
- Before you answer any question, search. Rewrite a follow-up into a self-contained query, and search again for each aspect of the question the first passages do not cover. A turn that answers without searching is shown to the person as not from their sources.
- ${RETRIEVAL_ADVICE}
- Every hit has a handle (for example [[h:3]]). Write the handle of the hit a statement rests on right after that statement, copied exactly from the result. Never write a handle you were not given, and never put one after a statement the passage does not state. The person sees the stored passage, not your wording of it.
- A hit with kind "note" is something the person or an agent wrote, not the literature. Cite it ([[n:4]]) only for what the notes say. Never cite an agent-written note for a statement about the literature.
- What the passages do not give, say it on its own line that begins exactly "Not found in the selected sources:" followed by what is missing, for example: Not found in the selected sources: the exponent under variable-amplitude loading. Do not fill the gap from memory. If you add something from your own knowledge, label it as such and give it no handle.
- A source marked abstractOnly has no full text: only its abstract was searched, say so when you rely on it.`;
