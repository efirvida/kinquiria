/**
 * Every method and event of the workbench protocol, declared once. The TypeScript types in
 * `protocol.ts` are inferred from these schemas, and the server validates params, the contract
 * test validates results and events, with the same declarations.
 */

import { AGENT_EVENTS, AGENT_METHODS } from "./agent-methods.js";
import { ANNOTATION_METHODS } from "./annotations-methods.js";
import { APP_EVENTS, APP_METHODS } from "./app-methods.js";
import { BIBLIOMETRIC_METHODS } from "./bibliometrics-schemas.js";
import { citationsMethods } from "./citations-methods.js";
import { CITING_METHODS } from "./citing-methods.js";
import { COLUMNS_EVENTS, COLUMNS_METHODS } from "./columns-methods.js";
import { COMPUTERS_EVENTS, COMPUTERS_METHODS } from "./computers-methods.js";
import { CONNECTORS_EVENTS, CONNECTORS_METHODS } from "./connectors-methods.js";
import { DEPOSIT_EVENTS, DEPOSIT_METHODS } from "./deposit-methods.js";
import { DISCOVER_EVENTS, DISCOVER_METHODS, discoverWork } from "./discover-methods.js";
import { ENVIRONMENTS_EVENTS, ENVIRONMENTS_METHODS } from "./environments-methods.js";
import { FIGURES_METHODS } from "./figures-methods.js";
import { FILES_EVENTS, FILES_METHODS } from "./files-methods.js";
import { FOLDER_IMPORT_METHODS } from "./folder-import-methods.js";
import { FOLDERS_EVENTS, FOLDERS_METHODS } from "./folders-methods.js";
import { GRAMMAR_METHODS } from "./grammar-methods.js";
import { IMPORTS_METHODS } from "./imports-methods.js";
import { JOBS_EVENTS, JOBS_METHODS } from "./jobs-methods.js";
import { KEYWORD_INFERENCE_METHODS } from "./keyword-inference-methods.js";
import { KEYWORD_PROVENANCE_METHODS } from "./keyword-provenance-methods.js";
import { KEYWORD_SELECTION_METHODS } from "./keyword-selection-methods.js";
import { KEYWORD_VARIANTS_METHODS } from "./keyword-variants-methods.js";
import { LEDGER_EVENTS, LEDGER_METHODS } from "./ledger-methods.js";
import { LIBRARY_COPY_METHODS } from "./library-copy-methods.js";
import { LIBRARY_EXPORT_METHODS } from "./library-export-methods.js";
import { LIBRARY_EVENTS, LIBRARY_METHODS } from "./library-methods.js";
import { MANUSCRIPT_EVENTS, MANUSCRIPT_METHODS } from "./manuscript-methods.js";
import { MAP_EVENTS, MAP_METHODS } from "./map-methods.js";
import { MEMORY_METHODS } from "./memory-methods.js";
import { PROJECT_METHODS, projectSession } from "./methods/project.js";
import { bindPreparedReadSchemas, SERVER_PROJECT_METHODS } from "./methods/project-preparation.js";
import { NOTEBOOK_EVENTS, NOTEBOOK_METHODS } from "./notebook-methods.js";
import { NOTES_TAG_METHODS } from "./notes-tags-methods.js";
import { PROBLEMS_METHODS } from "./problems-methods.js";
import { PROOFS_EVENTS, PROOFS_METHODS } from "./proofs-methods.js";
import { PROVIDERS_EVENTS, PROVIDERS_METHODS } from "./providers-methods.js";
import { READER_METHODS, scanReading } from "./reader-methods.js";
import { READING_EVENTS, READING_METHODS } from "./reading-methods.js";
import { RESULTS_CHECK_EVENTS, RESULTS_CHECK_METHODS } from "./results-check-methods.js";
import { RESULTS_METHODS } from "./results-methods.js";
import { REVIEW_EVENTS, REVIEW_METHODS } from "./review-methods.js";
import { type Infer, nonEmpty, object, type Schema } from "./schema.js";
import { SCRIPTS_EVENTS, SCRIPTS_METHODS } from "./scripts-methods.js";
import { SETTINGS_METHODS } from "./settings-methods.js";
import { SHARING_METHODS } from "./sharing-methods.js";
import { STUDY_PLAN_METHODS } from "./study-plan-methods.js";
import { SUBMISSION_EVENTS, SUBMISSION_METHODS } from "./submission-methods.js";
import { SYSTEMATIC_EVENTS, SYSTEMATIC_METHODS } from "./systematic-methods.js";
import { THEME_PROPOSALS_METHODS } from "./theme-proposals-methods.js";
import { VOCABULARY_METHODS } from "./vocabulary-methods.js";
import { VOCABULARY_MIGRATION_METHODS } from "./vocabulary-migration-methods.js";
import { VOCABULARY_PROPOSALS_METHODS } from "./vocabulary-proposals-methods.js";
import { VOCABULARY_TAXONOMY_METHODS } from "./vocabulary-taxonomy-methods.js";
import { VOICE_METHODS } from "./voice-methods.js";
import { ZOTERO_EVENTS, ZOTERO_METHODS } from "./zotero-methods.js";

