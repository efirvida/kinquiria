/**
 * `@kinquiria/library` — the shared bibliographic library (Tier 0).
 *
 * STATUS: M2a in progress. Records and their validation are implemented; the
 * ingestion path (normalize → resolve → admit) and the reference-graph queries
 * are added by the later tasks of `odd/tasks/m2-bibliographic-ingestion.md`.
 *
 * Invariants (ARCHITECTURE.md §22.2, ADR-0005):
 *  - Internal stable ids are the keys; external identifiers are assertions.
 *  - Work, version and asset are distinct records with explicit relations.
 *  - Mention, citation edge and evidence link are separate relations.
 *  - Nothing is admitted without passing the single resolve step; ambiguity
 *    stays visible and pending, and never inflates canonical counts.
 */

export * from "./acquisitions.js";
export * from "./adapters.js";
export * from "./admission.js";
export * from "./annotations.js";
export * from "./assets.js";
export * from "./authors.js";
export * from "./bibliometrics.js";
export * from "./bibtex.js";
export * from "./catalog.js";
export * from "./citation-counts.js";
export * from "./concepts.js";
export * from "./copy-source.js";
export * from "./curation.js";
export * from "./dashboard.js";
export * from "./descriptors.js";
export * from "./doi-matches.js";
export * from "./embedding.js";
export * from "./enrichments.js";
export * from "./exclusions.js";
export * from "./folder-import.js";
export * from "./fulltext.js";
export * from "./identity-ops.js";
export * from "./import-inbox.js";
export * from "./ingest.js";
export * from "./keyword-candidates.js";
export * from "./keywords.js";
export * from "./language.js";
export * from "./libraries.js";
export { differingFields } from "./merges.js";
export * from "./network-groups.js";
export * from "./network-terms.js";
export * from "./networks.js";
export * from "./normalize.js";
export * from "./pdf-structure.js";
export { plainText } from "./plain-text.js";
export { inTurn } from "./record-commit.js";
export * from "./records.js";
export * from "./reference-tree.js";
export * from "./resolve.js";
export * from "./retractions.js";
export * from "./retrieval-chunks.js";
export * from "./retrieval-index.js";
export * from "./retrieval-vectors.js";
export * from "./retrieve.js";
export * from "./source-edits.js";
export * from "./source-query.js";
export * from "./source-query-conformance.js";
export * from "./taxonomy.js";
export * from "./text.js";
export * from "./versions.js";
export * from "./vosviewer.js";
