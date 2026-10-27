/**
 * Code sessions grounded in the project's sources — ADR-0013 decision 17 (#186).
 *
 * In a code session the orchestrator stays thin: it gathers what the project knows and delegates
 * the code to gentle-pi, a separate Pi process that keeps its own prompt, test discipline and
 * review. The delegated process gets a read-only grounding pack (extensions/grounding.js) bound
 * to the research workspace, and this brief appended to its system prompt.
 */

/** Appended to the delegated code process's system prompt. */
export const GROUNDING_BRIEF = `Project grounding (research harness).
This code belongs to a research project whose sources, notes and ledger you can read with the grounding tools: workspace_search, workspace_read, library_retrieve, ledger_lineage, ledger_findings and discovery_search.
- Look in this order and say which answered: memory_search (what the person already said), library_retrieve and workspace_search (the project's sources and notes), discovery_search (online, only when those have nothing). Your own knowledge comes last and is labelled as such.
- Take equations, parameters, constants and methods from the project's sources and notes, not from memory.
- Cite the source and its locator (reference id and page or section, or note id) in a code comment or docstring next to what you implement.
- When the sources do not give what you need, write "not found in the project's sources" in the comment and in your handoff, and do not fill the gap from memory.
- You cannot change the ledger, the library or the notes. To record a finding for the project, use propose_change; a person decides it.`;

/** Appended to the orchestrator's prompt in a code session (GS_SESSION_KIND=code). */
export const CODE_MODE_PROMPT = `Code session.
This session is bound to a code subject's repository. Never write code yourself: read the request, gather what the project knows with the grounding tools (workspace_search, workspace_read, library_retrieve, ledger_lineage, ledger_findings, discovery_search), and delegate the code work with code_delegate, repeatedly if needed. gentle-pi, the code harness behind code_delegate, keeps its own prompt, test-first discipline and review; do not override them. Put the relevant source ids and locators in each brief. Runs started from code are still Runs with their environment digest.`;

export const GROUNDING_EXTENSION = new URL("../../extensions/grounding.js", import.meta.url)
  .pathname;