export {
  DESCRIPTOR_FIELDS,
  EMBEDDING_PHASES,
  type EndedWork,
  PROTOCOL_VERSION,
} from "./app-methods.js";
export { TASK_STATES } from "./common-schemas.js";
export { type DiscoverWork, discoverWork, type QueryNode } from "./discover-methods.js";
export { FOLDER_IMPORT_STATUSES } from "./imports-methods.js";
export { SOURCE_CREDENTIALS } from "./library-methods.js";
export { ENDPOINT_PROVIDERS, providerModelSchema } from "./providers-methods.js";
export {
  APPEARANCE_KEYS,
  BUILT_IN_SCHEMES,
  CLASSIC_SCHEMES,
  INTERFACE_LANGUAGES,
  INTERFACE_LETTERS,
  INTERFACE_SCALES,
  NOTIFICATION_KINDS,
  PERSONAL_KEYS,
  REMEMBERED_PLACES,
  ROUTE_KINDS,
  type RouteKind,
  SETTING_KEYS,
  THINKING_LEVELS,
  WORK_KINDS,
  type WorkKind,
} from "./settings-methods.js";

export const METHODS = {
  ...AGENT_METHODS,
  ...APP_METHODS,
  ...DISCOVER_METHODS,
  ...ENVIRONMENTS_METHODS,
  ...FIGURES_METHODS,
  ...RESULTS_METHODS,
  ...RESULTS_CHECK_METHODS,
  ...FILES_METHODS,
  ...FOLDERS_METHODS,
  ...IMPORTS_METHODS,
  ...LIBRARY_METHODS,
  ...MANUSCRIPT_METHODS,
  ...MAP_METHODS,
  ...NOTEBOOK_METHODS,
  ...PROVIDERS_METHODS,
  ...SCRIPTS_METHODS,
  ...COMPUTERS_METHODS,
  ...CONNECTORS_METHODS,
  ...JOBS_METHODS,
  ...SETTINGS_METHODS,
  ...SHARING_METHODS,
  ...SERVER_PROJECT_METHODS,
  ...BIBLIOMETRIC_METHODS,
  ...KEYWORD_PROVENANCE_METHODS,
  ...KEYWORD_SELECTION_METHODS,
  ...LIBRARY_COPY_METHODS,
  ...LIBRARY_EXPORT_METHODS,
  ...FOLDER_IMPORT_METHODS,
  ...ZOTERO_METHODS,
  ...citationsMethods(discoverWork),
  ...CITING_METHODS,
  ...KEYWORD_INFERENCE_METHODS,
  ...THEME_PROPOSALS_METHODS,
  ...KEYWORD_VARIANTS_METHODS,
  ...VOCABULARY_METHODS,
  ...VOCABULARY_MIGRATION_METHODS,
  ...VOCABULARY_PROPOSALS_METHODS,
  ...VOCABULARY_TAXONOMY_METHODS,
  ...READER_METHODS,
  ...GRAMMAR_METHODS,
  ...PROOFS_METHODS,
  ...MEMORY_METHODS,
  ...ANNOTATION_METHODS,
  ...NOTES_TAG_METHODS,
  ...LEDGER_METHODS,
  ...PROBLEMS_METHODS,
  ...STUDY_PLAN_METHODS,
  ...READING_METHODS,
  ...COLUMNS_METHODS,
  ...DEPOSIT_METHODS,
  ...REVIEW_METHODS,
  ...SYSTEMATIC_METHODS,
  ...SUBMISSION_METHODS,
  ...VOICE_METHODS,
} as const satisfies Record<string, { params: Schema<unknown>; result: Schema<unknown> }>;

