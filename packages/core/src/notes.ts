/**
 * `@kinquiria/core/notes` — the notes and references of ADR-0063, without the Node-only modules.
 *
 * The package index also exports `layout` and `project-state`, which use `node:fs` and `node:path`; a
 * browser bundle that imports the index gets those externalized with a warning. This entry re-exports
 * only `reference.ts` (and what it imports: `events`, `locator`, `checks`) and the locator's quote match,
 * which touch nothing of Node.
 * The index re-exports the same module, so there is one implementation.
 */
export { countQuoteMatches, type PageWords, QUOTE_MATCH_VERSION } from "./locator.js";
export * from "./reference.js";
