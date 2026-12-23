/**
 * Asking the databases for what a reference lacks (ADR-0010 decision 2). One reference, or every
 * reference of a library that no enrichment has filled yet, as a background task like the full texts.
 * The lookup is `lookupDoiFields` (Crossref, then OpenAlex) over the client Discover uses, so an offline
 * build says so and sends nothing. What was asked, answered and filled is recorded by the library
 * (`applyEnrichment`): a field a person edited is never overwritten, and a repeat changes nothing.
 */
import type { HttpClient } from "@kinquiria/discovery";
import {
  applyEnrichment,
  type EnrichmentAnswer,
  enrichmentOf,
  LibraryCatalog,
  qualifyRef,
  type SourceEditField,
  type SourceEditValue,
} from "@kinquiria/library";
import { doiOf, lookupDoiFields, NO_GRANT_MESSAGE, providerName } from "./doi-lookup.js";
import { domain, domainAsync, MethodError, safeMessage } from "./errors.js";
import type { EnrichmentTask, Methods } from "./methods.js";

type Result = Methods["library.enrich"]["result"];
const ACTOR = { id: "app:enrichment" };
type Counts = { -readonly [K in keyof NonNullable<EnrichmentTask["progress"]>["counts"]]: number };

export function createEnrichmentService(options: {
  http: HttpClient;
  now: () => Date;
  target(libraryId: string): { root: string; readOnly: boolean };
  /** Every library on the project's path that can be written to, in path order. */
  writable(): { id: string; root: string }[];
  changed(libraryId: string): void;
  emit(task: EnrichmentTask): void;
}) {
  type Library = { id: string; root: string };
  const librariesOf = (libraryId: string | undefined): Library[] => {
    if (libraryId === undefined) return options.writable();
    const target = options.target(libraryId);
    if (target.readOnly)
      throw new MethodError("read_only_library", `library ${libraryId} is read-only`);
    return [{ id: libraryId, root: target.root }];
  };

  /** The references no enrichment has filled, and which of them can be looked up by their DOI. */
  const pendingOf = (library: Library) => {
    const catalog = LibraryCatalog.open(library.root);
    const notEnriched = catalog.state.sources.filter(
      (source) => enrichmentOf(catalog.state.enrichments, source.id).status === "not_enriched",
    );
    return {
      notEnriched,
      lookable: notEnriched.filter((source) => doiOf(source) !== undefined),
    };
  };

  /** Look one reference up, record the attempt, and say what came of it. */
  async function enrichOne(library: Library, sourceId: string, http: HttpClient): Promise<Result> {
    const source = LibraryCatalog.open(library.root).source(sourceId);
    if (source === undefined)
      throw new MethodError("not_found", `unknown source: ${library.id}:${sourceId}`);
    const doi = doiOf(source);
    const lookup = doi === undefined ? undefined : await lookupDoiFields(doi, http);
    if (lookup?.status === "no_grant")
      throw new MethodError("network_not_granted", NO_GRANT_MESSAGE);

    const asked = lookup !== undefined && "coverage" in lookup ? lookup.coverage : [];
    const answer: EnrichmentAnswer =
      lookup?.status === "found"
        ? {
            provider: providerName(lookup.provider),
            fields: lookup.fields as Partial<Record<SourceEditField, SourceEditValue>>,
            coverage: asked,
          }
        : {
            fields: {},
            coverage: asked,
            reason:
              doi === undefined
                ? "this reference has no DOI, and references are not looked up by title"
                : lookup?.status === "unreachable"
                  ? `a database could not be reached (${lookup.reason})`
                  : lookup?.status === "nothing_found"
                    ? "no database knows this DOI"
                    : "the DOI is not valid",
          };
    const done = await applyEnrichment(library.root, {
      sourceId,
      actor: ACTOR,
      ts: options.now().toISOString(),
      answer,
    });
    // Nothing was written when the library refused the attempt: that is a failure of this run, not an answer.
    const written = done.recordId !== undefined || done.status === "unchanged";
    if (done.recordId !== undefined) options.changed(library.id);
    const status: Result["status"] = !written
      ? "failed"
      : lookup?.status === "found"
        ? done.filled.length === 0
          ? "nothing_to_add"
          : "enriched"
        : lookup?.status === "nothing_found"
          ? "not_found"
          : "failed";
    return {
      status,
      filled: [...done.filled],
      coverage: asked.map((item) => ({ ...item })),
      problems: [...done.problems, ...(lookup && "problems" in lookup ? lookup.problems : [])],
      ...(answer.provider === undefined ? {} : { provider: answer.provider }),
      ...(answer.reason === undefined ? {} : { reason: answer.reason }),
    };
  }

  const tasks = new Map<
    string,
    { task: EnrichmentTask; controller: AbortController; done: Promise<void> }
  >();
  let counter = 0;
  const publish = (id: string, change: Partial<EnrichmentTask>) => {
    const entry = tasks.get(id);
    if (entry === undefined) return;
    entry.task = { ...entry.task, ...change } as EnrichmentTask;
    options.emit(entry.task);
  };

  async function runTask(id: string, libraries: Library[]) {
    const entry = tasks.get(id);
    if (entry === undefined) return;
    publish(id, { state: "running" });
    const counts: Counts = { enriched: 0, nothing_to_add: 0, not_found: 0, failed: 0 };
    const work = libraries.map((library) => ({ library, sources: pendingOf(library).lookable }));
    const total = work.reduce((sum, item) => sum + item.sources.length, 0);
    let done = 0;
    publish(id, { progress: { done, total, counts: { ...counts }, current: [] } });
    try {
      for (const { library, sources } of work) {
        for (const source of sources) {
          if (entry.controller.signal.aborted) break;
          publish(id, {
            progress: {
              done,
              total,
              counts: { ...counts },
              current: [qualifyRef(library.id, source.id)],
            },
          });
          const result = await enrichOne(library, source.id, options.http);
          counts[result.status]++;
          done++;
          publish(id, { progress: { done, total, counts: { ...counts }, current: [] } });
        }
      }
      publish(id, { state: entry.controller.signal.aborted ? "cancelled" : "done" });
    } catch (error) {
      const offline = error instanceof MethodError && error.code === "network_not_granted";
      publish(id, {
        state: "failed",
        error: offline
          ? "This build cannot reach the network, so nothing was looked up."
          : safeMessage(error, "enriching the references failed"),
        ...(offline ? { offline } : {}),
      });
    }
  }

  return {
    preview(params: Methods["library.enrichments.preview"]["params"]) {
      return domain(() => {
        let notEnriched = 0;
        let lookable = 0;
        for (const library of librariesOf(params.libraryId)) {
          const found = pendingOf(library);
          notEnriched += found.notEnriched.length;
          lookable += found.lookable.length;
        }
        return { notEnriched, lookable, skipped: notEnriched - lookable };
      });
    },

    start(params: Methods["library.enrichments.start"]["params"]): { taskId: string } {
      const libraries = librariesOf(params.libraryId);
      const id = `N-${String(++counter).padStart(4, "0")}`;
      const task: EnrichmentTask = {
        id,
        kind: "enrichment",
        owner: "app",
        state: "queued",
        libraryId: params.libraryId ?? "",
      };
      tasks.set(id, { task, controller: new AbortController(), done: Promise.resolve() });
      options.emit(task);
      // Answer first, work after: the window waits for this answer to show the dialog.
      const entry = tasks.get(id);
      if (entry !== undefined)
        entry.done = new Promise<void>((resolve) => setImmediate(resolve)).then(() =>
          runTask(id, libraries),
        );
      return { taskId: id };
    },

    cancel(params: { taskId: string }): { taskId: string; state: EnrichmentTask["state"] } {
      const entry = tasks.get(params.taskId);
      if (entry === undefined) throw new MethodError("not_found", `unknown task: ${params.taskId}`);
      if (entry.task.state === "queued" || entry.task.state === "running") entry.controller.abort();
      return { taskId: params.taskId, state: entry.task.state };
    },

    list: (): EnrichmentTask[] => [...tasks.values()].map((entry) => entry.task),

    async close(): Promise<void> {
      for (const entry of tasks.values()) entry.controller.abort();
      await Promise.all([...tasks.values()].map((entry) => entry.done));
    },

    /** One reference, by the person's request. Offline is refused, not recorded: nothing was asked. */
    async get(params: Methods["library.enrich"]["params"]): Promise<Result> {
      const target = options.target(params.libraryId);
      if (target.readOnly)
        throw new MethodError("read_only_library", `library ${params.libraryId} is read-only`);
      return domainAsync(() =>
        enrichOne({ id: params.libraryId, root: target.root }, params.sourceId, options.http),
      );
    },
  };
}
