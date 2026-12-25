/**
 * Getting the open full text of one library source (ADR-0013 decision 9, ADR-0010). It runs the
 * harness's `acquireForSource`, which tries lawful open locations only and records every attempt.
 * The HTTP client is the one Discover uses, so an offline build says so and sends nothing.
 */
import { dirname } from "node:path";
import { BudgetExceededError, type HttpClient, type LoadedProfile } from "@kinquiria/discovery";
import {
  acquireForSource,
  attachLocalFile,
  type BrowserSession,
  loadPublisherProfiles,
  type ProfileProblem,
  profileFolders,
  runAcquisition,
  SiteGate,
} from "@kinquiria/harness";
import { LibraryCatalog, qualifyRef, sourceViews } from "@kinquiria/library";
import { domain, domainAsync, refusal, safeMessage } from "./errors.js";
import type { FullTextsTask, Methods } from "./methods.js";

type Result = Methods["library.fullText"]["result"];
/** Most requests one acquisition may make (the harness allows 30). */
const REQUEST_BUDGET = 20;
/** Only a build without a network grant refuses on purpose; one failed request is not "offline". */
const NO_GRANT_MARKER = "no network grant";

/**
 * The client a lookup uses. A request refused for want of a network grant is noted, so the dialog
 * can say the build cannot reach the network. Any other failure (a timeout, a name that does not
 * resolve) is one location failing: it becomes a plain error, so the lookup goes on to the next
 * location instead of stopping the work as if its budget were spent.
 */
function lookupClient(base: HttpClient, onRefused: () => void): HttpClient {
  const note = (error: unknown): never => {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes(NO_GRANT_MARKER)) {
      onRefused();
      throw error;
    }
    if (error instanceof BudgetExceededError) throw new Error(message);
    throw error;
  };
  return {
    get: (url, init) => base.get(url, init).catch(note),
    ...(base.getBytes === undefined
      ? {}
      : {
          getBytes: (url, init) =>
            (base.getBytes as NonNullable<HttpClient["getBytes"]>)(url, init).catch(note),
        }),
  };
}

/**
 * The publisher profiles one pass uses (ADR-0070): the shipped ones, the person's in the app data folder (beside
 * the credentials, as the server's other per-person files are), and the project's. Read again for each pass, so an
 * edited file counts at once. A file that does not validate is reported and ignored.
 */
export function profilesFor(options: {
  projectDir: string;
  credentialsPath: string;
  report?: (problem: ProfileProblem) => void;
}): { profiles: readonly LoadedProfile[] } {
  const loaded = loadPublisherProfiles(
    profileFolders({
      appData: dirname(options.credentialsPath),
      projectDir: options.projectDir,
    }),
  );
  const report =
    options.report ??
    ((problem: ProfileProblem) =>
      console.warn(`publisher profile ignored: ${problem.path}: ${problem.reason}`));
  for (const problem of loaded.problems) report(problem);
  return { profiles: loaded.profiles };
}

/** The rules as Settings lists them: how many are included, and the person's own files, good or not. */
export function rulesFor(options: { projectDir: string; credentialsPath: string }) {
  const folders = profileFolders({
    appData: dirname(options.credentialsPath),
    projectDir: options.projectDir,
  });
  const { profiles, problems } = loadPublisherProfiles(folders);
  const scopeOf = (path: string) =>
    folders.project !== undefined && path.startsWith(folders.project)
      ? ("project" as const)
      : ("everywhere" as const);
  const own = [
    ...profiles.flatMap(({ origin, path, name }) =>
      origin === "shipped" || path === undefined ? [] : [{ path, name }],
    ),
    ...problems.map(({ path, reason }) => ({ path, problem: reason })),
  ];
  return {
    included: profiles.filter(({ origin }) => origin === "shipped").length,
    folder: folders.user as string,
    own: own.map((file) => ({ ...file, scope: scopeOf(file.path) })),
  };
}

