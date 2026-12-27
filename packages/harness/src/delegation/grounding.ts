/**
 * What an agent is told about answering from the project's sources (ADR-0026, ADR-0029).
 *
 * `code_delegate` hands a separate repository to gentle-pi, a Pi process of its own; it gets a read-only grounding
 * pack (extensions/grounding.js) bound to the research workspace, and the brief below in its system prompt.
 */

import { fileURLToPath } from "node:url";

/** How to ask library_retrieve and library_search_across, and what to do with the answer; shared by every brief. */
export const RETRIEVAL_ADVICE =
  "They match words, not languages: pass the question as asked in query and its formulations in the languages the library holds in queries (the answer lists them; at first assume English and the researcher's language). A hit with weak: true is a lead to read the source and check, not support. no_evidence, or a part of the question that no passage supports, is a gap: search again for it with cited: true, then go to the next tier, and say so. A hit is a cut passage: to read around it, or a number it does not reach, read the page with library_read before you say that a source does not give something.";

/**
 * What to do with a gap, given with the answer of a search that found nothing firm: at the moment it is needed, and in the
 * order that the person asked for. Inference is the last step, and it is said.
 */
export const GAP_STEPS =
  "The library does not support an answer to this. If it is general knowledge (arithmetic, a textbook definition, how a program is used), just answer. If it is a scientific statement, do not infer it yet: 1. Say which part of the question has no support. 2. Read `cited`, when it is here: works that the library's own sources cite about it; one with `held` is in the library, so read it with library_read. 3. Search the literature for that part with discover_run, in English, with the titles in `cited` among the queries. 4. Read the abstracts of the best results with discover_get, and propose those that would fill the gap with discover_propose: the person sees them under your answer and adds the ones they want. What you say from an abstract, say that it is from an abstract of a work that is not in the library, with its DOI. 5. If you still infer, say that it is an inference and from what. If the person asked for no online search, or it is not possible, say so and stop at step 2.";

/**
 * First line of the orchestrator's system prompt each turn (extensions/project.js), outside the brief's cap. The own study comes
 * first: with the library alone here, a small model answered about the person's results without looking at them.
 */
export const GROUNDING_RULE =
  "OWN STUDY RULE: a question about the person's own work (their results, an analysis, what to write in their manuscript) starts with what the project holds: study_plan, kept_results, then the manuscript and the analyses; the library comes after, to compare. GROUNDING RULE: a scientific statement (a finding, a measured value, an effect, a conclusion of this field) rests on the library: call library_retrieve first (question as asked in query, library languages in queries). What the passages do not support is a gap: before you infer, look for it with cited: true, then online with discover_run, and propose with discover_propose the works that would fill it. Name an inference as such. General knowledge (arithmetic, a textbook definition, how a program is used) needs no search.";

/** Appended to the delegated code process's system prompt. */
export const GROUNDING_BRIEF = `Project grounding (research harness).
This code belongs to a research project whose sources, notes and ledger you can read with the grounding tools: workspace_search, workspace_read, library_retrieve, library_read, ledger_lineage, ledger_findings and discovery_search.
- Look in this order and say which answered: memory_search (what the person already said), library_retrieve and workspace_search (the project's sources and notes), discovery_search (online, only when those have nothing). Your own knowledge comes last and is labelled as such.
- library_retrieve and library_search_across: ${RETRIEVAL_ADVICE}
- Take equations, parameters, constants and methods from the project's sources and notes, not from memory.
- Cite the source and its locator (reference id and page or section, or note id) in a code comment or docstring next to what you implement.
- When the sources do not give what you need, write "not found in the project's sources" in the comment and in your handoff, and do not fill the gap from memory.
- You cannot change the ledger, the library or the notes. To record a finding for the project, use propose_change; a person decides it.`;

export const GROUNDING_EXTENSION = fileURLToPath(
  new URL("../../extensions/grounding.js", import.meta.url),
);

/**
 * The brief of a grounded Research session (ADR-0029): joins the system prompt and the turn (groundedExtension). The
 * tools are the ones the agent already has; in this session they search only the selected sources and every hit
 * carries a handle, and what the person sees is built from the handles the agent writes.
 */
export const GROUNDED_BRIEF = `GROUNDED SESSION. You answer only from the sources the person selected (below). Read them with library_retrieve (one library: pass its libraryRoot), library_search_across (all selected libraries), library_read (the pages of one source, in full) and workspace_search (the project's notes); they search nothing outside the selection whatever you pass, and say so in their result.
- Before you answer a question about the field or the sources, search; arithmetic, or how a program is used, needs none. Rewrite a follow-up into a self-contained query, and search again for each aspect of the question the first passages do not cover. A turn that answers without searching is shown to the person as not from their sources.
- ${RETRIEVAL_ADVICE}
- Every hit has a handle (for example [[h:3]]). Write the handle of the hit a statement rests on right after that statement, copied exactly from the result. Never write a handle you were not given, and never put one after a statement the passage does not state. The person sees the stored passage, not your wording of it.
- A hit with kind "note" is something the person or an agent wrote, not the literature. Cite it ([[n:4]]) only for what the notes say. Never cite an agent-written note for a statement about the literature.
- What the passages do not give, say it on its own line that begins exactly "Not found in the selected sources:" followed by what is missing, for example: Not found in the selected sources: the exponent under variable-amplitude loading. Do not fill the gap from memory: when it is a scientific statement, search again for that part with cited: true, then online with discover_run, and propose with discover_propose the works that would fill it, without a handle. If you add something from your own knowledge, label it as such and give it no handle.
- A source marked abstractOnly has no full text: only its abstract was searched, say so when you rely on it.`;
