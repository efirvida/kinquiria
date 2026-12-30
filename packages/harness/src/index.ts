/** Bounded PDF-to-draft service; the Pi manifest loads extensions/evidence.js. */

export type {
  AcquisitionPlan,
  AcquisitionQueueItem,
  BatchAcquisitionResult,
  PlanAcquisitionRequest,
  RunAcquisitionRequest,
} from "./acquire-batch.js";
export { planAcquisition, runAcquisition } from "./acquire-batch.js";
export type { AcquireContext, AcquireRequest, AcquireResult } from "./acquire-tools.js";
export {
  acquireForSource,
  attachLocalFile,
  extractPdfText,
  PDF_EXTRACTOR_ID,
  registerPdfExtractor,
} from "./acquire-tools.js";
export { appConfigHome, appDataHome, credentialsFile } from "./app-folders.js";
export type { AcceptContext, AcceptRequest, Candidate } from "./candidates-tool.js";
export { acceptCandidate, listCandidates } from "./candidates-tool.js";
export * from "./citing-tool.js";
export { type ClaimCheck, type ClaimPort, claimTools } from "./claim-tools.js";
export { type ColumnSaid, type ColumnsPort, columnTools } from "./column-tools.js";
export * from "./compute-tools.js";
export {
  type ComputersPort,
  computerTools,
  type JobPermission,
  type JobPlan,
  type JobRequest,
} from "./computer-tools.js";
export {
  type ConnectorAnswer,
  type ConnectorPermission,
  type ConnectorSeen,
  type ConnectorsPort,
  type ConnectorTool,
  connectorTools,
} from "./connector-tools.js";
export {
  addAuthorOrcidAliases,
  decideAffiliationTool,
  decideAuthorPair,
  decideKeywordEquivalence,
  proposeKeywordEquivalence,
  readEquivalenceQueue,
  resolveAffiliation,
  unbindKeywordConcept,
} from "./curation-tools.js";
export type { HelperHost } from "./delegation/helpers.js";
export {
  type AskModel,
  type ModelAnswer,
  type ModelRegistryLike,
  modelCaller,
  NestedRuntime,
} from "./delegation/nested.js";
export type { WorkRoute } from "./delegation/routes.js";
export { byDifficulty, childThinking, listPrice, PANEL_MAX } from "./delegation/routes.js";
export type { RunResult, SubagentRuntime, TaskUsage, Thinking } from "./delegation/runtime.js";
export { DelegationService } from "./delegation/service.js";
export { type DepositRead, depositTools } from "./deposit-tools.js";
export type { ChangingField, WorkChange } from "./discover-changes.js";
export * from "./discover-doi.js";
export * from "./discover-expand.js";
export * from "./discover-import.js";
export * from "./discover-merge.js";
export * from "./discover-screen.js";
export * from "./discover-store.js";
export * from "./discover-tools.js";
export type {
  CredentialContext,
  DetailedFoundWork,
  DialogUi,
  FoundWork,
  SearchContext,
  SearchRequest,
} from "./discovery-tools.js";
export {
  CREDENTIAL_ACTIONS,
  credentialAction,
  DISCOVERY_PROVIDERS,
  providerCredentials,
  SEARCH_RESULT_LIMIT,
  searchProviders,
  searchProvidersDetailed,
} from "./discovery-tools.js";
export type { EmbeddingModel } from "./embedding-models.js";
export { DEFAULT_EMBEDDING_MODEL, EMBEDDING_MODELS, embeddingModel } from "./embedding-models.js";
export type {
  EmbedderAvailability,
  TransformersEmbedder,
  TransformersEmbedderOptions,
} from "./embedding-provider.js";
export {
  createTransformersEmbedder,
  installedEmbeddingModel,
  isEmbeddingModelInstalled,
} from "./embedding-provider.js";
export type {
  ProvisionOptions,
  ProvisionProgress,
  ProvisionReport,
} from "./embedding-provision.js";
export {
  embeddingModelDirectory,
  embeddingRuntimeAvailable,
  provisionEmbeddingModel,
} from "./embedding-provision.js";
export type { EnrichContext, EnrichRequest, EnrichResult } from "./enrich-tool.js";
export { enrichReferences } from "./enrich-tool.js";
export { envSetting } from "./env.js";
export type { ExtractionInput, ExtractionModel, ExtractionRequest } from "./evidence.js";
export { EXTRACTION_LIMITS, extractPdfClaims } from "./evidence.js";
export type { PiLike, ToolContext, ToolSpec } from "./exposure.js";
export { capabilityExtension } from "./exposure.js";
export { type FileSearch, type FileSearchFound, fileSearchTools } from "./file-search-tool.js";
export type { ImportFolderContext, ImportFolderRequest } from "./folder-import-tool.js";
export { importFolder, listImportFolder } from "./folder-import-tool.js";
export {
  type CopyPermission,
  type CopyPlan,
  type FoldersPort,
  folderTools,
  type LinePermission,
  type LinePlan,
} from "./folder-tools.js";
export * from "./grounded.js";
export { type KeptPort, type KeptResult, keptTools } from "./kept-tools.js";
export * from "./keyword-assertions.js";
export * from "./keyword-groupings.js";
export * from "./keyword-inference.js";
export * from "./keyword-variants.js";
export type { LedgerQuery, LedgerQueryRequest } from "./ledger-tools.js";
export { LEDGER_QUERIES, LEDGER_RESULT_LIMIT, queryLedger } from "./ledger-tools.js";
export type { ReviewLens } from "./lenses.js";
export { LENS_DIRECTORY, lensBrief, loadLenses } from "./lenses.js";
export * from "./libraries-tool.js";
export type { LibraryQuery, LibraryQueryRequest } from "./library-tools.js";
export { LIBRARY_QUERIES, LIBRARY_RESULT_LIMIT, queryLibrary } from "./library-tools.js";
export type { LayoutBlock, LayoutPage, PdfLayout } from "./lowfi-layout.js";
export {
  PDF_LAYOUT_EXTRACTOR_ID,
  PDF_LAYOUT_FORMAT,
  pdfLayoutExtractor,
  registerPdfLayoutExtractor,
} from "./lowfi-layout.js";
export type { LiteLoader, LiteMember, LowfiOptions } from "./lowfi-provider.js";
export { LowFidelityProvider, loadLiteparse, lowFidelityProvider } from "./lowfi-provider.js";
export type { CapabilityEntry } from "./manifests.js";
export {
  COMPUTE_CAPABILITIES,
  CURATION_CAPABILITIES,
  DISCOVER_CAPABILITIES,
  DISCOVERY_CAPABILITIES,
  EVIDENCE_CAPABILITIES,
  KEYWORD_CAPABILITIES,
  LEDGER_CAPABILITIES,
  LIBRARY_CAPABILITIES,
  PROPOSAL_CAPABILITIES,
  RECORD_CAPABILITIES,
  TAXONOMY_CAPABILITIES,
  WORKSPACE_CAPABILITIES,
  WRITE_CAPABILITIES,
} from "./manifests.js";
export {
  MANUSCRIPT_PROMPT_VERSION,
  type ManuscriptOverview,
  type ManuscriptPort,
  manuscriptExtension,
  manuscriptTools,
} from "./manuscript-tools.js";
export type {
  CloseMemory,
  MemoryAddress,
  MemoryHit,
  MemoryOptions,
  MemoryResult,
  MemoryType,
  MemoryVersion,
  SavedMemory,
  Unavailable,
} from "./memory.js";
export {
  CONVERSATION_MEMORY,
  EngramMemory,
  MEMORY_LIMITS,
  MEMORY_TYPES,
  memoryLine,
  memoryProject,
  openMemory,
  PERSON_MEMORY,
} from "./memory.js";
export {
  type NestedAnswer,
  type NestedCallOptions,
  type NestedPicture,
  type NestedRequest,
  nestedAnswerText,
  nestedCallOptions,
  nestedRequest,
} from "./nested-model-call.js";
export * from "./note-files.js";
export * from "./note-tags.js";
export {
  allowNotebookChange,
  askUntilSettled,
  CONFIRM_TEXT_CAP,
  type ConfirmAnswer,
  cutToFit,
  NOTEBOOK_PERMISSION_SCOPES,
  type NotebookChangeOffer,
  type NotebookConfirmUi,
  type NotebookPermissionKind,
  type NotebookPermissionScope,
  type NotebookPermissions,
} from "./notebook-gate.js";
export type {
  AnalysesThere,
  NotebookAddress,
  NotebookCellEdit,
  NotebookCellView,
  NotebookPort,
  NotebookRead,
  NotebookRun,
  NotebookSummary,
  NotebookTool,
  NotebookToolContext,
  NotebookToolOptions,
} from "./notebook-tools.js";
export { type NotebookExtensionHost, notebookExtension, notebookTools } from "./notebook-tools.js";
export type { OrcidContext, OrcidRequest } from "./orcid-tool.js";
export { lookupOrcid } from "./orcid-tool.js";
export * from "./package-proposals.js";
export { checkPassage } from "./passage-check.js";
export type { PdfLimits, PdfPage, PdfReaderId, PdfRequest, PdfText } from "./pdf.js";
export {
  checkPdfLocator,
  chosenPath,
  importPath,
  LIBRARY_REGISTRY_ENV,
  LIBRARY_ROOTS_ENV,
  LOCATOR_PROCEDURES,
  PDF_LIMITS,
  POPPLER_MISSING,
  popplerInstalled,
  readPdf,
  workspacePath,
} from "./pdf.js";
export { type PdfNote, readPdfNotes } from "./pdf-notes.js";
export * from "./pdf-ocr.js";
export * from "./pdf-picture.js";
export { type PageBox, type Printed, printedInBox } from "./pdf-printed.js";
export type {
  PdfReferencesContext,
  PdfReferencesRequest,
  PdfReferencesResult,
} from "./pdf-references.js";
export { extractPdfReferences } from "./pdf-references.js";
export { loadPdfjs } from "./pdfjs.js";
export { readPdfPages, readPdfWithPdfjs } from "./pdfjs-page-text.js";
export { PDFJS_EXTRACTOR_ID, pdfjsTextExtractor } from "./pdfjs-text.js";
export {
  firstPageOf,
  type PdfEdges,
  pdfEdges,
  printedOfPdf,
  printedPages,
  saysPage,
} from "./printed-page.js";
export * from "./problem-proposals.js";
export type {
  DeriveOptions,
  ProjectDescriptor,
  ProjectField,
  ProjectLibrary,
  ProjectLocation,
  ProjectPlace,
  ProjectProblem,
  ProjectSection,
} from "./project.js";
export {
  briefIsCut,
  checkProject,
  DEFAULT_KNOWLEDGE_SOURCES,
  deriveProject,
  describeProject,
  documentsToReview,
  editProject,
  PROJECT_FIELDS,
  PROJECT_SCHEMA,
  PROJECT_SECTIONS,
  projectText,
  readProject,
  renderProjectBrief,
  syncProject,
  validateProject,
  writeProject,
} from "./project.js";
export * from "./project-environment.js";
export * from "./project-keywords.js";
export {
  assertLibraryWritable,
  readProjectLibraries,
  resolveProjectLibraryPath,
  writeProjectLibraryPath,
} from "./project-libraries.js";
export type {
  MigrationBlocker,
  MigrationOptions,
  MigrationPlan,
  MigrationResult,
  MigrationSummary,
} from "./project-migration.js";
export {
  applyMigration,
  describeMigration,
  planMigration,
  rollbackMigration,
} from "./project-migration.js";
export * from "./project-selection.js";
export { type ProofPort, type ProofVerdict, proofTools } from "./proof-tools.js";
export type { ProposalStatus, ProposalView } from "./proposals.js";
export {
  decideProposal,
  isBlocked,
  listProposals,
  moveProposals,
  PROPOSAL_ACTOR,
  proposeChange,
  receiveSuggestion,
  suggestChange,
  undoDecision,
  withdrawSuggestion,
} from "./proposals.js";
export type {
  LoadedProfiles,
  ProfileFolders,
  ProfileProblem,
} from "./publisher-profiles.js";
export {
  loadPublisherProfiles,
  PROFILE_FIELDS,
  profileFolders,
  projectProfilesDir,
  shippedProfilesDir,
  userProfilesDir,
  validateProfile,
} from "./publisher-profiles.js";
export { readingExtension } from "./reading-extension.js";
export { type ReadingListItem, readingListTools } from "./reading-list-tools.js";
export type { HandoffRequest, ManuscriptRequest } from "./record-tools.js";
export { buildRecordHandoff, buildRecordManuscript, HANDOFF_TEXT_LIMIT } from "./record-tools.js";
export type { CapabilitySearch, CapabilitySummary } from "./registry.js";
export { CapabilityRegistry } from "./registry.js";
export {
  type AnalysesPermission,
  type ResultsCheckPort,
  type ResultsCheckRead,
  resultsCheckTools,
} from "./results-check-tools.js";
export type {
  AvailableProvider,
  IndexedRetrievalResult,
  IndexedRetrieveRequest,
  IndexedSourceText,
  LibraryIndexStatus,
  RetrievalServiceOptions,
} from "./retrieval-service.js";
export {
  configuredEmbedder,
  currentTextAssets,
  EMBEDDINGS_DIR_ENV,
  embedLibraryIndex,
  fullTextsFromLibrary,
  libraryIndexStatus,
  libraryLanguages,
  readFromLibrary,
  rebuildLibraryIndex,
  retrievalIndexPath,
  retrieveFromLibraryIndexed,
  type SourceText,
  sourceTextHolds,
  sourceTexts,
} from "./retrieval-service.js";
export {
  answerDraftTask,
  type Briefing,
  judgeTask,
  material,
  panelProposalTask,
  type ReviewTask,
  refereeTask,
  secondReportTask,
} from "./review-panel.js";
export { createReviewStore, type ReviewStore } from "./review-store.js";
export type { CheckedFinding, RefStatus } from "./scout-check.js";
export { checkScoutFindings } from "./scout-check.js";
export { type ScriptPort, type ScriptRange, type ScriptRead, scriptTools } from "./script-tools.js";
export type { BrowserSession, GateState, SiteProfile, WaitHooks } from "./site-gate.js";
export { pausableLimit, SiteGate } from "./site-gate.js";
export { snapshotStore } from "./snapshot-store.js";
export type { StructureResult } from "./structure-tool.js";
export { extractStructure } from "./structure-tool.js";
export { type StudyPlanRead, studyPlanTools } from "./study-plan-tools.js";
export {
  type SuggestedCard,
  type SuggestedFile,
  type SuggestedNote,
  type SuggestionPort,
  suggestionExtension,
  suggestionTools,
} from "./suggestion-tools.js";
export * from "./systematic-judges.js";
export * from "./systematic-store.js";
export * from "./systematic-text.js";
export {
  approveTaxonomyVersion,
  proposeTaxonomyVersion,
  readTaxonomies,
} from "./taxonomy-tools.js";
export * from "./theme-proposals.js";
export * from "./tool-host.js";
export { type ToolAnswer, toolResult } from "./tool-result.js";
export { leaveOutOfVersionControl } from "./version-control.js";
export * from "./vocabulary.js";
export * from "./vocabulary-index.js";
export * from "./vocabulary-matches.js";
export * from "./vocabulary-migration.js";
export * from "./vocabulary-proposals.js";
export * from "./vocabulary-refs.js";
export * from "./vocabulary-taxonomy.js";
export type { VoiceSection, VoiceText } from "./voice.js";
export {
  isProseHeading,
  readVoiceText,
  renderVoice,
  VOICE_RULE,
  VOICE_SECTIONS,
  voicePath,
  voiceSectionOf,
  withVoice,
} from "./voice.js";
export type {
  UiState,
  WorkspaceHit,
  WorkspaceIndex,
  WorkspaceItem,
  WorkspaceKind,
  WorkspaceWhere,
} from "./workspace.js";
export {
  buildContextCard,
  buildWorkspaceIndex,
  WORKSPACE_KINDS,
  WORKSPACE_LIMITS,
  workspaceNeighbors,
  workspaceRead,
  workspaceSearch,
} from "./workspace.js";
export type {
  ConfirmUi,
  ImportOutcome,
  ImportRunRequest,
  PromoteRequest,
  RetractRequest,
  WriteContext,
} from "./write-tools.js";
export {
  bindKeywordConcept,
  importRun,
  promoteDraft,
  recordChecks,
  retractSource,
  WRITE_ACTOR,
} from "./write-tools.js";
