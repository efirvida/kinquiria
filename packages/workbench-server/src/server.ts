import type { watch } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { keptPlace, layoutPath, projectState } from "@kinquiria/core";
import { personActorId } from "@kinquiria/core/person";
import type { HttpClient } from "@kinquiria/discovery";
import {
  type BrowserSession,
  type CitationScanner,
  claimTools,
  columnTools,
  currentThemes,
  depositTools,
  fileSearchTools,
  keptTools,
  LIBRARY_REGISTRY_ENV,
  listConcepts,
  listNotes,
  MAX_SEARCH_LIMIT,
  type MemoryOptions,
  publicNotesOf,
  readingListTools,
  readProject,
  readTaxonomy,
  studyPlanTools,
  type ToolExtension,
  writeSessionConstraints,
} from "@kinquiria/harness";
import { readLibraryManifest } from "@kinquiria/library";
import { exportReferences } from "@kinquiria/writing";
import { createAgentService } from "./agent.js";
import {
  type AgentOptions,
  type ConversationFacts,
  configuredAgent,
  piExtension,
} from "./agent-setup.js";
import { createAnnotationsService } from "./annotations.js";
import {
  type ApplicationOptions,
  applicationFolders,
  createApplicationServices,
} from "./application.js";
import { attach } from "./attachments.js";
import { createBrought, sizeOf } from "./brought.js";
import { createCameFrom } from "./came-from.js";
import { createCharts } from "./charts.js";
import { createCitationCountService } from "./citation-counts.js";
import { createCitationsService } from "./citations.js";
import { citedWho, familyName } from "./cite-name.js";
import { createCitingService } from "./citing.js";
import { createClaimPort, withoutHidden } from "./claim-port.js";
import { createColumns, type DescribedTable } from "./columns.js";
import { consoleOf } from "./consoles.js";
import { checkCrate } from "./crate-check.js";
import { createDeposit, type Deposit } from "./deposit.js";
import { createDiscoverService, refusingHttp } from "./discover.js";
import {
  askConstraints,
  buildAskPrompt,
  buildReassessPrompt,
  buildScreenExpansionPrompt,
} from "./discover-ask.js";
import { validateKeys, validateYears } from "./discover-state.js";
import { createDispatcher, createListeners, type WorkbenchServer } from "./dispatch.js";
import { createDocumentService } from "./documents.js";
import { createDoiMatchService } from "./doi-matching.js";
import { createEndedWork } from "./ended-work.js";
import { createEndnote } from "./endnote.js";
import { createEnrichmentService } from "./enrichment.js";
import { createEnvironmentPacks } from "./environment-pack.js";
import { createEquationTies } from "./equation-ties.js";
import { domainAsync, InvalidParams, MethodError, refusal } from "./errors.js";
import { createFigures } from "./figures.js";
import { createFilesService } from "./files.js";
import { createFitsService } from "./fits/fits.js";
import { createFolderImportActions } from "./folder-import.js";
import { createFromRecords } from "./from-records.js";
import { createFullTextService } from "./fulltext.js";
import { createGrammarStore } from "./grammar-store.js";
import { createGroundedSources, type GroundedSources } from "./grounded-sources.js";
import { createHdf5Service } from "./hdf5.js";
import { createHistory } from "./history.js";
import { createHistoryService } from "./history-service.js";
import { createImportTasks } from "./import-tasks.js";
import { createJobsService, isJobSession } from "./jobs.js";
import type { Job } from "./jobs-methods.js";
import { createJupyterLab } from "./jupyterlab.js";
import { createKeptPort } from "./kept-port.js";
import { createKeptUses } from "./kept-uses.js";
import {
  createPythonKernelHost,
  type PythonKernelRequest,
  pythonKernelAvailability,
} from "./kernel.js";
import { createKernelSessions, type KernelSessions } from "./kernel-sessions.js";
import { chooseKernel, type WantedKernel } from "./kernelspecs.js";
import { createKeywordInferenceService } from "./keyword-inference.js";
import { createKeywordProvenanceService } from "./keyword-provenance.js";
import { createKeywordSelectionService } from "./keyword-selection.js";
import { createKeywordVariantsService } from "./keyword-variants.js";
import { createKeywordsService } from "./keywords.js";
import { readKept } from "./kq-artifacts.js";
import { createLedgerService } from "./ledger-service.js";
import { createLetters } from "./letters.js";
import { createLibraryScopes } from "./library-scope.js";
import { createLibraryService } from "./library-service.js";
import { createLooking } from "./looking.js";
import { createLtexChecker } from "./ltex-checker.js";
import { DEFAULT_LANGUAGE, isLtexLanguage } from "./ltex-languages.js";
import { createManuscriptService } from "./manuscript.js";
import { createMapService } from "./map.js";
import { createMapSuggestions } from "./map-suggestions.js";
import { createMemoryService } from "./memory.js";
import { mentionReader, tellMentions } from "./mentions.js";
import { createMeshService } from "./mesh/mesh.js";
import type { PROJECT_METHODS } from "./methods/project.js";
import {
  createNotebookService,
  type Kernel,
  type KernelGate,
  type KernelHost,
  runDone,
} from "./notebook.js";
import { listArtifacts, noteOrigin } from "./notebook-notes.js";
import { createNotebookPermissions } from "./notebook-permissions.js";
import { createNotebookPort, createScriptPort } from "./notebook-port.js";
import { createNotesService } from "./notes.js";
import { createNoteTagsService } from "./notes-tags.js";
import { createOriginals } from "./originals.js";
import { createOutsideAccess } from "./outside-access.js";
import { createOutsideAgents } from "./outside-agents.js";
import { openDoor, type Serve } from "./outside-door.js";
import { keptAt, newerResult, notebookOf, oldData, ownResult } from "./own-results.js";
import { ownValue, saidOf } from "./own-values.js";
import { createPackageSuggestions } from "./package-suggestions.js";
import { pathAfter } from "./path-after.js";
import { createPeopleService } from "./people.js";
import { createSigner } from "./person.js";
import { createPictureAsk } from "./picture-ask.js";
import { pictureBeside } from "./picture-beside.js";
import { createPrinted } from "./printed.js";
import { createPrintedPages } from "./printed-pages.js";
import { createProblemSearch } from "./problems.js";
import { createDescriptorEditor, createDescriptorKeeper } from "./project-descriptor.js";
import { createProjectPreparation } from "./project-preparation.js";
import { createProjectScanner } from "./project-scan.js";
import { createProofs } from "./proofs.js";
import type { Proposing } from "./proposing.js";
import { type AppInfo, type Methods, PROTOCOL_VERSION, type WorkbenchEvent } from "./protocol.js";
import { assetFile, createReaderService } from "./reader.js";
import { createReading } from "./reading.js";
import { createBringing } from "./reference-import.js";
import { listReferences, readReferences } from "./reference-index.js";
import { createMergeService } from "./reference-merge.js";
import {
  apaText,
  bibtexOf,
  claimUses,
  manuscriptsByNote,
  mapsNaming,
  passagesCiting,
} from "./reference-uses.js";
import { createReferencesService } from "./references.js";
import { createRemoteWork } from "./remote-work.js";
import { writeRename } from "./renames.js";
import { resultCard } from "./result-card.js";
import { createResultsCheck } from "./results-check.js";
import type { ResultsCheck } from "./results-check-methods.js";
import { createResultsCheckPort } from "./results-check-port.js";
import { createRetractionService } from "./retractions.js";
import { createReviewCopies } from "./review-copies.js";
import { createReviewsService } from "./reviews.js";
import { createSavedWatch } from "./saved-watch.js";
import { createScanText, type ScanTextOptions } from "./scan-text.js";
import { createScriptsService } from "./scripts.js";
import { prefersManagedLatex } from "./settings.js";
import { createStudyPlan } from "./study-plan.js";
import { createSubmissionService } from "./submission.js";
import { createSuggestionsService } from "./suggestions.js";
import { createSystematicService } from "./systematic.js";
import { createReviewWriter } from "./systematic-report.js";
import { createThemeProposalsService } from "./theme-proposals.js";
import { discardTo, type Trash } from "./trash.js";
import { createViewerSettings } from "./viewers.js";
import { createVocabularyService } from "./vocabulary.js";
import { createVocabularyMigrationService } from "./vocabulary-migration.js";
import { createVocabularyProposalsService } from "./vocabulary-proposals.js";
import { createVocabularyTaxonomyService } from "./vocabulary-taxonomy.js";
import { createVoice } from "./voice.js";
import { pandocAt } from "./word-manuscript.js";
import { createZotero } from "./zotero.js";

export interface WorkbenchServerOptions extends ApplicationOptions {
  projectDir: string;
  /** Test seam: the places that can refer to a keyword (default: the harness's, which is none today, ADR-0039). */
  citationScanners?: readonly CitationScanner[];
  now?: () => Date;
  /** Where the agent's memory is (default: Engram on this computer). A test gives its own, never the person's. */
  memory?: MemoryOptions;
  /** Test seam: the program that reads the pages of a scan. */
  scanEngine?: ScanTextOptions["engine"];
  /** The library registry file; the Electron main passes `<userData>/libraries.json`. */
  registry?: string;
  /** Keep agent conversations under the project's sessions folder (the layout names it) so they survive a restart. The app sets it. */
  keepSessions?: boolean;
  /** Used as one unnamed library when the project has no `libraries.json`. Default `<project>/library`. */
  defaultLibraryRoot?: string;
  /** Watch the project dir for `files.changed`. Default true; `false` never starts a watcher. */
  watch?: boolean;
  /** The project is opened for an agent of another program, with nobody in front (ADR-0083): nothing goes on by itself. */
  unattended?: boolean;
  /** How another program starts `kinquiria mcp` for this project; the application knows where it is. */
  outsideCommand?: readonly string[];
  /** Replaces `fs.watch`; tests use it to stand in for a platform without recursive watch. */
  watchFn?: typeof watch;
  /** Reaches discovery providers. Default refuses every request; only app entry points opt into live explicit actions. */
  http?: HttpClient;
  /** How long after a change the new references are completed (milliseconds); tests make it short. */
  completeDelayMs?: number;
  /** How long that rests when no database answered; tests make it short. */
  completeRestMs?: number;
  /** When the searches that are watched every week are looked at (milliseconds); tests make it short. */
  savedWatch?: { first?: number; every?: number };
  /** When the references are asked about a retraction by themselves; a test makes it short. */
  retractionWatch?: { first?: number; every?: number };
  /** The client for full-text lookups: longer waits than Discover's, and a failed request is one location failing. */
  lookupHttp?: HttpClient;
  /** The workbench's browser, from Electron's main process: a robot check is the person's to pass. */
  browser?: BrowserSession;
  /** The trash of the system, from Electron's main process. Without it, what is deleted is deleted for good. */
  trash?: Trash;
  /** Workspace-relative proposals directory. Default `proposals`, the one the harness uses. */
  proposalsRoot?: string;
  /** Reaches the model. Absent means the agent is unavailable (ADR-0013 decision 20). */
  agent?: AgentOptions;
  /** What a grounded session can be scoped to. Default: the project's libraries and notes; tests may stand in. */
  groundedSources?: GroundedSources;
  /** Runs notebook cells. Absent in this build: a run then answers `kernel_unavailable` (ADR-0013 decisions 10, 12). */
  kernel?: Kernel;
  /**
   * Hosts a local Python kernel for notebook cells (ADR-0044). Opt-in: absent means a run answers
   * `kernel_unavailable`. The kernel is not sandboxed; when the interpreter is missing the reason says so.
   */
  pythonKernel?: PythonKernelRequest;
}