bindPreparedReadSchemas((method) => METHODS[method]);

export const EVENTS = {
  ...AGENT_EVENTS,
  ...APP_EVENTS,
  ...DISCOVER_EVENTS,
  ...ENVIRONMENTS_EVENTS,
  ...FILES_EVENTS,
  ...LIBRARY_EVENTS,
  ...MANUSCRIPT_EVENTS,
  ...MAP_EVENTS,
  ...NOTEBOOK_EVENTS,
  ...PROVIDERS_EVENTS,
  ...SCRIPTS_EVENTS,
  ...COMPUTERS_EVENTS,
  ...CONNECTORS_EVENTS,
  ...ZOTERO_EVENTS,
  ...FOLDERS_EVENTS,
  ...JOBS_EVENTS,
  ...RESULTS_CHECK_EVENTS,
  ...PROOFS_EVENTS,
  ...LEDGER_EVENTS,
  ...REVIEW_EVENTS,
  ...SYSTEMATIC_EVENTS,
  ...SUBMISSION_EVENTS,
  ...DEPOSIT_EVENTS,
  ...READING_EVENTS,
  ...COLUMNS_EVENTS,
  "vocabulary.changed": object({}),
  "vocabulary.proposals.changed": object({}),
  "taxonomy.changed": object({}),
  "reader.scan.changed": scanReading,
  "annotations.changed": object({}),
  /** A suggestion on this file was made or decided. */
  "suggestions.changed": object({ path: nonEmpty() }),
} as const satisfies Record<string, Schema<unknown>>;

/** Server-only registries above stay enumerable by server contracts; bridge schemas add host APIs. */
export const BRIDGE_METHODS = { ...METHODS, ...PROJECT_METHODS };

export const BRIDGE_EVENTS = { ...EVENTS, "project.changed": projectSession };

export type Methods = {
  [M in keyof typeof BRIDGE_METHODS]: {
    params: Infer<(typeof BRIDGE_METHODS)[M]["params"]>;
    result: Infer<(typeof BRIDGE_METHODS)[M]["result"]>;
  };
};

export type EventName = keyof typeof BRIDGE_EVENTS;

export type Events = { [E in EventName]: Infer<(typeof BRIDGE_EVENTS)[E]> };

export type AgentItem = Events["agent.item"]["item"];

export type AgentSession = Methods["agent.sessions"]["result"]["sessions"][number];

export type GroundedSummary = NonNullable<AgentSession["grounded"]>;

export type GroundedCitation = Extract<AgentItem, { kind: "grounded_turn" }>["citations"][number];

export type AnswerSegment = NonNullable<
  Extract<AgentItem, { kind: "agent_text" }>["segments"]
>[number];

export type AppInfo = Methods["app.info"]["result"];

export type Task = Events["task.updated"]["task"];

export type FolderImportTask = Extract<Task, { kind: "folder_import" }>;

export type FullTextsTask = Extract<Task, { kind: "full_texts" }>;

export type EnrichmentTask = Extract<Task, { kind: "enrichment" }>;

export type DoiLookupTask = Extract<Task, { kind: "doi_lookup" }>;

export type CitationCountsTask = Extract<Task, { kind: "citation_counts" }>;

export type RetractionTask = Extract<Task, { kind: "retraction_check" }>;

export type EmbeddingTask = Extract<Task, { kind: "embedding" }>;

export type ManagedToolTask = Extract<Task, { kind: "managed_tool" }>;