export function createFullTextService(options: {
  projectDir: string;
  env: Readonly<Record<string, string | undefined>>;
  credentialsPath: string;
  http: HttpClient;
  /** The client for full-text lookups, when the app gives one apart from Discover's. */
  lookupHttp?: HttpClient;
  now: () => Date;
  target(libraryId: string): { root: string; readOnly: boolean };
  /** Every library on the project's path that can be written to, in path order. */
  writable(): { id: string; root: string }[];
  changed(libraryId: string): void;
  emit(task: FullTextsTask): void;
  /** The workbench's browser; absent outside Electron, where a robot check stays blocked. */
  browser?: BrowserSession;
}) {
  /** The libraries one request means: the named one, or every writable one on the path. */
  const librariesOf = (libraryId: string | undefined) => {
    if (libraryId === undefined) return options.writable();
    const target = options.target(libraryId);
    if (target.readOnly)
      throw refusal("read_only_library", "library {id} is read-only", { id: libraryId });
    return [{ id: libraryId, root: target.root }];
  };
  /** References with no full text, and which of them can be looked up by an identifier. */
  const missingOf = (library: { id: string; root: string }) => {
    const catalog = LibraryCatalog.open(library.root);
    const missing = sourceViews(catalog, library.id).filter(
      (view) => !view.hasPdf && view.searchable !== "full_text",
    );
    const lookable = missing.filter((view) =>
      catalog
        .source(view.sourceId)
        ?.externalIds.some((id) => id.scheme === "doi" || id.scheme === "arxiv"),
    );
    return { missing, lookable };
  };
  const tasks = new Map<
    string,
    { task: FullTextsTask; controller: AbortController; done: Promise<void>; gate?: SiteGate }
  >();
  let counter = 0;
  const publish = (id: string, change: Partial<FullTextsTask>) => {
    const entry = tasks.get(id);
    if (entry === undefined) return;
    entry.task = { ...entry.task, ...change } as FullTextsTask;
    options.emit(entry.task);
  };

  async function runTask(id: string, libraries: { id: string; root: string }[]) {
    const entry = tasks.get(id);
    if (entry === undefined) return;
    publish(id, { state: "running" });
    const { profiles } = profilesFor(options);
    // A robot check is the person's to pass, one site's window at a time (ADR-0028 decision 4).
    const gate =
      options.browser === undefined
        ? undefined
        : new SiteGate(
            options.browser,
            (state) => {
              const current = tasks.get(id)?.task;
              if (current === undefined) return;
              const { waiting: _gone, ...rest } = current;
              entry.task = (
                state.showing === undefined
                  ? rest
                  : {
                      ...rest,
                      waiting: {
                        host: state.showing.host,
                        url: state.showing.url,
                        references: state.showing.waiting,
                        queued: state.queued,
                      },
                    }
              ) as FullTextsTask;
              options.emit(entry.task);
            },
            profiles,
          );
    if (gate !== undefined) entry.gate = gate;
    entry.controller.signal.addEventListener("abort", () => gate?.close(), { once: true });
    const counts = { stored: 0, no_open_copy: 0, open_it_yourself: 0, failed: 0 };
    const yours: NonNullable<FullTextsTask["yours"]>[number][] = [];
    let done = 0;
    // A build without a network grant refuses every request: say so instead of "no open copy".
    let refused = false;
    const http = lookupClient(options.lookupHttp ?? options.http, () => {
      refused = true;
    });
    const total = libraries.reduce((sum, library) => sum + missingOf(library).lookable.length, 0);
    try {
      for (const library of libraries) {
        if (entry.controller.signal.aborted) break;
        const { lookable } = missingOf(library);
        if (lookable.length === 0) continue;
        const titles = new Map(lookable.map((view) => [view.sourceId, view.title]));
        const before = { ...counts };
        const doneBefore = done;
        await runAcquisition(
          {
            workspace: options.projectDir,
            libraryRoot: library.root,
            sourceIds: lookable.map((view) => view.sourceId),
            includeUnknown: true,
            retryAfterDays: 0,
            limit: 1000,
            maxSources: 1000,
          },
          {
            env: options.env,
            credentialsPath: options.credentialsPath,
            http,
            now: options.now,
            signal: entry.controller.signal,
            ...(gate ? { gate } : {}),
            profiles,
            onProgress: (progress) => {
              done = doneBefore + progress.done;
              publish(id, {
                progress: {
                  done,
                  total,
                  counts: {
                    stored: before.stored + progress.counts.stored,
                    no_open_copy: before.no_open_copy + progress.counts.no_open_copy,
                    open_it_yourself: before.open_it_yourself + progress.counts.open_it_yourself,
                    failed: before.failed + progress.counts.failed,
                  },
                  current: progress.current.map((sourceId) => qualifyRef(library.id, sourceId)),
                },
              });
            },
            onWork: (row) => {
              counts[row.outcome]++;
              if (row.outcome === "stored") options.changed(library.id);
              if (row.blocked !== undefined) {
                yours.push({
                  qualifiedRef: qualifyRef(library.id, row.sourceId),
                  title: titles.get(row.sourceId) ?? "",
                  url: row.blocked.url,
                  reason: row.blocked.reason,
                });
                publish(id, { yours: [...yours] });
              }
            },
          },
        );
      }
      if (refused && counts.stored === 0)
        publish(id, {
          state: "failed",
          error: "This build cannot reach the network, so nothing was looked up.",
          offline: true,
        });
      else publish(id, { state: entry.controller.signal.aborted ? "cancelled" : "done" });
    } catch (error) {
      publish(id, { state: "failed", error: safeMessage(error, "getting full texts failed") });
    }
  }

  return {
    rules: () => rulesFor(options),
    preview(params: Methods["library.fullTexts.preview"]["params"]) {
      return domain(() => {
        let missing = 0;
        let lookable = 0;
        for (const library of librariesOf(params.libraryId)) {
          const found = missingOf(library);
          missing += found.missing.length;
          lookable += found.lookable.length;
        }
        return { missing, lookable, skipped: missing - lookable };
      });
    },

    start(params: Methods["library.fullTexts.start"]["params"]): { taskId: string } {
      const libraries = librariesOf(params.libraryId);
      const id = `F-${String(++counter).padStart(4, "0")}`;
      const task: FullTextsTask = {
        id,
        kind: "full_texts",
        owner: "app",
        state: "queued",
        libraryId: params.libraryId ?? "",
      };
      const entry = { task, controller: new AbortController(), done: Promise.resolve() };
      tasks.set(id, entry);
      options.emit(task);
      // Answer first, work after: counting and planning take a while on a large library, and the
      // window waits for this answer to show the dialog.
      entry.done = new Promise<void>((resolve) => setImmediate(resolve)).then(() =>
        runTask(id, libraries),
      );
      return { taskId: id };
    },

    skipSite(params: { taskId: string; host: string }): { taskId: string } {
      const entry = tasks.get(params.taskId);
      if (entry === undefined)
        throw refusal("not_found", "unknown task: {taskId}", { taskId: params.taskId });
      entry.gate?.skip(params.host);
      return { taskId: params.taskId };
    },

    cancel(params: { taskId: string }): { taskId: string; state: FullTextsTask["state"] } {
      const entry = tasks.get(params.taskId);
      if (entry === undefined)
        throw refusal("not_found", "unknown task: {taskId}", { taskId: params.taskId });
      if (entry.task.state === "queued" || entry.task.state === "running") entry.controller.abort();
      return { taskId: params.taskId, state: entry.task.state };
    },

    async attachFile(
      params: Methods["library.attachFile"]["params"],
    ): Promise<Methods["library.attachFile"]["result"]> {
      const target = options.target(params.libraryId);
      if (target.readOnly)
        throw refusal("read_only_library", "library {id} is read-only", { id: params.libraryId });
      if (LibraryCatalog.open(target.root).source(params.sourceId) === undefined)
        throw refusal("not_found", "unknown source: {ref}", {
          ref: `${params.libraryId}:${params.sourceId}`,
        });
      return domainAsync(async () => {
        const attached = await attachLocalFile(
          { root: target.root, sourceId: params.sourceId, path: params.path },
          { now: options.now },
        );
        if (attached.accepted) options.changed(params.libraryId);
        return {
          accepted: attached.accepted,
          textStatus: attached.textStatus,
          problems: [...attached.problems],
          ...(attached.mediaType === undefined ? {} : { mediaType: attached.mediaType }),
        };
      });
    },

    list: (): FullTextsTask[] => [...tasks.values()].map((entry) => entry.task),

    async close(): Promise<void> {
      for (const entry of tasks.values()) entry.controller.abort();
      await Promise.all([...tasks.values()].map((entry) => entry.done));
    },

    async get(params: Methods["library.fullText"]["params"]): Promise<Result> {
      const target = options.target(params.libraryId);
      if (target.readOnly)
        throw refusal("read_only_library", "library {id} is read-only", { id: params.libraryId });
      return domainAsync(async () => {
        // A request the client refuses for want of a network grant ends the attempt: remember that it did.
        let refused = false;
        const http = lookupClient(options.lookupHttp ?? options.http, () => {
          refused = true;
        });
        const run = await acquireForSource(
          {
            workspace: options.projectDir,
            libraryRoot: target.root,
            sourceId: params.sourceId,
            requestBudget: REQUEST_BUDGET,
          },
          {
            env: options.env,
            credentialsPath: options.credentialsPath,
            http,
            now: options.now,
            profiles: profilesFor(options).profiles,
          },
        );
        const attempts = run.attempts.map((attempt) => ({
          source: attempt.source as string,
          outcome: attempt.outcome as string,
          ...(attempt.detail === undefined ? {} : { detail: attempt.detail }),
        }));
        const offline = refused && run.status !== "attached";
        if (run.status === "attached") options.changed(params.libraryId);
        return {
          status: offline ? ("offline" as const) : run.status,
          textStatus: run.text.status,
          attempts,
          problems: [...run.problems],
        };
      });
    },
  };
}