/** The server of a project, which also answers the agents of other programs (ADR-0083). */
export interface ProjectServer extends WorkbenchServer {
  readonly outside: Serve;
  /** Whether another program is connected through the door. */
  outsideBusy(): Promise<boolean>;
}
export function createWorkbenchServer(options: WorkbenchServerOptions): ProjectServer {
  // Opening writes the descriptor (ADR-0067 d.2): in a folder of the layout before ADR-0067 that would make it read
  // as a new project, so its migration would never be offered and its settings would be ignored. The app migrates
  // after the person confirms; a server never opens such a folder.
  if (projectState(options.projectDir) === "legacy")
    throw new Error(
      "This project was made by an earlier version and needs to be migrated before it can be opened. Nothing in the folder was changed.",
    );
  const now = options.now ?? (() => new Date());
  const listeners = createListeners();
  let closed = false;
  let projectRevision = 0;
  /** Agent sessions that were asked for keyword variants: when one stops, the proposals it recorded are announced. */
  const variantTasks = new Set<string>();
  /** Those that look for open problems: a proposal is no commit, so the end of the task is what says there are some. */
  const problemTasks = new Set<string>();
  /** Those that read the works of a systematic review, with the review each reads. */
  const systematicTasks = new Map<string, string>();

  const endedWork = createEndedWork({
    file: layoutPath(options.projectDir, "endedWork"),
    now,
    changed: () => emit({ event: "work.ended.changed", data: {} }),
    stepOf: (id) => reviews.stepOf(id),
  });
  const emit = (event: WorkbenchEvent): void => {
    if (
      (event.event.endsWith(".changed") && event.event !== "work.ended.changed") ||
      event.event === "agent.state" ||
      event.event === "agent.item"
    ) {
      projectRevision++;
      descriptor.sync();
    }
    listeners.emit(event);
    endedWork.observe(event);
    if (event.event === "agent.state") {
      const { sessionId, state } = event.data as { sessionId: string; state: string };
      if (variantTasks.has(sessionId) && (state === "idle" || state === "error")) {
        variantTasks.delete(sessionId);
        emit({ event: "vocabulary.proposals.changed", data: {} });
      }
      if (problemTasks.has(sessionId) && (state === "idle" || state === "error")) {
        problemTasks.delete(sessionId);
        emit({ event: "ledger.changed", data: {} });
      }
      const read = systematicTasks.get(sessionId);
      if (read !== undefined && (state === "idle" || state === "error")) {
        systematicTasks.delete(sessionId);
        emit({ event: "systematic.changed", data: { id: read } });
      }
    }
  };

  const env = options.env ?? process.env;
  // An explicit registry keeps the data and the configuration beside it (tests, isolated runs).
  const folders = applicationFolders({
    ...options,
    ...(options.dataDir === undefined && options.registry !== undefined
      ? { dataDir: dirname(options.registry) }
      : {}),
  });
  const { dataDir, configDir } = folders;
  const registryPath = options.registry ?? layoutPath(options.projectDir, "libraryRegistry");
  const descriptor = createDescriptorKeeper({
    projectDir: options.projectDir,
    registry: registryPath,
  });
  // The registry lives outside the project; the agent's library tools read it from here (ADR-0025).
  process.env[LIBRARY_REGISTRY_ENV] = registryPath;
  const changed = (libraryId: string) => {
    emit({ event: "library.changed", data: { libraryId } });
    // New text to embed, once the model is here; a no-op otherwise.
    embeddings.schedule(libraryId);
    enrichment.schedule(libraryId);
  };
  descriptor.sync();
  // The settings, the providers, the environments and the programs of the person's computer.
  const application = createApplicationServices({
    ...options,
    ...folders,
    emit,
    project: {
      projectDir: options.projectDir,
      target: (libraryId) => library.importTarget(libraryId),
      libraries: () => library.searchTargets(),
    },
  });
  const { settings, routing, credentials, credentialsPath, plugins, providers } = application;
  const { embeddings, embeddingSupport, tectonic, ltex, lean, pandoc, engram, environments } =
    application;
  const library = createLibraryService({
    projectDir: options.projectDir,
    registry: registryPath,
    defaultLibraryRoot:
      options.defaultLibraryRoot ?? layoutPath(options.projectDir, "defaultLibrary"),
    libraryHome: join(dataDir, "libraries"),
    now,
    changed,
    embedding: embeddingSupport,
    // A metadata-provider lookup (imports.lookupDoi) goes through the app's client; absent, nobody is asked.
    ...(options.http === undefined ? {} : { http: options.http }),
    left: (documentIds) => brought.left(documentIds),
    comesWith(documentId) {
      const with_ = brought.of(documentId);
      if (with_ === undefined) return undefined;
      const { notes, marks, collections } = with_;
      return sizeOf(with_) === 0
        ? undefined
        : {
            notes: notes.length,
            marks: marks.length,
            collections: collections.map((path) => [...path]),
          };
    },
  });
  const brought = createBrought({
    projectDir: options.projectDir,
    now,
    origin: () => noteOrigin(options.projectDir),
    where() {
      const whereabouts = library.whereabouts();
      return (documentId) => {
        const now = whereabouts(documentId);
        return now === undefined || now === "waits"
          ? now
          : { ...now, name: nameOfSource(now.ref, false) ?? now.ref };
      };
    },
    bind: (labels) => noteTags.bind(labels),
    taken: () =>
      new Set(
        publicNotesOf(options.projectDir, library.scopes(), "this project").map(({ name }) => name),
      ),
    file: (arrived, collections) => taxonomy.file(arrived.libraryId, arrived.ref, collections),
    changed: () => emit({ event: "annotations.changed", data: {} }),
  });
  const bringing = createBringing((done, total) =>
    emit({ event: "library.bringing", data: { done, total } }),
  );
  const zotero = createZotero({
    projectDir: options.projectDir,
    env,
    now,
    hold: library.holdWithPdfs,
    keep: brought.keep,
    free: brought.free,
    bringing,
  });
  const endnote = createEndnote({ hold: library.holdWithPdfs, keep: brought.keep, bringing });
  const imports = createImportTasks({
    projectDir: options.projectDir,
    now,
    changed,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
    target: library.importTarget,
    ...(options.http === undefined ? {} : { http: options.http }),
  });

  const folderImport = createFolderImportActions({
    projectDir: options.projectDir,
    now,
    changed,
    target: library.importTarget,
  });

  // Providers ask for a contact address to be polite (OpenAlex, Crossref, Unpaywall). The person's
  // setting in Settings > Data sources is used unless the environment already names one.
  const providerEnv = new Proxy(env, {
    get(target, key) {
      if (key !== "KINQUIRIA_MAILTO") return Reflect.get(target, key);
      const own = target.KINQUIRIA_MAILTO;
      if (own) return own;
      const saved = settings.get({ scope: "user" }).values["sources.contactEmail"]?.value;
      return typeof saved === "string" && saved.trim() !== "" ? saved.trim() : undefined;
    },
  });
  const signer = createSigner(personActorId, () => {
    const name = settings.get({ scope: "user" }).values["person.name"]?.value;
    return typeof name === "string" && name !== "" ? name : undefined;
  });
  const fullText = createFullTextService({
    projectDir: resolve(options.projectDir),
    env: providerEnv,
    credentialsPath,
    http: options.http ?? refusingHttp(),
    ...(options.lookupHttp ? { lookupHttp: options.lookupHttp } : {}),
    now,
    target: library.importTarget,
    writable: library.writableTargets,
    changed,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
    ...(options.browser ? { browser: options.browser } : {}),
  });
  /** A build that may not go online has nobody to ask. */
  const asksByItself = (setting: "library.complete" | "library.retractions") =>
    options.http !== undefined &&
    settings.get({ scope: "project" }).values[setting]?.value === true;
  const enrichment = createEnrichmentService({
    http: options.http ?? refusingHttp(),
    now,
    target: library.importTarget,
    writable: library.writableTargets,
    changed,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
    automatic: () => asksByItself("library.complete"),
    delayMs: options.completeDelayMs,
    restMs: options.completeRestMs,
  });
  const people = createPeopleService({
    now,
    target: library.importTarget,
    writable: library.writableTargets,
    changed,
  });
  const discover = createDiscoverService({
    env: providerEnv,
    credentialsPath,
    credentials: credentials.discovery,
    http: options.http ?? refusingHttp(),
    now,
    projectDir: resolve(options.projectDir),
    library,
    libraryChanged: changed,
    async problem(id) {
      const found = (await ledger.problems.list()).find((one) => one.id === id);
      return (
        found && {
          text: found.text,
          scope: found.scope,
          statedBy: found.works.flatMap(({ relation, ref }) => (relation === "poses" ? ref : [])),
        }
      );
    },
    changed: (data) => emit({ event: "discover.changed", data }),
    progress: (data) => emit({ event: "discover.progress", data }),
  });
  // Nothing is looked for by itself where the network is not granted.
  const savedWatch =
    options.http === undefined
      ? undefined
      : createSavedWatch({
          now,
          saved: () => discover.savedList().saved,
          run: (id) => discover.savedRun({ id }, discover.search, true),
          ...options.savedWatch,
        });
  const citations = createCitationsService({
    projectDir: resolve(options.projectDir),
    library,
    http: options.http ?? refusingHttp(),
    now,
    env: providerEnv,
    credentialsPath,
    credentials: credentials.discovery,
    changed: (libraryId) => emit({ event: "discover.citations.changed", data: { libraryId } }),
  });
  const citing = createCitingService({
    projectDir: options.projectDir,
    library,
    http: options.http ?? refusingHttp(),
    now,
    env: providerEnv,
    credentialsPath,
    credentials: credentials.discovery,
  });

  const keywords = createKeywordsService({
    workspace: options.projectDir,
    now,
    concepts: () => discover.concepts({}),
    changed: () => emit({ event: "keywords.changed", data: {} }),
  });

  // A library owns its vocabulary (ADR-0038): every vocabulary service works on a library of the path.
  const scopes = createLibraryScopes(() => library.scopes());

  // Late-bound: the provenance service lends its keyword list to the selection, which it reads back for `inProject`.
  const selection: { current?: ReturnType<typeof createKeywordSelectionService> } = {};
  const membership = () => {
    if (selection.current === undefined) throw new Error("the project selection is not ready");
    return selection.current.membership();
  };

  const keywordProvenance = createKeywordProvenanceService({
    scopes,
    now,
    rows: library.keywordRows,
    changed: () => emit({ event: "keywords.changed", data: {} }),
    membership,
  });
  selection.current = createKeywordSelectionService({
    workspace: options.projectDir,
    scopes,
    now,
    forms: (libraryId) => keywordProvenance.forms(libraryId),
    ...(options.citationScanners === undefined ? {} : { scanners: options.citationScanners }),
    changed: () => emit({ event: "keywords.changed", data: {} }),
  });
  const keywordSelection = selection.current;

  const vocabulary = createVocabularyService({
    scopes,
    rows: library.keywordRows,
    now,
    changed: () => emit({ event: "vocabulary.changed", data: {} }),
    membership,
  });

  const vocabularyProposals = createVocabularyProposalsService({
    projectDir: options.projectDir,
    scopes,
    now,
    rows: library.keywordRows,
    proposalsChanged: () => emit({ event: "vocabulary.proposals.changed", data: {} }),
    vocabularyChanged: () => emit({ event: "vocabulary.changed", data: {} }),
  });

  const migration = createVocabularyMigrationService({
    workspace: options.projectDir,
    scopes,
    rows: library.keywordRows,
    now,
    changed: () => emit({ event: "vocabulary.changed", data: {} }),
  });
  const taxonomy = createVocabularyTaxonomyService({
    scopes,
    now,
    rows: library.keywordRows,
    changed: () => emit({ event: "taxonomy.changed", data: {} }),
    proposalsChanged: () => emit({ event: "vocabulary.proposals.changed", data: {} }),
    membership,
  });

  // The one walk that finds notebooks, manuscripts and maps by file type (ADR-0067 d.5). Its result is kept while the
  // project watcher is active, and dropped by the changes reported below: the watcher's and the document service's.
  const scanner = createProjectScanner({
    projectDir: options.projectDir,
    live: () => files.watch === "active",
  });

  // The one place a change made through the document service is announced: `files.changed` with the new
  // revisions, and the typed event of each path's workspace (ADR-0060, Migration step 2).
  const history = createHistory({
    projectDir: options.projectDir,
    now,
    changed: (paths) => emit({ event: "history.changed", data: { paths: [...paths] } }),
  });
  const rootOf = async (path: string) => (await manuscript.structure({ path })).root;
  const historyService = createHistoryService({
    projectDir: options.projectDir,
    history,
    documents: () => documents,
    rootOf,
  });
  const discard = discardTo(options.trash);
  const columns = createColumns({
    projectDir: options.projectDir,
    changed: (path) => emit({ event: "columns.changed", data: { path } }),
  });
  const originals = createOriginals({
    projectDir: options.projectDir,
    now,
    changed: (path) => emit({ event: "files.changed", data: { paths: [path] } }),
  });
  const cameFrom = createCameFrom({ projectDir: options.projectDir });
  const documents = createDocumentService({
    originals,
    cameFrom,
    columns,
    discard,
    projectDir: options.projectDir,
    history,
    locked: (path) => reviewCopies.locked(path),
    changed: (paths, revisions) => {
      void scanner.changed(paths);
      void manuscript.followed(paths);
      emit({ event: "files.changed", data: { paths: [...paths], revisions: { ...revisions } } });
      for (const path of paths) {
        const revision = revisions[path] as string;
        const lower = path.toLowerCase();
        if (lower.endsWith(".tex")) emit({ event: "manuscript.changed", data: { path, revision } });
        else if (lower.endsWith(".canvas"))
          emit({ event: "map.changed", data: { path, revision } });
        else if (lower.endsWith(".ipynb"))
          emit({ event: "notebook.changed", data: { path, revision } });
      }
    },
  });

  const viewerSettings = createViewerSettings({ projectDir: options.projectDir, documents });
  const descriptorEditor = createDescriptorEditor({
    projectDir: options.projectDir,
    documents,
    guard: (text) => {
      if (credentials.secrets().some((secret) => text.includes(secret)))
        throw refusal("rejected", "This text has one of your keys in it. It was not saved.");
    },
    nameOf: (id) => library.libraries().path.find((one) => one.id === id)?.name,
  });

  // Grammar and spelling of the manuscripts (M8b): one LTeX+ process at most, started by the first check and stopped when idle.
  const grammarLanguage = (): string => {
    const { user, project } = settings.effective("project");
    const stored = project.values["manuscript.language"] ?? user.values["manuscript.language"];
    return isLtexLanguage(stored) ? stored : DEFAULT_LANGUAGE;
  };
  const grammar = createLtexChecker({
    projectDir: options.projectDir,
    store: createGrammarStore({ projectDir: options.projectDir }),
    language: grammarLanguage,
    env,
    launch: async () => {
      const launcher = await ltex.launcher();
      return launcher === undefined ? undefined : { command: launcher, args: [] };
    },
  });
  // The files of proofs (ADR-0085): one Lean at most while they are written, and the check of what is proved.
  const proofs = createProofs({
    projectDir: options.projectDir,
    configDir,
    workDir: join(dataDir, "proofs"),
    lean,
    env,
    now,
    changed: (path, state) => {
      emit({ event: "proofs.changed", data: { path, state } });
      // A claim may rest on a theorem of that file.
      if (state === "ended") emit({ event: "ledger.changed", data: {} });
    },
  });
  // Each needs the other: a card waits as a suggestion, and an accepted one is put on its map.
  const mapSuggestions = createMapSuggestions({
    map: { read: (params) => map.read(params), save: (params) => map.save(params) },
    waiting: (path) => suggestions.cardsFor(path),
  });
  const packageSuggestions = createPackageSuggestions({
    projectDir: options.projectDir,
    environments,
    person: signer.person,
    now,
    changed: () => emit({ event: "environments.changed", data: {} }),
  });
  const suggestions = createSuggestionsService({
    projectDir: options.projectDir,
    maps: mapSuggestions,
    history: { wrote: history.wrote, list: history.list, keep: historyService.keep },
    ...(options.proposalsRoot === undefined ? {} : { proposalsRoot: options.proposalsRoot }),
    now,
    documents,
    signer,
    locked: (path) => reviewCopies.locked(path),
    originals,
    usedTags: async () => new Set((await notes.list()).notes.flatMap((note) => note.tags)),
    takenNotes: () => notes.takenNames(),
    bind: (labels) => noteTags.bind(labels),
    quotes: (session, path, content) => letters.quotes(session, path, content),
    changed: (path) => {
      emit({ event: "suggestions.changed", data: { path } });
      if (path.toLowerCase().endsWith(".tex"))
        emit({ event: "manuscript.review.changed", data: { path } });
    },
  });
  const voice = createVoice({
    projectDir: options.projectDir,
    now,
    libraries: () => library.scopes(),
  });
  const manuscript = createManuscriptService({
    fromRecords: (path) => fromRecords.rows(path),
    talk: (params) => fromRecords.talk(params),
    voice,
    suggestions,
    signer,
    managed: tectonic,
    pandoc: pandoc.program,
    takenNotes: () => notes.takenNames(),
    documents,
    projectDir: options.projectDir,
    scanner,
    now,
    env: options.env ?? process.env,
    prefersManaged: () => prefersManagedLatex(settings),
    storedEngine: () => {
      const { user, project } = settings.effective("project");
      const stored = project.values["manuscript.engine"] ?? user.values["manuscript.engine"];
      return stored === "pdflatex" || stored === "xelatex" || stored === "lualatex"
        ? stored
        : undefined;
    },
    languages: () => {
      try {
        return readProject(options.projectDir)?.project.languages ?? [];
      } catch {
        return [];
      }
    },
    translates: () =>
      settings.get({ scope: "project" }).values["manuscript.translate"]?.value !== false,
    citable: () => library.citable(),
    printedPageOf: createPrintedPages({
      folder: join(dataDir, "cache", "pdf"),
      target: library.importTarget,
      pagesOf: (qualifiedRef) => library.source({ qualifiedRef }).metadata.pages,
    }),
    sources: () => library.sources({}).rows,
    libraries: () => library.scopes(),
    ledgerRoots: () => library.ledgerRoots(),
    ledgers: () => library.ledgers(),
    changed: (path, revision) => emit({ event: "manuscript.changed", data: { path, revision } }),
    reviewChanged: (path) => emit({ event: "manuscript.review.changed", data: { path } }),
  });

  const reviewCopies = createReviewCopies({
    projectDir: options.projectDir,
    signer,
    now,
    history,
    filesOf: historyService.filesOf,
    rootOf,
    comments: manuscript.commentStore,
    suggestions,
  });

  const map = createMapService({
    discard,
    libraries: () => library.scopes(),
    documents,
    scanner,
    projectDir: options.projectDir,
    sourceExists: (qualifiedRef) => {
      try {
        library.source({ qualifiedRef });
        return true;
      } catch {
        return false;
      }
    },
    changed: (path, revision) => emit({ event: "map.changed", data: { path, revision } }),
  });

  // ADR-0053: the stored limits (project value, else user, else the default), read as each cell starts.
  const notebookLimits = (): { wallSeconds?: number; idleSeconds?: number } => {
    try {
      const { values } = settings.get({ scope: "project" });
      const wall = values["notebook.cellSeconds"]?.value;
      const idle = values["notebook.idleSeconds"]?.value;
      return {
        ...(typeof wall === "number" ? { wallSeconds: wall } : {}),
        ...(typeof idle === "number" ? { idleSeconds: idle } : {}),
      };
    } catch {
      return {};
    }
  };

  /** A notebook's kernel started, restarted or stopped (by itself, when nobody used it): the views ask again. */
  const kernelChanged = (path: string): void => {
    sessions.noteProcess(path);
    // A job says itself how it goes.
    if (isJobSession(path)) return;
    const console = consoleOf(path);
    if (console === undefined) return void emit({ event: "notebook.kernel", data: { path } });
    scripts.console.noteProcess(console);
    emit({ event: "console.kernel", data: { console } });
  };
  // The host's Python is a stop-gap for tests and development (ADR-0044 amendment): asked for with a fixed
  // interpreter in the options or KINQUIRIA_PYTHON_KERNEL=host. Otherwise the kernel runs in the default environment
  // and, with none, says so and does not fall back to the host.
  const hostPython =
    options.pythonKernel !== undefined &&
    (typeof options.pythonKernel.python === "string" || env.KINQUIRIA_PYTHON_KERNEL === "host");
  let hostAnswer: ReturnType<typeof pythonKernelAvailability> | undefined;
  /** Whether the host's Python can run a cell. Asked once: it starts the interpreter three times. */
  const hostAvailability = () => {
    const python = options.pythonKernel?.python;
    hostAnswer ??= pythonKernelAvailability(typeof python === "string" ? { python } : {});
    return hostAnswer;
  };
  /** Kernels that start in a folder: the project, or a copy of it. */
  const kernelsIn = (cwd: string, onProcess?: (session: string) => void): KernelSessions => {
    const hosted:
      | {
          readonly kernels?: KernelHost;
          readonly reason?: string;
          readonly version?: string;
          readonly gate?: (wanted: WantedKernel) => KernelGate;
        }
      | undefined =
      options.pythonKernel === undefined || options.kernel !== undefined
        ? undefined
        : hostPython
          ? (() => {
              const availability = hostAvailability();
              if (!availability.ok)
                return { reason: availability.reason ?? "the local Python kernel is unavailable" };
              return {
                ...(availability.version === undefined ? {} : { version: availability.version }),
                kernels: createPythonKernelHost({
                  ...options.pythonKernel,
                  cwd,
                  limits: () => notebookLimits(),
                  ...(onProcess === undefined ? {} : { onProcess }),
                }),
              };
            })()
          : {
              kernels: createPythonKernelHost({
                ...options.pythonKernel,
                python: () => environments.defaultEnvironment()?.python,
                // Python's is the interpreter's own; another language's is started by its name.
                kernelName: (path) => {
                  const kernels = environments.defaultEnvironment()?.kernels ?? [];
                  const chosen = chooseKernel(kernels, sessions.wantedBy(path));
                  return chosen?.language === "python" ? undefined : chosen?.name;
                },
                cwd,
                limits: () => notebookLimits(),
                ...(onProcess === undefined ? {} : { onProcess }),
              }),
              gate: (wanted): KernelGate => {
                const chosen = environments.defaultEnvironment();
                if (chosen === undefined)
                  return {
                    reason: "no environment: create one to run this notebook",
                    needsEnvironment: true,
                  };
                const kernel = chooseKernel(chosen.kernels, wanted);
                const { language } = wanted;
                // An environment whose packages declare no kernel is asked for Python's: the worker says what it lacks.
                const missing =
                  kernel === undefined && (chosen.kernels.length > 0 || language !== "python");
                return {
                  ...(missing
                    ? {
                        reason: `the environment ${chosen.name} has no kernel for ${language}`,
                        missingLanguage: language,
                      }
                    : {}),
                  description: {
                    environment: chosen.name,
                    language,
                    jupyterLab: chosen.jupyterLab,
                    ...(language !== "python"
                      ? kernel?.version === undefined
                        ? {}
                        : { version: kernel.version }
                      : chosen.pythonVersion === undefined
                        ? {}
                        : { python: chosen.pythonVersion }),
                    ...(chosen.lockDigest === undefined ? {} : { lockfile: chosen.lockDigest }),
                    // ADR-0042 amendment: the environment is the boundary and no OS sandbox is applied.
                    sandboxed: false,
                  },
                };
              },
            };

    const sessions: KernelSessions = createKernelSessions({
      ...(options.kernel === undefined ? {} : { kernel: options.kernel }),
      ...(hosted?.kernels === undefined ? {} : { kernels: hosted.kernels }),
      ...(hosted?.reason === undefined ? {} : { kernelUnavailableReason: hosted.reason }),
      ...(hosted?.gate === undefined ? {} : { kernelGate: hosted.gate }),
      ...(hosted?.kernels === undefined || hosted.gate !== undefined
        ? {}
        : {
            // ADR-0044 decision 6: the local kernel uses the host's Python and is not sandboxed.
            kernelDescription: {
              ...(hosted.version === undefined ? {} : { python: hosted.version }),
              environment: "host toolchain only",
              sandboxed: false,
            },
          }),
      ...(hosted?.kernels === undefined ? {} : { idleSeconds: () => notebookLimits().idleSeconds }),
    });
    return sessions;
  };
  // The kernels of the notebooks and of the consoles of scripts (ADR-0073 decision 5).
  const sessions = kernelsIn(options.projectDir, kernelChanged);

  const lab = createJupyterLab({ projectDir: options.projectDir });
  const notebook = createNotebookService({
    takenNotes: () => notes.takenNames(),
    documents,
    scanner,
    projectDir: options.projectDir,
    ...(options.now === undefined ? {} : { now: options.now }),
    sessions,
    openLab: (path) => {
      const place = environments.defaultEnvironment();
      if (place?.python === undefined)
        throw refusal("rejected", "no environment: create one to open JupyterLab");
      if (!place.jupyterLab)
        throw refusal(
          "rejected",
          "JupyterLab is not in the environment {name}: add the package jupyterlab to it",
          { name: place.name },
        );
      return lab.open({ name: place.name, python: place.python }, path);
    },
    newKernel: () => environments.defaultEnvironment()?.kernels[0],
    changed: (path, revision) => emit({ event: "notebook.changed", data: { path, revision } }),
    output: (runId, cellId, output) =>
      emit({ event: "notebook.output", data: { runId, cellId, output } }),
    clear: (runId, cellId, wait) =>
      emit({ event: "notebook.output.clear", data: { runId, cellId, wait } }),
    inputRequested: (runId, cellId, prompt, password) =>
      emit({ event: "notebook.input.request", data: { runId, cellId, prompt, password } }),
    done: (runId, status, report) =>
      emit({ event: "notebook.run.done", data: runDone(runId, status, report) }),
  });

  const scripts = createScriptsService({
    takenNotes: () => notes.takenNames(),
    projectDir: options.projectDir,
    documents,
    scanner,
    sessions,
    ...(options.now === undefined ? {} : { now: options.now }),
    entry: (entry) => emit({ event: "console.entry", data: { entry } }),
    output: (console, id, output) =>
      emit({ event: "console.output", data: { console, id, output } }),
    clear: (console, id, wait) =>
      emit({ event: "console.output.clear", data: { console, id, wait } }),
    cleared: (console) => emit({ event: "console.cleared", data: { console } }),
  });

  const jobTask = ({ id, name, path, state }: Job) => ({
    id,
    kind: "job" as const,
    owner: "app" as const,
    state:
      state === "running"
        ? ("running" as const)
        : state === "finished"
          ? ("done" as const)
          : state === "stopped"
            ? ("cancelled" as const)
            : ("failed" as const),
    name,
    path,
  });
  const checkTask = (check: ResultsCheck) => ({
    id: `check-${check.at}`,
    kind: "check" as const,
    owner: "app" as const,
    state:
      check.state === "running"
        ? ("running" as const)
        : check.state === "done"
          ? ("done" as const)
          : check.state === "failed"
            ? ("failed" as const)
            : ("cancelled" as const),
    progress: {
      done: check.analyses.filter(({ state }) => state !== "waiting" && state !== "running").length,
      total: check.analyses.length,
    },
  });
  const jobs = createJobsService({
    projectDir: options.projectDir,
    sessions,
    code: (path, cells) =>
      cells === undefined ? scripts.jobCode(path) : notebook.jobCode(path, cells),
    changed: (path) => emit({ event: "jobs.changed", data: { path } }),
    emit: (job) => emit({ event: "task.updated", data: { task: jobTask(job) } }),
  });

  const filesOfAnalysis = async (path: string) =>
    extname(path).toLowerCase() === ".py" ? scripts.lastFiles(path) : notebook.lastFiles(path);
  const resultsCheck = createResultsCheck({
    projectDir: options.projectDir,
    copies: join(dataDir, "checks"),
    kernelsIn: (folder) => kernelsIn(folder),
    code: (path, bytes) =>
      extname(path).toLowerCase() === ".py"
        ? scripts.jobCode(path, bytes)
        : notebook.jobCode(path, undefined, bytes),
    analyses: async () => {
      const { files } = await scanner.scan();
      return [...files.script, ...files.notebook];
    },
    files: filesOfAnalysis,
    wasWhole: scripts.wasWhole,
    isOriginal: (path) => originals.of(path) !== undefined,
    now,
    changed: (check) => {
      emit({ event: "results.check.changed", data: {} });
      emit({ event: "task.updated", data: { task: checkTask(check) } });
    },
  });

  const remote = createRemoteWork({
    projectDir: options.projectDir,
    configDir,
    env,
    now,
    emit,
    project: {
      documents,
      cameFrom,
      notes: { taken: () => notes.takenNames(), tags: (tags) => noteTags.bind(tags) },
    },
    limits: notebookLimits,
    analysis: {
      code: (path, cells) =>
        cells === undefined && extname(path).toLowerCase() === ".py"
          ? scripts.jobCode(path)
          : notebook.jobCode(path, cells),
      files: filesOfAnalysis,
      packs: createEnvironmentPacks(environments),
      stays: () => settings.get({ scope: "project" }).values["computers.stay"]?.value === true,
      waiting: (path) => suggestions.waitingFile(path),
    },
  });

  /** A result was kept: there is one more to compare. */
  const keptOne = async <T>(kept: Promise<T>): Promise<T> => {
    const answer = await kept;
    emit({ event: "results.check.changed", data: {} });
    return answer;
  };

  const notebookPermissions = createNotebookPermissions({
    configDir,
    projectDir: options.projectDir,
    now,
  });

  const hdf5 = createHdf5Service({ projectDir: options.projectDir });
  const mesh = createMeshService({ projectDir: options.projectDir });
  const fits = createFitsService({ projectDir: options.projectDir });
  const files = createFilesService({
    projectDir: options.projectDir,
    ...(options.watch === undefined ? {} : { watch: options.watch }),
    ...(options.watchFn === undefined ? {} : { watchFn: options.watchFn }),
    changed: (paths) => {
      emit({ event: "files.changed", data: { paths } });
      void scanner.changed(paths);
      void manuscript.followed(paths);
      void manuscript.noteChanged(paths);
      void map.noteChanged(paths);
      void notebook.noteChanged(paths);
    },
  });

  const reader = createReaderService(
    {
      scans: createScanText({
        projectDir: options.projectDir,
        home: join(dataDir, "tools", "ocr"),
        env: options.env ?? process.env,
        ...(options.scanEngine === undefined ? {} : { engine: options.scanEngine }),
        emit: (data) => emit({ event: "reader.scan.changed", data }),
      }),
      changed,
      now,
      projectDir: options.projectDir,
      target: (libraryId) => library.importTarget(libraryId),
      title: (qualifiedRef) => {
        try {
          const title = library.source({ qualifiedRef }).metadata.title;
          return title === "" ? undefined : title;
        } catch {
          return undefined;
        }
      },
    },
    { folder: join(dataDir, "cache", "pdf") },
  );
  /** What a person calls a reference ("Okonkwo 2019"); `cited`, as a sentence cites it ("Okonkwo et al. 2019"). */
  const nameOfSource = (qualifiedRef: string, cited: boolean): string | undefined => {
    try {
      const { authors, year, title } = library.source({ qualifiedRef }).metadata;
      const who = cited ? citedWho(authors) : familyName(authors[0] ?? "");
      return who !== "" && year !== undefined ? `${who} ${year}` : title;
    } catch {
      return undefined;
    }
  };
  const sourceName = (qualifiedRef: string) => nameOfSource(qualifiedRef, false);
  const notes = createNotesService({
    discard,
    projectDir: options.projectDir,
    now,
    documents,
    libraries: () =>
      library.scopes().map((scope) => ({
        ...scope,
        name: readLibraryManifest(scope.root)?.name ?? scope.id,
      })),
    mapFiles: () => map.filesNamed(),
    manuscripts: () => manuscriptsByNote(options.projectDir, scanner),
    claims: () => ledger.claimsByNote(),
    conversations: () => agent.sessionsByNote(),
    sourceName,
    bind: (labels, held) => noteTags.bind(labels, held),
  });
  const noteTags = createNoteTagsService({
    projectDir: options.projectDir,
    selection: () => keywordSelection.list({}),
    themes: () =>
      scopes.all().flatMap((scope) => {
        // A theme includes a keyword by its normal form or a preferred term by its id.
        const terms = new Map(listConcepts(scope.root).map((c) => [c.id, c.preferredLabel]));
        return currentThemes(scope.root)
          .filter((theme) => !theme.reserved)
          .map(({ id, label, includes }) => ({
            libraryId: scope.id,
            id,
            label,
            includes: includes.map((entry) => terms.get(entry) ?? entry),
          }));
      }),
    review: {
      scopes,
      now,
      person: personActorId,
      forms: (libraryId) => keywordProvenance.forms(libraryId),
      terms: (libraryId) =>
        listConcepts(scopes.read(libraryId).root).map(({ id, preferredLabel }) => ({
          id,
          label: preferredLabel,
        })),
      select: (item, selected) =>
        selected
          ? keywordSelection.add({ items: [item] })
          : keywordSelection.remove({ items: [item] }),
      retag: (next) => notes.retag(next),
      changed: () => {
        emit({ event: "keywords.changed", data: {} });
        emit({ event: "vocabulary.proposals.changed", data: {} });
      },
    },
  });
  /** The columns a table has now, with what was said of each. */
  const describedTable = async (path: string): Promise<DescribedTable> => {
    const read = await documents.read({ path });
    if (read.format !== "csv") throw refusal("rejected", "this file is not a table");
    const said = columns.of(path);
    return {
      delimiter: read.facts.delimiter,
      columns: read.facts.columns
        .map((name) => name.trim())
        .filter(Boolean)
        .map((name) => ({ name, ...said.get(name) })),
    };
  };
  const reading = createReading({
    projectDir: options.projectDir,
    now,
    current: (ref) => library.currentRef(ref),
    changed: () => emit({ event: "reading.changed", data: {} }),
  });
  /** What the agent is told a marked work is; a library that is not here now has only its id. */
  const sourceTitle = (qualifiedRef: string): string => {
    try {
      return library.source({ qualifiedRef }).metadata.title;
    } catch {
      return "not in the libraries of the project now";
    }
  };
  const studyPlan = createStudyPlan({
    projectDir: options.projectDir,
    now,
    person: personActorId,
    keptAt: () => listArtifacts(options.projectDir).map(({ createdAt }) => createdAt),
    changed: () => emit({ event: "ledger.changed", data: {} }),
  });
  const ledger = createLedgerService({
    plan: studyPlan,
    keptAt: (file) => keptAt(options.projectDir, file),
    libraries: () => library.ledgers(),
    actor: personActorId,
    now,
    pdfFile: assetFile,
    passages: () => annotations.passages(),
    result: (id) => ownResult(options.projectDir, id),
    kept: (file, hash) => readKept(options.projectDir, file, hash, Number.POSITIVE_INFINITY),
    standing: (path, name) => proofs.standing(path, name),
    newerResult: (file) => newerResult(options.projectDir, file),
    oldData: (file) => oldData(options.projectDir, file),
    notebookOf: (file) => notebookOf(options.projectDir, file),
    keptPlace: (file) => keptPlace(options.projectDir, file),
    sourceName: (ref) => nameOfSource(ref, true),
    shortName: sourceName,
    changed: () => emit({ event: "ledger.changed", data: {} }),
    ...(options.watch === undefined ? {} : { watch: options.watch }),
    ...(options.watchFn === undefined ? {} : { watchFn: options.watchFn }),
  });
  const readPlan = async () => studyPlan.read((await ledger.claims()).claims);
  const keptUses = createKeptUses({
    discard,
    projectDir: options.projectDir,
    notes: () => listNotes(options.projectDir, library.scopes()),
    claims: async () => (await ledger.records()).results,
    deleted: (path) => documents.announce(path, "absent"),
  });
  const merges = createMergeService({
    projectDir: options.projectDir,
    libraries: { target: library.importTarget, writable: library.writableTargets },
    claimsNaming: ledger.claimsNaming,
    before: () => void library.citable(),
    person: personActorId,
    now,
    changed,
  });
  const retractions = createRetractionService({
    http: options.http ?? refusingHttp(),
    now,
    person: personActorId,
    target: library.importTarget,
    writable: library.writableTargets,
    claims: ledger.claimsByReference,
    mark: ledger.markSource,
    nameOf: sourceName,
    changed,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
    automatic: () => asksByItself("library.retractions"),
    watch: options.retractionWatch,
  });
  const dois = createDoiMatchService({
    http: options.http ?? refusingHttp(),
    now,
    person: personActorId,
    target: library.importTarget,
    writable: library.writableTargets,
    setDoi: (qualifiedRef, doi) => library.sourceEdit({ qualifiedRef, fields: { doi } }),
    changed,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
  });
  const citationCounts = createCitationCountService({
    http: options.http ?? refusingHttp(),
    now,
    target: library.importTarget,
    writable: library.writableTargets,
    changed,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
  });
  const annotations = createAnnotationsService({
    libraries: () => library.scopes(),
    projectDir: options.projectDir,
    now,
    changed: () => emit({ event: "annotations.changed", data: {} }),
    current: library.currentRef,
    assertUnused: (path) => notes.assertUnused(path),
    bind: (labels, held) => noteTags.bind(labels, held),
  });

  /** The doors of the application's tools, for one conversation: those of its own agent, and of the ones of other programs. */
  const agentPorts = {
    notebookPort: (conversation?: ConversationFacts) => createNotebookPort(notebook, conversation),
    manuscriptPort: manuscript.portFor,
    suggestionPort: suggestions.portFor,
    scriptPort: createScriptPort(
      scripts,
      documents,
      sessions.info,
      suggestions.waitingFile,
      createResultsCheckPort(resultsCheck),
    ),
    /** `shows`: whether what a reference says can be given; a program of outside is not shown every library. */
    readingTools: (
      conversation?: ConversationFacts,
      shows: (qualifiedRef: string) => boolean = () => true,
    ) => [
      ...claimTools(
        createClaimPort({
          claims: () => ledger.claims(),
          claim: async (id) => withoutHidden(await ledger.claim(id), shows),
          waiting: () => ledger.waiting(),
          checked: (check) =>
            ledger.checked(check, conversation?.model() ?? "a model that was not named"),
        }),
      ),
      ...studyPlanTools(() => readPlan()),
      ...columnTools({
        read: async (path) => (await describedTable(path)).columns,
        describe: async (path, said) => columns.save({ path, columns: said }),
      }),
      ...readingListTools(async () =>
        reading
          .marks()
          .filter(({ qualifiedRef }) => shows(qualifiedRef))
          .map(({ qualifiedRef, state, takeaway }) => ({
            ref: qualifiedRef,
            title: sourceTitle(qualifiedRef),
            ...(state === undefined ? {} : { state }),
            ...(takeaway === undefined ? {} : { takeaway }),
          })),
      ),
      ...depositTools(() => deposit.read()),
      ...fileSearchTools((asked) => files.search(asked)),
      ...keptTools(createKeptPort(options.projectDir)),
    ],
  };
  const agentOptions = application.usage.counted(
    options.agent ??
      configuredAgent({
        providers,
        routing,
        credentials,
        subscriptionsPath: application.subscriptionsPath,
        plugins: plugins.paths,
        projectDir: options.projectDir,
        // The agent's own Pi environment is configuration.
        dataDir: configDir,
        memory: options.memory === undefined ? engram.address : undefined,
        proofPort: proofs.port,
        computersPort: remote.port,
        connectorsPort: application.connectors.port,
        foldersPort: remote.foldersPort,
        commandEnvironment: () => environments.commandEnvironment(),
        ...agentPorts,
        notebookPermissions,
      }),
  );
  // The calls that judge the works of a search are made by the harness itself, in this process.
  (globalThis as Record<symbol, unknown>)[Symbol.for("kinquiria.spent")] = application.usage.spent;
  const groundedSources =
    options.groundedSources ??
    createGroundedSources({ projectDir: options.projectDir, scopes: () => library.scopes() });
  const agent = createAgentService({
    resultName(id) {
      const result = ownResult(options.projectDir, id);
      if (result === undefined) return undefined;
      const newer =
        result.type === "table" ? newerResult(options.projectDir, result.file)?.id : undefined;
      return {
        name: result.title,
        type: result.type,
        ...(newer === undefined ? {} : { newer }),
      };
    },
    sessionRun: discover.sessionRun,
    sources: groundedSources,
    sites: notebookPermissions,
    ...(options.keepSessions ? { sessionsDir: layoutPath(options.projectDir, "sessions") } : {}),
    agent: agentOptions,
    now,
    emit,
  });
  const outside = createOutsideAgents({
    projectDir: options.projectDir,
    access: createOutsideAccess({ configDir, projectDir: options.projectDir }),
    now,
    sources: groundedSources,
    command: options.outsideCommand,
    attended: options.unattended !== true,
    converse: (program) => agent.outside(program),
    extensionsFor: (facts, shows) =>
      piExtension({
        notebook: agentPorts.notebookPort(facts),
        scripts: agentPorts.scriptPort,
        manuscript: agentPorts.manuscriptPort(facts.said, facts.model),
        suggestions: agentPorts.suggestionPort(() => facts.id),
        reading: agentPorts.readingTools(facts, shows),
      }) as ToolExtension,
    changed: () => emit({ event: "agent.outside.changed", data: {} }),
  });
  // The door is open only while the person lets other programs in. With nobody in front it is for a second program, so that two
  // of them do not write in the same project each on its own.
  let door: Promise<Awaited<ReturnType<typeof openDoor>> | undefined> = Promise.resolve(undefined);
  const attendDoor = () => {
    door = door
      .then(async (open) => {
        const wanted = !closed && (options.unattended === true || outside.get().does !== undefined);
        if (wanted === (open !== undefined)) return open;
        open?.close();
        return wanted
          ? openDoor({
              configDir,
              projectDir: options.projectDir,
              serve: outside.serve,
              attended: options.unattended !== true,
            })
          : undefined;
      })
      .catch(() => undefined);
  };
  attendDoor();
  /**
   * What every method that starts work of the agent asks first: the agent can work now, or the call is refused with
   * what `agent.status` gives as the reason.
   */
  const agentGate = (): void => {
    const status = agent.status();
    if (status.available) return;
    throw status.reason === undefined
      ? refusal("agent_unavailable", "No agent is connected.")
      : // The reason is the state of the providers, sometimes an error of one of them passed on: not one sentence of ours.
        new MethodError("agent_unavailable", status.reason);
  };
  const store = options.memory ?? { address: engram.address };
  // It is ready before the agent asks: a turn does not wait for a program that starts.
  if (options.memory === undefined) void engram.address();
  const memory = createMemoryService({
    projectDir: options.projectDir,
    now,
    takenNotes: () => notes.takenNames(),
    store,
    async noted(path) {
      const { revision } = await notes.read(path);
      documents.announce(path, revision);
    },
    changed: () => emit({ event: "agent.memory.changed", data: {} }),
  });
  // Read by the harness extension at each message, in this process.
  const looking = createLooking(options.projectDir, remote.computerOf);
  const readMention = mentionReader({
    document: (path) => documents.read({ path }),
    note: (path) => notes.read(path),
    claim: (id) => ledger.claim(id),
    reference: async (qualifiedRef) =>
      library.source({ qualifiedRef: library.currentRef(qualifiedRef) }),
    reading: (ref) => reading.marks().find((mark) => mark.qualifiedRef === ref),
  });
  (globalThis as Record<symbol, unknown>)[Symbol.for("kinquiria.looking")] = looking.state;
  const reviews = createReviewsService({
    projectDir: options.projectDir,
    now,
    emit,
    agent: agentOptions,
    spent: application.usage.spent,
    routing,
    revision: () => projectRevision,
    freeze: {
      documents,
      structure: (path) => manuscript.structure({ path }),
      lastCleanRun: scripts.lastCleanRun,
      numbers: (path) => submission.numbers(path),
      keptOf: (ids) =>
        listReferences(options.projectDir).flatMap((one) =>
          (one.type === "figure" || one.type === "table") && ids.includes(one.id)
            ? [one.anchor.artifact]
            : [],
        ),
      ledgers: () => library.ledgers(),
      citable: () => library.citable(),
    },
    again: resultsCheck,
    library: (limit) =>
      library
        .sources({ limit })
        .rows.map(({ qualifiedRef, title }) => ({ ref: qualifiedRef, title })),
    writable: (libraryId) => !library.importTarget(libraryId).readOnly,
  });
  const pictures = createPictureAsk({
    agent: agentOptions,
    routing,
    providers,
    spent: application.usage.spent,
  });
  const charts = createCharts(documents, pictures, {
    projectDir: options.projectDir,
    now,
    takenNotes: () => notes.takenNames(),
  });
  const figures = createFigures(documents, {
    projectDir: options.projectDir,
    now,
    takenNotes: () => notes.takenNames(),
    agent: agentOptions,
    routing,
    spent: application.usage.spent,
    language: grammarLanguage,
  });
  const printed = createPrinted(documents, pictures);
  const equationTies = createEquationTies({
    projectDir: options.projectDir,
    now,
    signer,
    manuscript,
    standing: (path, name) => proofs.standing(path, name),
    changed: (path) => emit({ event: "proofs.ties.changed", data: { path } }),
  });
  const submission = createSubmissionService({
    equationTies,
    projectDir: options.projectDir,
    now,
    signer,
    manuscript,
    suggestions,
    reviewChanged: (path) => emit({ event: "manuscript.review.changed", data: { path } }),
    keep: (path) => historyService.keep(path, { own: "submission" }),
    citable: () => library.citable(),
    copied: (path) => voice.copied({ path }),
    ledgerRoots: () => library.ledgerRoots(),
    ledger: { claims: () => ledger.claims(), claim: (id) => ledger.claim(id) },
    reviews,
    work: () => agent.work(),
    agent: agentOptions,
    routing,
    spent: application.usage.spent,
    language: grammarLanguage,
    changed: (path) => emit({ event: "submission.changed", data: { path } }),
  });
  const letters = createLetters({
    submission,
    history,
    documents,
    language: grammarLanguage,
    tell: (sessionId, text, shown) => agent.prompt({ sessionId, text, shown }),
  });
  const references = createReferencesService({
    takenNotes: () => notes.takenNames(),
    projectDir: options.projectDir,
    now,
    transcript: async (sessionId) => (await agent.transcript({ sessionId })).items,
    notebook: (params) => notebook.makeNote(params),
    console: (params) => scripts.makeNote(params),
    pdf: async (params) => (await annotations.create(params)).annotation,
    manuscript: (params) => manuscript.note(params),
  });

  /** What proposes something about the keywords of a library: a session of the agent with only the tools of that work. */
  const proposing: Proposing = {
    workspace: options.projectDir,
    scopes,
    ready: agentGate,
    async start({ text, shown, work, tools }) {
      const created = await agent.create({ kind: "research", work, tools });
      variantTasks.add(created.sessionId);
      agent.prompt({ sessionId: created.sessionId, text, shown });
      return created.sessionId;
    },
  };
  const keywordCounts = (scope: { id: string }) =>
    keywordProvenance.provenance({ libraryId: scope.id }).keywords.map((row) => ({
      label: row.forms[0]?.label ?? row.normalForm,
      sources: row.documentCount,
    }));

  const keywordVariants = createKeywordVariantsService({
    ...proposing,
    rows: library.keywordRows,
  });

  const keywordInference = createKeywordInferenceService({
    ...proposing,
    now,
    keywords: keywordCounts,
    changed: () => emit({ event: "keywords.changed", data: {} }),
  });

  const lookForProblems = createProblemSearch({
    workspace: options.projectDir,
    libraries: () => library.ledgers(),
    sources: (params) => library.sources(params),
    themeName: (libraryId, themeId) =>
      readTaxonomy(scopes.read(libraryId).root).themes.find(({ id }) => id === themeId)?.label,
    problems: ledger.problems.list,
    claims: async () => (await ledger.claims()).claims,
    ready: agentGate,
    async start({ text, shown, work, tools }) {
      const created = await agent.create({ kind: "research", work, tools });
      problemTasks.add(created.sessionId);
      emit({ event: "ledger.changed", data: {} });
      agent.prompt({ sessionId: created.sessionId, text, shown });
      return created.sessionId;
    },
  });

  const systematic = createSystematicService({
    workspace: resolve(options.projectDir),
    now,
    actor: personActorId(),
    scopes: () => library.scopes(),
    search: (params) => discover.search(params),
    reference: (qualifiedRef) => library.source({ qualifiedRef }),
    changed: (id) => emit({ event: "systematic.changed", data: { id } }),
    ready: agentGate,
    async start({ review, text, shown, work, tools }) {
      const created = await agent.create({ kind: "research", work, tools });
      systematicTasks.set(created.sessionId, review);
      agent.prompt({ sessionId: created.sessionId, text, shown });
      return created.sessionId;
    },
    reading: (id) => [...systematicTasks.values()].includes(id),
  });
  const fromRecords = createFromRecords({
    projectDir: resolve(options.projectDir),
    now,
    signer,
    manuscript,
    suggestions,
    reviewChanged: (path) => emit({ event: "manuscript.review.changed", data: { path } }),
    language: grammarLanguage,
    results: () => resultsCheck.read(),
    plan: () => studyPlan.read([]),
    files: filesOfAnalysis,
    isOriginal: (path) => originals.of(path) !== undefined,
    environment: () => environments.defaultEnvironment(),
    packages: (name) => environments.packages(name),
    reviews: () => systematic.list().reviews.map(({ id }) => systematic.material(id)),
  });
  const deposit: Deposit = createDeposit({
    describedTable: async (path) => {
      if (!/\.(csv|tsv)$/i.test(path) || columns.of(path).size === 0) return undefined;
      const table = await describedTable(path);
      return table.columns.some(({ what, unit }) => (what ?? unit) !== undefined)
        ? table
        : undefined;
    },
    projectDir: resolve(options.projectDir),
    now,
    signer,
    title: () => descriptorEditor.get().title || basename(options.projectDir),
    language: grammarLanguage,
    files: filesOfAnalysis,
    results: () => resultsCheck.read(),
    plan: () => studyPlan.read([]),
    theorems: () => proofs.accepted(),
    equations: () => equationTies.held(),
    support: {
      scanner,
      citable: () => library.citable(),
      references: () => readReferences(options.projectDir, library.scopes()),
      claims: () => ledger.accepted(),
      current: (ref) => library.currentRef(ref),
    },
    environment: () => environments.defaultEnvironment(),
    packages: (name) => environments.packages(name),
    manuscript,
    suggestions,
    reviewChanged: (path) => emit({ event: "manuscript.review.changed", data: { path } }),
    changed: () => emit({ event: "deposit.changed", data: {} }),
  });
  const reviewWriter = createReviewWriter({
    workspace: resolve(options.projectDir),
    now,
    material: (id) => systematic.material(id),
    citable: () => library.citable(),
    pandoc: async () => {
      const program = await pandoc.program();
      return program === undefined ? undefined : pandocAt(program);
    },
  });

  const themeProposals = createThemeProposalsService({
    ...proposing,
    now,
    keywords: keywordCounts,
    changed: () => emit({ event: "vocabulary.proposals.changed", data: {} }),
  });

  type Table = {
    [M in Exclude<keyof Methods, keyof typeof PROJECT_METHODS>]: (
      params: Methods[M]["params"],
    ) => unknown;
  };
  const prepare = createProjectPreparation({
    makeDefaultLibrary: () => library.makeDefault(),
    projectDir: resolve(options.projectDir),
    emit,
    revision: () => projectRevision,
    read: async (method, params) =>
      (await (table[method as keyof Table] as (params: never) => unknown)(
        params as never,
      )) as never,
  });
  /** Sends the agent a message, with what it is about, what it names and the files that go with it. */
  const tellAgent = async ({
    mentions = [],
    about,
    files: given = [],
    ...params
  }: Methods["agent.prompt"]["params"] & { from?: string }) => {
    const attached =
      given.length === 0
        ? undefined
        : await attach(given, async (path) => {
            const read = await files.read({ path });
            return read.kind === "text" ? { text: read.text, whole: !read.truncated } : undefined;
          });
    const named = mentions.length === 0 ? undefined : await tellMentions(mentions, readMention);
    return agent.prompt({
      ...params,
      shown: params.text,
      ...(about === undefined ? {} : { about }),
      ...(mentions.length === 0 ? {} : { mentions }),
      ...(named === undefined ? {} : { read: named.read }),
      ...(attached === undefined ? {} : { files: attached.shown }),
      text: [
        ...(about === undefined ? [] : [about]),
        params.text,
        ...(named === undefined ? [] : [named.told]),
        ...(attached === undefined ? [] : [attached.told]),
      ].join("\n\n"),
    });
  };
  const table: Table = {
    ...application.table,
    "project.prepare": () => prepare(),
    "keywords.project.list": () => keywords.list(),
    "keywords.project.add": (params) => keywords.add(params),
    "keywords.recognise": (params) => keywords.recognise(params),
    "keywords.provenance": (params) => keywordProvenance.provenance(params),
    "keywords.selection.list": (params) => keywordSelection.list(params),
    "keywords.selection.add": (params) => keywordSelection.add(params),
    "keywords.selection.remove": (params) => keywordSelection.remove(params),
    "keywords.documents": (params) => keywordProvenance.documents(params),
    "keywords.manual.check": (params) => keywordProvenance.check(params),
    "keywords.manual.create": (params) => keywordProvenance.create(params),
    "keywords.variants.ask": (params) => keywordVariants.ask(params),
    "keywords.infer.ask": (params) => keywordInference.inferAsk(params),
    "keywords.infer.list": (params) => keywordInference.inferList(params),
    "keywords.infer.decide": (params) => keywordInference.inferDecide(params),
    "keywords.infer.reopen": (params) => keywordInference.inferReopen(params),
    "keywords.groupings.ask": (params) => keywordInference.groupingsAsk(params),
    "vocabulary.concepts.list": (params) => vocabulary.list(params),
    "vocabulary.concept.bind": (params) => vocabulary.bind(params),
    "vocabulary.concept.unbind": (params) => vocabulary.unbind(params),
    "vocabulary.concept.rename": (params) => vocabulary.rename(params),
    "vocabulary.migration.plan": () => migration.plan(),
    "vocabulary.migration.run": () => migration.run(),
    "vocabulary.migration.cleanup": (params) => migration.cleanup(params),
    "vocabulary.proposals.list": (params) => vocabularyProposals.list(params),
    "vocabulary.proposals.generate": (params) => vocabularyProposals.generate(params),
    "vocabulary.importFile": (params) => vocabularyProposals.importFile(params),
    "vocabulary.proposal.accept": (params) => vocabularyProposals.accept(params),
    "vocabulary.proposal.reject": (params) => vocabularyProposals.reject(params),
    "vocabulary.proposal.split": (params) => vocabularyProposals.split(params),
    "vocabulary.proposal.reopen": (params) => vocabularyProposals.reopen(params),
    "taxonomy.themes.ask": (params) => themeProposals.ask(params),
    "taxonomy.themes.list": (params) => themeProposals.list(params),
    "taxonomy.themes.reject": (params) => themeProposals.reject(params),
    "taxonomy.themes.reopen": (params) => themeProposals.reopen(params),
    "taxonomy.get": (params) => taxonomy.get(params),
    "taxonomy.theme.save": (params) => taxonomy.saveTheme(params),
    "taxonomy.theme.move": (params) => taxonomy.moveTheme(params),
    "taxonomy.theme.delete.preview": (params) => taxonomy.previewDelete(params),
    "taxonomy.theme.delete": (params) => taxonomy.deleteTheme(params),
    "taxonomy.undo": (params) => taxonomy.undo(params),
    "taxonomy.assign.run": (params) => taxonomy.run(params),
    "taxonomy.assign.confirm": (params) => taxonomy.confirm(params),
    "taxonomy.assign.add": (params) => taxonomy.add(params),
    "taxonomy.assign.override": (params) => taxonomy.override(params),
    "taxonomy.reference": (params) => taxonomy.reference(params),
    "taxonomy.theme.assignments": (params) => taxonomy.assignments(params),
    "settings.set": (params) => {
      const done = settings.set(params);
      if (params.key === "manuscript.language") grammar.configurationChanged();
      return done;
    },
    "settings.tools": () => ({
      status: "not_available",
      reason: "Tool inventory and disk use are not yet available; no toolchain inventory exists.",
    }),
    "settings.index": () => library.indexStatus(),
    "settings.index.rebuild": () => library.indexRebuild(),
    "settings.index.embed": (params) => embeddings.start(params),
    "app.info": (): AppInfo => ({
      protocol: PROTOCOL_VERSION,
      projectName: descriptorEditor.get().title || basename(options.projectDir),
      serverPid: process.pid,
      ...(options.trash === undefined ? {} : { trash: true as const }),
      ...(files.watch === "unavailable" ? { watch: "unavailable" as const } : {}),
      ...((main) => (main === undefined ? {} : { reviewCopy: main }))(reviewCopies.main()),
    }),
    "app.ping": () => {
      emit({ event: "app.pinged", data: { at: now().toISOString() } });
      return { pong: true };
    },
    "project.bibliometrics": (params) => library.projectBibliometrics(params),
    "project.bibliometrics.works": (params) => library.projectBibliometricWorks(params),
    "project.network": (params) => library.projectNetwork(params),
    "project.network.vosviewer": (params) => library.projectNetworkVOSviewer(params),
    "library.bibliometrics": (params) => library.bibliometrics(params),
    "library.bibliometrics.works": (params) => library.bibliometricWorks(params),
    "library.network": (params) => library.network(params),
    "library.libraries": () => library.libraries(),
    // Reading the ledgers costs a pass over them: only a request that says it wants the claims pays it.
    "library.sources": async (params) =>
      library.sources(
        params,
        params.includeClaims === true || params.usedInClaim === true || params.sort?.by === "claims"
          ? new Map(
              [...(await ledger.claimsByReference(library.ledgers()))].map(([ref, claims]) => [
                ref,
                claims.length,
              ]),
            )
          : undefined,
        params.reading === undefined
          ? undefined
          : new Set(
              reading
                .marks()
                .flatMap((mark) => (mark.state === params.reading ? [mark.qualifiedRef] : [])),
            ),
      ),
    "library.reference.find": (params) => library.referenceFind(params),
    "library.reference.add": (params) => library.referenceAdd(params),
    "library.source.citing": (params) => citing.stored(params),
    "library.source.citing.read": (params) => citing.read(params),
    "library.source.uses": async ({ qualifiedRef }) => {
      library.source({ qualifiedRef });
      const [claims, maps, passages] = await Promise.all([
        ledger.claimsOn(library.ledgers(), qualifiedRef),
        mapsNaming(options.projectDir, scanner, library.refsOf(qualifiedRef)),
        passagesCiting(
          options.projectDir,
          scanner,
          library.citable().keys,
          (ref) => ref === qualifiedRef,
        ),
      ]);
      return { claims, maps, manuscripts: passages.map(({ path }) => path), passages };
    },
    "library.people.list": () => people.list(),
    "library.people.decide": (params) => people.decide(params),
    "library.source.citation": ({ qualifiedRef }) => {
      const { metadata } = library.source({ qualifiedRef });
      const { keys, where } = library.citable();
      const place = where.get(qualifiedRef);
      const key = keys[qualifiedRef]?.key;
      if (place === undefined || key === undefined)
        throw refusal("not_found", "{ref} is not in a library of this project", {
          ref: qualifiedRef,
        });
      return {
        key,
        text: apaText(metadata),
        bibtex: bibtexOf(place.libraryRoot, place.sourceId, key),
      };
    },
    "library.export": ({ refs, format }) => {
      const { keys, where } = library.citable();
      const keywords = library.keywords();
      const named = refs.map((ref) => {
        const place = where.get(ref);
        const key = keys[ref]?.key;
        if (place === undefined || key === undefined)
          throw refusal("not_found", "{ref} is not in a library of this project", { ref });
        return { ...place, key, keywords: keywords.get(ref) ?? [] };
      });
      const { text, count } =
        format === "keys"
          ? { text: named.map(({ key }) => key).join(","), count: named.length }
          : format === "text"
            ? {
                text: refs
                  .map((ref) => apaText(library.source({ qualifiedRef: ref }).metadata))
                  .join("\n\n"),
                count: named.length,
              }
            : exportReferences(named, format);
      return { file: Buffer.from(text).toString("base64"), count };
    },
    "library.source": (params) => library.source(params),
    "library.source.edit": (params) => library.sourceEdit(params),
    "library.merge.preview": (params) => merges.preview(params),
    "library.merge.list": () => ({ joined: library.joined() }),
    "library.merge": (params) => merges.merge(params),
    "library.split.preview": (params) => merges.splitPreview(params),
    "library.split": (params) => merges.split(params),
    "library.source.history": (params) => library.sourceHistory(params),
    "library.source.exclude": (params) => library.sourceExclude(params),
    "library.source.delete": (params) => library.sourceDelete(params),
    "library.path.save": (params) => library.savePath(params),
    "library.create": (params) => library.create(params),
    "library.register": (params) => library.register(params),
    "library.inspect": (params) => library.inspect(params),
    "library.file.read": (params) => library.file.contents(params),
    "library.file.make": (params) => library.file.make(params),
    "library.file.look": (params) => library.file.look(params),
    "library.file.open": (params) => library.file.open(params),
    "library.file.stop": () => library.file.stop(),
    "library.uses": async ({ libraryId }) => {
      const claims = await ledger.claimsByReference(
        library.ledgers().filter(({ id }) => id === libraryId),
      );
      const citing = await passagesCiting(
        options.projectDir,
        scanner,
        library.citable().keys,
        (ref) => ref.startsWith(`${libraryId}:`),
      );
      return { claims: new Set([...claims.values()].flat()).size, manuscripts: citing.length };
    },
    "library.unregister": (params) => library.unregister(params),
    "library.rename": (params) => library.rename(params),
    "library.copy": (params) => library.copy(params),
    "import.folder.candidates": (params) => folderImport.candidates(params),
    "import.folder.pick": (params) => folderImport.pick(params),
    "import.folder.keepAsNew": (params) => folderImport.keepAsNew(params),
    "import.folder.identify": (params) => folderImport.identify(params),
    "library.retrieve": (params) => library.retrieve(params),
    "library.importFile": (params) => library.importFile(params),
    "library.zotero.places": () => zotero.places(),
    "library.zotero.read": (params) => zotero.read(params),
    "library.endnote.look": (params) => endnote.look(params),
    "library.endnote.read": (params) => endnote.read(params),
    "library.bringing.stop": () => {
      bringing.stop();
      return {};
    },
    "imports.list": () => library.importsList(),
    "imports.update": (params) => library.importsUpdate(params),
    "imports.findWorks": (params) => library.importsFindWorks(params),
    "imports.settle": (params) => library.importsSettle(params),
    "imports.keepApart": (params) => library.importsKeepApart(params),
    "imports.lookupDoi": (params) => library.importsLookupDoi(params),
    "imports.promote": (params) => library.importsPromote(params),
    "imports.discard": (params) => library.importsDiscard(params),
    "imports.joinMany": (params) => library.importsJoinMany(params),
    "imports.promoteMany": (params) => library.importsPromoteMany(params),
    "imports.discardMany": (params) => library.importsDiscardMany(params),
    "library.fullText": (params) => fullText.get(params),
    "discover.parse": (params) => discover.parse(params),
    "discover.providers": () => discover.providers(),
    "discover.search": (params) => discover.search(params),
    "discover.cancel": (params) => discover.cancel(params),
    "discover.runs": () => discover.runs(),
    "discover.run": (params) => discover.run(params),
    "discover.judge": (params) => discover.judge(params),
    "discover.import": (params) => discover.import(params),
    "discover.proposed": (params) => discover.proposed(params),
    "discover.proposed.decide": (params) => discover.decideProposed(params),
    "discover.expand": (params) => discover.expand(params),
    "discover.expansions": () => discover.expansions(),
    "discover.citedOutside": (params) => discover.citedOutside(params),
    "discover.expansion": (params) => discover.expansion(params),
    "discover.accept": (params) => discover.accept(params),
    "discover.citations": (params) => citations.read(params),
    "discover.citations.refresh": (params) => citations.refresh(params),
    "discover.saved.list": () => discover.savedList(),
    // A saved search is a place where the project uses its keywords: what it says of them changes with it.
    "discover.saved.save": async (params) => {
      const saved = await discover.savedSave(params);
      emit({ event: "keywords.changed", data: {} });
      return saved;
    },
    "discover.saved.remove": async (params) => {
      const removed = await discover.savedRemove(params);
      emit({ event: "keywords.changed", data: {} });
      return removed;
    },
    "discover.saved.run": (params) => discover.savedRun(params, discover.search),
    "discover.saved.seen": (params) => discover.savedSeen(params),
    "discover.session": (params) => discover.session(params),
    "discover.concepts": (params) => discover.concepts(params),
    "discover.ask": async (params) => {
      validateYears(params);
      if (params.screenLimit !== undefined && (params.screenLimit < 0 || params.screenLimit > 5000))
        throw new InvalidParams("screenLimit must be from 0 to 5000");
      if (params.limit !== undefined && (params.limit < 1 || params.limit > MAX_SEARCH_LIMIT))
        throw new InvalidParams(`limit must be 1 to ${MAX_SEARCH_LIMIT}`);
      const constraints = askConstraints(params);
      agentGate();
      const created = await agent.create({ kind: "literature" });
      // What the person asked, kept for the session so the tools enforce it. The id is a label, not authorization.
      if (constraints !== undefined)
        writeSessionConstraints(resolve(options.projectDir), created.sessionId, constraints);
      agent.prompt({
        sessionId: created.sessionId,
        text: buildAskPrompt(resolve(options.projectDir), params, created.sessionId),
        // The conversation shows the question, not our instructions to the agent.
        shown: params.question,
      });
      return created;
    },
    "discover.reassess": async (params) => {
      validateKeys([params.key]);
      agentGate();
      const created = await agent.create({ kind: "literature" });
      agent.prompt({
        sessionId: created.sessionId,
        text: buildReassessPrompt(resolve(options.projectDir), params),
        shown: `Assess again with its abstract: ${params.key}`,
      });
      return created;
    },
    "discover.screenExpansion": async (params) => {
      if (!/^E-\d{4,}$/.test(params.expansionId))
        throw refusal("invalid_params", "That is not an expansion id.");
      agentGate();
      const created = await agent.create({ kind: "literature" });
      agent.prompt({
        sessionId: created.sessionId,
        text: buildScreenExpansionPrompt(resolve(options.projectDir), params),
        shown: `Assess the works found for “${params.question}”`,
      });
      return created;
    },
    "import.folder.preview": (params) => imports.preview(params),
    "import.folder.start": (params) => imports.start(params),
    "import.folder.files": (params) => imports.files(params),
    "import.folder.cancel": (params) => imports.cancel(params),
    "files.tree": (params) => files.tree(params),
    "files.find": (params) => files.find(params),
    "files.exists": (params) => files.exists(params),
    "files.search": (params) => files.search(params),
    "files.snapshot": (params) => files.snapshot(params),
    "files.read": (params) => files.read(params),
    "files.read2": (params) => documents.read(params),
    "crate.check": ({ path }) => checkCrate(options.projectDir, path),
    "hdf5.tree": (params) => hdf5.tree(params),
    "hdf5.window": (params) => hdf5.window(params),
    "hdf5.attributes": (params) => hdf5.attributes(params),
    "mesh.open": (params) => mesh.open(params),
    "mesh.values": (params) => mesh.values(params),
    "mesh.cut": (params) => mesh.cut(params),
    "fits.open": (params) => fits.open(params),
    "fits.window": (params) => fits.window(params),
    "fits.picture": (params) => fits.picture(params),
    "files.picture": (params) => pictureBeside(options.projectDir, params),
    "files.rows": (params) => documents.rows(params),
    "files.copy": (params) => documents.copy(params),
    "files.write": (params) => documents.write(params),
    "pictures.looker": () => pictures.looker(),
    "charts.look": (params) => charts.look(params),
    "charts.create": (params) => charts.create(params),
    "charts.table": async (params) => {
      const table = await charts.table(params);
      emit({ event: "columns.changed", data: { path: table.path } });
      return table;
    },
    "charts.picture": (params) => charts.picture(params),
    "charts.parts": (params) => charts.parts(params),
    "charts.keep": (params) => charts.keep(params),
    "figures.create": (params) => figures.create(params),
    "figures.panel": (params) => figures.panel(params),
    "figures.make": (params) => figures.make(params),
    "figures.keep": (params) => figures.keep(params),
    "figures.words": (params) => figures.words(params),
    "files.create": (params) => documents.create(params),
    "files.mkdir": (params) => documents.mkdir(params),
    "files.rename": async (params) => {
      const renamed = await documents.rename(params);
      writeRename(options.projectDir, {
        at: (options.now?.() ?? new Date()).toISOString(),
        ...params,
      });
      for (const path of sessions.moved(pathAfter(params), params.to)) kernelChanged(path);
      scripts.moved(pathAfter(params));
      await manuscript.moved(params);
      await submission.moved(pathAfter(params));
      equationTies.moved(pathAfter(params));
      return renamed;
    },
    "files.delete": (params) => documents.delete(params),
    "files.original": (params) => domainAsync(() => originals.keep(params)),
    "project.descriptor.get": () => descriptorEditor.get(),
    "project.descriptor.set": async (params) => {
      const answer = await domainAsync(() => descriptorEditor.set(params));
      if (answer.saved && params.field === "title")
        emit({ event: "project.renamed", data: { name: answer.now.title } });
      return answer;
    },
    "project.viewers.set": (params) => domainAsync(() => viewerSettings.set(params)),
    "reader.open": (params) => reader.open(params),
    "reader.read": (params) => reader.read(params),
    "reader.objects": (params) => reader.objects(params),
    "reader.extract": (params) => reader.extract(params),
    "reader.scan": (params) => reader.scan(params),
    "reader.scan.read": (params) => reader.readScan(params),
    "reader.scan.stop": (params) => reader.stopScan(params),
    "reader.scan.page": (params) => reader.scanPage(params),
    "reader.transcribe": (params) => printed.transcribe(params),
    "tables.create": (params) => printed.create(params),
    "notes.list": () => domainAsync(() => notes.list()),
    "notes.read": (params) => domainAsync(() => notes.read(params.path)),
    "notes.write": (params) => domainAsync(() => notes.write(params)),
    "notes.create": (params) => domainAsync(() => notes.create(params)),
    "notes.rename": (params) => domainAsync(() => notes.rename(params)),
    "notes.tag": (params) => domainAsync(() => notes.tag(params)),
    "notes.delete": (params) => domainAsync(() => notes.delete(params)),
    "notes.share": (params) => domainAsync(() => notes.share(params)),
    "notes.shared": (params) => domainAsync(async () => notes.shared(params)),
    "notes.copy": (params) =>
      domainAsync(async () => {
        const made = await notes.copy(params);
        // It is a mark on the source too.
        emit({ event: "annotations.changed", data: {} });
        return made;
      }),
    "notes.suggestion.decide": (params) => domainAsync(() => notes.decideSuggestion(params)),
    "notes.tags.offer": (params) => noteTags.offer(params),
    "notes.tags.list": () => noteTags.offered(),
    "notes.tags.decide": (params) => noteTags.decide(params),
    "notes.tags.reopen": (params) => noteTags.reopen(params),
    "notes.tagSuggestions": () => noteTags.suggestions(),
    "ledger.claims": () => domainAsync(() => ledger.claims()),
    "ledger.waiting": () => domainAsync(() => ledger.waiting()),
    "ledger.claim": (params) => domainAsync(() => ledger.claim(params.id)),
    "ledger.claim.uses": (params) =>
      domainAsync(() => claimUses(options.projectDir, scanner, params.id)),
    "ledger.records": () => domainAsync(() => ledger.records()),
    "ledger.passages": () => domainAsync(() => ledger.passages()),
    "ledger.claim.evidence": (params) => domainAsync(() => ledger.evidence(params)),
    "ledger.claim.compare": (params) => domainAsync(() => ledger.compare(params)),
    "ledger.claim.comment": (params) => domainAsync(() => ledger.comment(params.id, params.text)),
    "ledger.claim.searched": (params) =>
      domainAsync(() => ledger.searched(params.id, params.where)),
    "ledger.claim.comment.mark": (params) => domainAsync(() => ledger.mark(params)),
    "ledger.claim.save": (params) => domainAsync(() => ledger.save(params)),
    "ledger.claim.accept": (params) => domainAsync(() => ledger.accept(params.id)),
    "ledger.claim.discard": (params) => domainAsync(() => ledger.discard(params.id)),
    "ledger.claim.check": (params) => domainAsync(() => ledger.check(params)),
    "ledger.claim.look": (params) => domainAsync(() => ledger.look(params.id)),
    "ledger.claim.settle": (params) => domainAsync(() => ledger.settle(params.id, params.keep)),
    "columns.read": (params) => domainAsync(async () => columns.read(params)),
    "columns.save": (params) =>
      domainAsync(async () => {
        columns.save(params);
        return {};
      }),
    "reading.list": () => domainAsync(async () => ({ marks: reading.marks() })),
    "reading.set": (params) =>
      domainAsync(async () => {
        reading.set(params);
        return {};
      }),
    "plan.read": () => domainAsync(readPlan),
    "plan.save": (params) => domainAsync(async () => studyPlan.save(params)),
    "plan.fix": (params) => domainAsync(async () => studyPlan.fix(params)),
    "deposit.read": () => deposit.read(),
    "deposit.save": (params) => deposit.save(params),
    "deposit.make": () => deposit.make(),
    "deposit.stop": () => deposit.stop(),
    "deposit.statement.put": (params) => deposit.putStatement(params),
    "problems.list": () =>
      domainAsync(async () => ({
        problems: await ledger.problems.list(),
        looking: problemTasks.size > 0,
      })),
    "problems.save": (params) => domainAsync(() => ledger.problems.save(params)),
    "problems.keep": (params) => domainAsync(() => ledger.problems.keep(params)),
    "problems.discard": (params) => domainAsync(() => ledger.problems.discard(params)),
    "problems.merge": (params) => domainAsync(() => ledger.problems.merge(params)),
    "problems.split": (params) => domainAsync(() => ledger.problems.split(params.id)),
    "problems.remove": (params) => domainAsync(() => ledger.problems.remove(params.id)),
    "problems.look": (params) => domainAsync(() => lookForProblems(params)),
    "ledger.source.retract": (params) =>
      domainAsync(async () => {
        await ledger.retract(params.ref, params.reason);
        await retractions.marked(params.ref, params.reason);
        return {};
      }),
    "systematic.list": () => systematic.list(),
    "systematic.get": (params) => systematic.get(params),
    "systematic.create": (params) => domainAsync(() => systematic.create(params)),
    "systematic.search": (params) => domainAsync(() => systematic.search(params)),
    "systematic.add": (params) => domainAsync(async () => systematic.add(params)),
    "systematic.protocol.save": (params) =>
      domainAsync(async () => systematic.saveProtocol(params)),
    "systematic.works": (params) => systematic.works(params),
    "systematic.decide": (params) => domainAsync(() => systematic.decide(params)),
    "systematic.accept": (params) => domainAsync(async () => systematic.accept(params)),
    "systematic.reject": (params) => domainAsync(async () => systematic.reject(params)),
    "systematic.settle": (params) => domainAsync(async () => systematic.settle(params)),
    "systematic.values": (params) => systematic.values(params),
    "systematic.value.set": (params) => domainAsync(() => systematic.setValue(params)),
    "systematic.flow": (params) => systematic.flow(params),
    "systematic.flow.works": (params) => systematic.flowWorks(params),
    "systematic.read": (params) => domainAsync(() => systematic.read(params)),
    "systematic.export": (params) => domainAsync(() => reviewWriter.csv(params)),
    "systematic.flow.picture": (params) => reviewWriter.picture(params),
    "systematic.report": (params) => domainAsync(() => reviewWriter.report(params)),
    "reviews.list": (params) => reviews.list(params),
    "reviews.get": (params) => domainAsync(() => reviews.get(params)),
    "reviews.text": (params) => reviews.text(params),
    "reviews.create": (params) => reviews.create(params),
    "reviews.propose": (params) => reviews.propose(params),
    "reviews.edit": (params) => reviews.edit(params),
    "reviews.discard": (params) => reviews.discard(params),
    "reviews.start": (params) => reviews.start(params),
    "reviews.cancel": (params) => reviews.cancel(params),
    "reviews.resume": (params) => reviews.resume(params),
    "reviews.report": (params) => reviews.report(params),
    "reviews.secondReport": (params) => reviews.secondReport(params),
    "reviews.skip": (params) => reviews.skip(params),
    "reviews.answers.save": (params) => reviews.saveAnswers(params),
    "reviews.answers.draft": (params) => reviews.draftAnswer(params),
    "reviews.answers.send": (params) => reviews.sendAnswers(params),
    "reviews.revise": (params) => reviews.revise(params),
    "reviews.record": (params) => reviews.record(params),
    "annotations.list": (params) => annotations.list(params),
    "annotations.update": (params) => annotations.update(params),
    "annotations.delete": (params) => annotations.delete(params),
    "manuscript.list": () => manuscript.list(),
    "manuscript.read": (params) => manuscript.read(params),
    "manuscript.save": (params) => manuscript.save(params),
    "manuscript.proposals": (params) => manuscript.proposals(params),
    "manuscript.decide": (params) => manuscript.decide(params),
    "manuscript.undoDecision": (params) => manuscript.undoDecision(params),
    "manuscript.suggest": (params) => manuscript.suggest(params),
    "history.list": (params) => historyService.list(params),
    "history.read": (params) => historyService.read(params),
    "history.covers": (params) => historyService.covers(params),
    "history.name": (params) => historyService.name(params),
    "history.unname": (params) => historyService.unname(params),
    "history.restore": (params) => historyService.restore(params),
    "history.space": () => historyService.space(),
    "history.clear": () => historyService.clear(),
    "review.prepare": (params) => reviewCopies.prepare(params),
    "review.make": (params) => reviewCopies.make(params),
    "review.sent": (params) => reviewCopies.sent(params),
    "review.received": () => reviewCopies.received(),
    "review.give": () => reviewCopies.give(),
    "review.take": (params) => reviewCopies.take(params),
    "manuscript.comments": (params) => manuscript.comments(params),
    "manuscript.comment": (params) => manuscript.comment(params),
    "manuscript.comment.reply": (params) => manuscript.reply(params),
    "manuscript.comment.resolve": (params) => manuscript.resolve(params),
    "manuscript.comment.place": (params) => manuscript.place(params),
    "manuscript.comment.delete": (params) => manuscript.deleteComment(params),
    "manuscript.build": (params) => manuscript.build(params),
    "manuscript.flatten": (params) => manuscript.flatten(params),
    "manuscript.talk": (params) => fromRecords.talk(params),
    "manuscript.word": (params) => manuscript.word(params),
    "manuscript.references": (params) => manuscript.references(params),
    "manuscript.value.look": (params) =>
      domainAsync(async () => {
        const { value } = await ownValue(options.projectDir, params, columns.of);
        return saidOf(options.projectDir, value, library.citable());
      }),
    "manuscript.records": (params) => fromRecords.read(params),
    "manuscript.records.put": (params) => fromRecords.put(params),
    "manuscript.file.keep": (params) => manuscript.keepFile(params),
    "manuscript.value.keep": (params) =>
      domainAsync(async () => {
        const { result, value } = await ownValue(options.projectDir, params, columns.of);
        await ledger.keepValue(result, value);
        return saidOf(options.projectDir, value, library.citable());
      }),
    "manuscript.lacks": (params) => manuscript.lacks(params),
    "manuscript.outdated": (params) => manuscript.outdated(params),
    "manuscript.definitions": (params) => manuscript.definitions(params),
    "manuscript.label.rename": async (params) => {
      const renamed = await manuscript.renameLabel(params);
      await equationTies.renamed(params.path, params.from, params.to);
      return renamed;
    },
    "manuscript.sync.forward": (params) => manuscript.syncForward(params),
    "manuscript.sync.inverse": (params) => manuscript.syncInverse(params),
    "manuscript.structure": (params) => manuscript.structure(params),
    "voice.get": (params) => voice.get(params),
    "voice.learn": (params) => voice.learn(params),
    "voice.draft": () => voice.draft(),
    "voice.words": (params) => voice.words(params),
    "voice.save": (params) => voice.save(params),
    "voice.restore": (params) => voice.restore(params),
    "voice.copied": (params) => voice.copied(params),
    "submission.get": (params) => submission.get(params),
    "submission.check": (params) => submission.check(params),
    "submission.rules.save": (params) => submission.saveRules(params),
    "submission.list.save": (params) => submission.saveList(params),
    "submission.aside": (params) => submission.aside(params),
    "submission.item": (params) => submission.item(params),
    "submission.look": (params) => submission.look(params),
    "submission.statement": (params) => submission.statement(params),
    "submission.statement.put": (params) => submission.putStatement(params),
    "submission.letter": (params) => letters.letter(params),
    "submission.answer": (params) => letters.answer(params),
    "manuscript.ltex.remove": async () => {
      await grammar.stop();
      return application.table["manuscript.ltex.remove"]();
    },
    "map.suggestions": (params) => mapSuggestions.list(params),
    "agent.memory.list": () => memory.list(),
    "agent.memory.add": (params) => memory.add(params),
    "agent.memory.versions": (params) => memory.versions(params),
    "agent.memory.edit": (params) => memory.edit(params),
    "agent.memory.delete": (params) => memory.delete(params),
    "agent.memory.note": (params) => memory.note(params),
    "proofs.lean.remove": async () => {
      await proofs.release();
      return application.table["proofs.lean.remove"]();
    },
    "proofs.read": (params) => proofs.read(params),
    "proofs.goals": (params) => proofs.goals(params),
    "proofs.complete": (params) => proofs.complete(params),
    "proofs.hover": (params) => proofs.hover(params),
    "proofs.definition": (params) => proofs.definition(params),
    "proofs.allow": () => proofs.allow(),
    "proofs.list": async () => ({
      theorems: (await proofs.accepted())
        .filter(({ axioms }) => axioms.length === 0)
        .map(({ path, name, states, terms }) => ({ path, name, states, terms: [...terms] })),
    }),
    "proofs.ties": (params) => equationTies.list(params),
    "proofs.tie": (params) => equationTies.tie(params),
    "proofs.untie": (params) => equationTies.untie(params),
    "proofs.check": ({ path }) => proofs.start(path),
    "proofs.check.stop": ({ path }) => proofs.stop(path),
    "manuscript.grammar.check": (params) => grammar.check(params),
    "manuscript.grammar.addWord": (params) => grammar.addWord(params.word),
    "manuscript.grammar.words": () => grammar.words(),
    "manuscript.grammar.removeWord": (params) => grammar.removeWord(params.word),
    "manuscript.grammar.ignoreRule": (params) => grammar.ignoreRule(params.rule),
    "manuscript.grammar.ignoreHere": (params) => grammar.ignoreHere(params.here),
    "manuscript.grammar.ignored": () => grammar.ignored(),
    "manuscript.grammar.markAgain": (params) => grammar.markAgain(params.ignored),
    "map.list": () => map.list(),
    "map.read": (params) => map.read(params),
    "map.save": (params) => map.save(params),
    "map.create": (params) => map.create(params),
    "map.rename": (params) => map.rename(params),
    "map.delete": (params) => map.delete(params),
    "notebook.list": () => notebook.list(),
    "notebook.read": (params) => notebook.read(params),
    "notebook.save": (params) => notebook.save(params),
    "notebook.create": (params) => notebook.create(params),
    "notebook.run": (params) => notebook.run(params),
    "notebook.cancel": (params) => notebook.cancel(params),
    "notebook.input": (params) => notebook.input(params),
    "notebook.restart": (params) => notebook.restart(params),
    "notebook.shutdown": (params) => notebook.shutdown(params),
    "notebook.openLab": (params) => notebook.openLab(params),
    "notebook.help": (params) => notebook.help(params),
    "notebook.complete": (params) => notebook.complete(params),
    "notebook.variables": (params) => notebook.variables(params),
    "notebook.variable": (params) => notebook.variable(params),
    "notebook.keepOutput": (params) => keptOne(notebook.keepOutput(params)),
    "notebook.artifacts": (params) => notebook.artifacts(params),
    "results.uses": (params) => domainAsync(() => keptUses.uses(params)),
    "files.uses": (params) => domainAsync(() => keptUses.usesOfFile(params)),
    "results.delete": (params) => domainAsync(() => keptUses.delete(params)),
    "results.card": (params) => domainAsync(() => resultCard(options.projectDir, params)),
    "references.create": (params) =>
      references.create(
        "tags" in params && params.tags !== undefined
          ? { ...params, tags: noteTags.bind(params.tags) }
          : params,
      ),
    "scripts.list": () => scripts.list(),
    "scripts.create": (params) => scripts.create(params),
    "scripts.asNotebook": ({ path }) => scripts.asNotebook(path),
    "scripts.read": ({ path }) => scripts.read(path),
    "scripts.configure": (params) => scripts.configure(params),
    "scripts.run": (params) => scripts.run(params),
    "scripts.runs": ({ path }) => scripts.runs(path),
    ...remote.handlers,
    "jobs.start": (params) => jobs.start(params),
    "jobs.list": ({ path }) => jobs.list(path),
    "jobs.read": ({ id }) => jobs.read(id),
    "jobs.stop": ({ id }) => jobs.stop(id),
    "jobs.forget": ({ id }) => jobs.forget(id),
    "results.check.read": () => resultsCheck.read(),
    "results.check.start": () => resultsCheck.start(),
    "results.check.stop": () => resultsCheck.stop(),
    "results.check.other": ({ path }) => resultsCheck.other(path),
    "console.create": () => scripts.console.create(),
    "console.read": (params) => scripts.console.read(params.console),
    "console.run": (params) => scripts.console.run(params.console, params.source),
    "console.clear": (params) => scripts.console.clear(params.console),
    "console.cancel": (params) => notebook.cancel(params),
    "console.input": (params) => notebook.input(params),
    "console.restart": (params) => scripts.console.restart(params.console),
    "console.shutdown": (params) => scripts.console.shutdown(params.console),
    "console.complete": (params) =>
      scripts.console.complete(params.console, params.source, params.cursor),
    "console.help": (params) => scripts.console.help(params.console, params.source, params.cursor),
    "console.variables": (params) => scripts.console.variables(params.console),
    "console.variable": (params) => scripts.console.variable(params.console, params.name),
    "console.keepOutput": (params) => keptOne(scripts.console.keepOutput(params)),
    "notebook.permissions.list": () => ({ permissions: notebookPermissions.list() }),
    "notebook.permissions.forget": (params) => notebookPermissions.forget(params),
    "notebook.permissions.grant": () => ({
      granted: notebookPermissions.grant("restart", "everywhere", ""),
    }),
    "work.ended": () => endedWork.list(),
    "tasks.list": () => ({
      tasks: [
        ...imports.list().tasks,
        ...fullText.list(),
        ...enrichment.tasks(),
        ...retractions.tasks(),
        ...dois.tasks(),
        ...citationCounts.tasks(),
        ...application.tasks(),
        ...jobs.running().map(jobTask),
        ...remote.tasks(),
        ...[resultsCheck.running() ?? []].flat().map(checkTask),
      ],
    }),
    "library.attachFile": (params) => fullText.attachFile(params),
    "library.fullTexts.rules": () => fullText.rules(),
    "library.fullTexts.preview": (params) => fullText.preview(params),
    "library.fullTexts.start": (params) => fullText.start(params),
    "library.fullTexts.cancel": (params) => fullText.cancel(params),
    "library.fullTexts.skipSite": (params) => fullText.skipSite(params),
    "library.enrich": (params) => enrichment.get(params),
    "library.enrichments.preview": (params) => enrichment.preview(params),
    "library.enrichments.start": (params) => enrichment.start(params),
    "library.enrichments.cancel": (params) => enrichment.cancel(params),
    "library.retractions.preview": (params) => retractions.preview(params),
    "library.retractions.start": (params) => retractions.start(params),
    "library.retractions.cancel": (params) => retractions.cancel(params),
    "library.retractions.list": () => retractions.list(),
    "library.retractions.decide": (params) => retractions.decide(params),
    "library.dois.preview": (params) => dois.preview(params),
    "library.dois.start": (params) => dois.start(params),
    "library.dois.cancel": (params) => dois.cancel(params),
    "library.dois.list": () => dois.list(),
    "library.dois.decide": (params) => dois.decide(params),
    "library.citationCounts.preview": (params) => citationCounts.preview(params),
    "library.citationCounts.start": (params) => citationCounts.start(params),
    "library.citationCounts.cancel": (params) => citationCounts.cancel(params),
    "agent.status": async () => {
      // A plugin's provider exists once the plugin is loaded, seconds after the project opens: not yet is not "none".
      if (!agent.status().setUp) await application.connected;
      return agent.status();
    },
    "agent.looking": (params) => looking.set(params),
    "agent.sessions": () => agent.sessions(),
    "agent.session.create": (params) => agent.create(params),
    "agent.session.setScope": (params) => agent.setScope(params),
    "agent.session.rename": (params) => agent.rename(params),
    "agent.session.delete": (params) => agent.remove(params),
    "agent.session.setModel": (params) => agent.setModel(params),
    "agent.session.about": (params) => agent.about(params),
    "agent.prompt": (params) => tellAgent(params),
    "agent.session.branch": async ({ sessionId: from, itemId, ...params }) => {
      const { sessionId, about, mentions = [] } = agent.branch({ sessionId: from, itemId });
      const named = [
        ...(params.mentions ?? []),
        ...mentions.filter(
          ({ name, ref }) =>
            params.text.includes(`@${name}`) && !params.mentions?.some((one) => one.ref === ref),
        ),
      ];
      try {
        await tellAgent({
          ...(about === undefined ? {} : { about }),
          ...params,
          ...(named.length === 0 ? {} : { mentions: named }),
          sessionId,
          from,
        });
      } catch (error) {
        await agent.remove({ sessionId });
        throw error;
      }
      return { sessionId };
    },
    "agent.outside.get": () => outside.get(),
    "agent.outside.set": async (params) => {
      const answer = outside.set(params);
      attendDoor();
      await door;
      return answer;
    },
    "agent.abort": (params) => agent.abort(params),
    "agent.dialog.answer": (params) => agent.answer(params),
    "environments.suggestions": packageSuggestions.list,
    "environments.suggestion.preview": packageSuggestions.preview,
    "environments.suggestion.accept": packageSuggestions.accept,
    "environments.suggestion.reject": packageSuggestions.reject,
    "agent.suggestions": (params) => suggestions.list(params),
    "agent.suggestion.decide": (params) => suggestions.decide(params),
    "agent.transcript": (params) => agent.transcript(params),
  };
  /** A request about a reference that was joined with another one is about that one: old links keep working. */
  const named = (params: Record<string, unknown>): Record<string, unknown> => {
    const { qualifiedRef, libraryId, sourceId } = params;
    if (typeof qualifiedRef === "string")
      return { ...params, qualifiedRef: library.currentRef(qualifiedRef) };
    if (typeof libraryId !== "string" || typeof sourceId !== "string") return params;
    const ref = library.currentRef(`${libraryId}:${sourceId}`);
    return { ...params, sourceId: ref.slice(libraryId.length + 1) };
  };
  // At start, catch up on libraries whose vectors are behind (nothing happens without the model).
  if (options.unattended !== true) embeddings.scheduleAll();

  // Jobs that were sent another day are followed again.
  if (options.unattended !== true) remote.resume();

  return {
    handle: createDispatcher({ table, closed: () => closed, read: named }),
    subscribe: listeners.subscribe,
    outside: outside.serve,
    outsideBusy: async () => (await door)?.busy() ?? false,
    async close() {
      closed = true;
      (await door)?.close();
      await Promise.all([remote.close(), jobs.close(), resultsCheck.close(), deposit.close()]);
      // Runs are aborted first, then the kernels they ran on are stopped.
      notebook.close();
      await lab.close();
      ledger.close();
      mesh.close();
      await files.close();
      await reader.close();
      await imports.close();
      await fullText.close();
      await enrichment.close();
      await retractions.close();
      await dois.close();
      await citationCounts.close();
      await savedWatch?.close();
      await grammar.close();
      await proofs.close();
      await application.close();
      await reviews.close();
      await agent.close();
      await history.settled();
      listeners.clear();
    },
  };
}
