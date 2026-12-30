/** Durable Discover presentation and person-owned operations over the harness store. */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CredentialStore,
  type HttpClient,
  parseQuery,
  providerKey,
} from "@kinquiria/discovery";
import {
  acceptCandidateOf,
  checkDiscoverWorkspace,
  DISCOVER_DIRECTORY,
  DISCOVERY_PROVIDERS,
  decideProposedWorks,
  type ExpansionRecord,
  effective,
  expandFromSeeds,
  importWorks,
  type Judgment,
  judge,
  listExpansions,
  listRuns,
  listSavedSearches,
  type NewRun,
  type ProposedWorks,
  type RunRecord,
  readEquivalenceQueue,
  readExpansion,
  readJudgment,
  readProposedWorks,
  readRun,
  readSavedSearch,
  readSessionConstraints,
  readWork,
  recordExpansion,
  recordRun,
  relevanceCounts,
  removeSavedSearch,
  type StoredWork,
  saveSavedSearch,
  screenedInSession,
  updateSavedSearch,
  validateRunSessionId,
  workKey,
} from "@kinquiria/harness";
import { LibraryCatalog, qualifyRef } from "@kinquiria/library";
import { NO_KEY_REASON } from "./citations.js";
import { granted } from "./discover.js";
import { domain, domainAsync, InvalidParams, MethodError, refusal } from "./errors.js";
import { worksInLibraries } from "./in-library.js";
import type { LibraryService } from "./library-service.js";
import type { DiscoverWork, Events, Methods } from "./methods.js";

type Search = (
  params: Methods["discover.search"]["params"],
) => Promise<Methods["discover.search"]["result"]>;

export function validateYears(params: { yearFrom?: number; yearTo?: number }): void {
  if (
    params.yearFrom !== undefined &&
    params.yearTo !== undefined &&
    params.yearFrom > params.yearTo
  )
    throw new InvalidParams("yearFrom must not exceed yearTo");
}
export function validateDiscoveryQuery(query: string, providers: readonly string[]): string[] {
  const ids = [...new Set(providers)];
  if (ids.length === 0) throw new InvalidParams("choose at least one provider");
  for (const id of ids)
    if (!DISCOVERY_PROVIDERS.includes(id)) throw new InvalidParams(`unknown provider: ${id}`);
  try {
    parseQuery(query);
  } catch (error) {
    throw error instanceof Error
      ? new MethodError("invalid_query", error.message)
      : refusal("invalid_query", "invalid query");
  }
  return ids;
}

export function validateKeys(keys: readonly string[]): string[] {
  if (keys.length < 1 || keys.length > 100)
    throw new InvalidParams("keys must contain 1 to 100 entries");
  return [...new Set(keys)];
}

/** What the screen shows of a judgment. The rest it keeps (its prompt, criteria and session) is for the record of it. */
function saidOf({ verdict, ts, reason, packet, model }: Judgment) {
  return {
    verdict,
    ts,
    ...(reason === undefined ? {} : { reason }),
    ...(packet === undefined ? {} : { packet }),
    ...(model === undefined ? {} : { model }),
  };
}

/** What a work's judgments say: the person's before the agent's, with the agent's proposal kept beside it. */
export function judgedRelevance(
  record: ReturnType<typeof readJudgment>,
): DiscoverWork["relevance"] {
  const shown = effective(record);
  return {
    by: shown?.by ?? "none",
    ...(shown === undefined ? {} : saidOf(shown)),
    ...(record?.person && record.agent ? { proposal: saidOf(record.agent) } : {}),
  };
}

/** How many discovery operations (search, saved run, expansion) one server runs at once. */
export const MAX_CONCURRENT_DISCOVERY = 4;

export interface DiscoverStateOptions {
  readonly projectDir: string;
  readonly library: LibraryService;
  readonly http: HttpClient;
  readonly now: () => Date;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Where the OpenAlex key may be kept; the expansion asks for it as the citations refresh does. */
  readonly credentialsPath?: string;
  readonly credentials?: CredentialStore;
  readonly libraryChanged: (libraryId: string) => void;
  /** An open problem of the project, with the works that state it. */
  readonly problem: (id: string) => Promise<
    | {
        readonly text: string;
        readonly scope: string;
        readonly statedBy: readonly string[];
      }
    | undefined
  >;
  readonly changed: (data: Events["discover.changed"]) => void;
  /** One step of a search or walk that was given a `searchId`. */
  readonly progress?: (data: Events["discover.progress"]) => void;
}

export function createDiscoverState(options: DiscoverStateOptions) {
  const workspace = options.projectDir;
  /** Searches and walks that can be cancelled, by the name their caller gave them. */
  const active = new Map<string, AbortController>();
  /** Discovery operations holding a slot, named or not. */
  let running = 0;
  /**
   * Take a slot, and a `searchId` if one is given: its signal, and a release. Two live operations
   * never share an id, and no more than `MAX_CONCURRENT_DISCOVERY` run at once; one more is refused.
   */
  function begin(searchId: string | undefined): {
    readonly signal: AbortSignal | undefined;
    readonly end: () => void;
  } {
    if (searchId !== undefined && active.has(searchId))
      throw new InvalidParams(`searchId ${searchId} is already in use`);
    if (running >= MAX_CONCURRENT_DISCOVERY)
      throw refusal(
        "busy",
        "{running} discovery operations are already running (at most {most} at once); try again when one has finished",
        { running, most: MAX_CONCURRENT_DISCOVERY },
      );
    running += 1;
    const controller = new AbortController();
    if (searchId !== undefined) active.set(searchId, controller);
    let released = false;
    return {
      signal: searchId === undefined ? undefined : controller.signal,
      end: () => {
        if (released) return;
        released = true;
        running -= 1;
        if (searchId !== undefined && active.get(searchId) === controller) active.delete(searchId);
      },
    };
  }
  const cancelled = () => refusal("cancelled", "cancelled by the person");
  const checked = <T>(fn: () => T): T =>
    domain(() => {
      checkDiscoverWorkspace(workspace);
      return fn();
    });
  const runOf = (id: string) => {
    const run = readRun(workspace, id);
    if (!run) throw refusal("not_found", "run not found");
    return run;
  };
  const expansionOf = (id: string) => {
    const expansion = readExpansion(workspace, id);
    if (!expansion) throw refusal("not_found", "expansion not found");
    return expansion;
  };
  /** What a walk from the works that state a problem starts from, and what its works are judged by. */
  async function statedIn(id: string, libraryId: string, root: string) {
    const problem = await options.problem(id);
    if (problem === undefined) throw refusal("not_found", "no problem {id}", { id });
    const stated = new Set(problem.statedBy);
    const sources = LibraryCatalog.open(root).state.sources.filter((source) =>
      stated.has(`${libraryId}:${source.id}`),
    );
    if (!sources.some(({ externalIds }) => externalIds.some(({ scheme }) => scheme === "doi")))
      throw refusal("rejected", "None of the works that state {id} has a DOI to ask with.", { id });
    return {
      sourceIds: sources.map((source) => source.id),
      about: {
        problem: id,
        text: problem.text,
        question: `Does it solve, or try to solve, this open problem: ${problem.text.replace(/\.$/, "")}? It applies to: ${problem.scope}`,
      },
    };
  }
  const savedOf = (id: string) => {
    const saved = readSavedSearch(workspace, id);
    if (!saved) throw refusal("not_found", "saved search not found");
    return saved;
  };
  function writable(libraryId: string) {
    const target = options.library.importTarget(libraryId);
    if (target.readOnly)
      throw refusal("read_only_library", "library {libraryId} is read-only", { libraryId });
    return target;
  }
  /** The provider's own description of the work, without the fields that already have a place. */
  function detailsOf(work: StoredWork): NonNullable<DiscoverWork["details"]> {
    const f = work.fields ?? work.entry.fields;
    const list = (value: readonly string[] | undefined) =>
      value === undefined || value.length === 0 ? undefined : [...value];
    const authors = (f.authors ?? []).map((name, index) => {
      const extra = f.authorDetails?.[index];
      const affiliations = extra?.affiliations?.map((a) => a.name).filter(Boolean) ?? [];
      return {
        name,
        ...(extra?.orcid ? { orcid: extra.orcid } : {}),
        ...(affiliations.length > 0 ? { affiliations } : {}),
      };
    });
    const out: Record<string, unknown> = {
      publisher: f.publisher,
      volume: f.volume,
      pages: f.pages,
      issn: f.issn,
      language: f.language,
      entryType: f.entryType,
      sourceType: f.sourceType,
      url: f.url,
      providerId: f.providerId,
      keywords: list(f.keywords),
      subjects: list(f.subjects),
      fieldsOfStudy: list(f.fieldsOfStudy),
      funders: list(f.funders),
      citations: f.citations,
      pageCount: f.pageCount,
      retracted: f.retracted,
      authors: authors.some((a) => a.orcid || a.affiliations) ? authors : undefined,
    };
    return Object.fromEntries(
      Object.entries(out).filter(([, value]) => value !== undefined && value !== ""),
    ) as NonNullable<DiscoverWork["details"]>;
  }
  function accessOf(work: StoredWork): DiscoverWork["access"] {
    const f = work.fields ?? work.entry.fields;
    const urls = [
      ...new Set(
        [
          f.pdfUrl,
          ...(f.morePdfUrls ?? []),
          work.arxiv === undefined ? undefined : `https://arxiv.org/pdf/${work.arxiv}`,
        ].filter((url): url is string => typeof url === "string" && /^https?:\/\//.test(url)),
      ),
    ];
    return { open: f.openAccess === true || urls.length > 0, pdfUrls: urls };
  }
  function workOf(
    key: string,
    libraryOf: ReturnType<typeof worksInLibraries>,
    expansion?: ExpansionRecord,
  ): DiscoverWork {
    const work = readWork(workspace, key);
    if (!work) throw refusal("not_found", "work not found");
    const f = work.fields ?? work.entry.fields;
    const candidate = expansion?.candidates.find((candidate) => candidate.key === key);
    return {
      key,
      foundBy: work.foundBy,
      providers: work.providers ?? [work.provider],
      library: libraryOf(work),
      access: accessOf(work),
      details: detailsOf(work),
      relevance: judgedRelevance(readJudgment(workspace, key)),
      ...(work.changes === undefined ? {} : { changes: [...work.changes] }),
      ...(f.title === undefined ? {} : { title: f.title }),
      ...(f.authors === undefined ? {} : { authors: f.authors }),
      ...(f.year === undefined ? {} : { year: f.year }),
      ...(f.container === undefined ? {} : { venue: f.container }),
      ...(f.doi === undefined ? {} : { doi: f.doi }),
      ...(work.doiStatus === undefined ? {} : { doiStatus: work.doiStatus }),
      ...(f.arxiv === undefined ? {} : { arxiv: f.arxiv }),
      ...(f.abstract === undefined ? {} : { abstract: f.abstract }),
      ...(candidate && expansion
        ? {
            reached: {
              expansionId: expansion.id,
              citedBy: candidate.citedBy,
              cites: candidate.cites,
              depth: candidate.depth,
              accepted: candidate.accepted === true,
            },
          }
        : {}),
    };
  }
  function runSummary(run: RunRecord): Methods["discover.run"]["result"]["run"] {
    const verdicts = run.keys.map((key) => effective(readJudgment(workspace, key))?.verdict);
    const relevant = verdicts.filter((v) => v === "relevant").length;
    const notRelevant = verdicts.filter((v) => v === "not_relevant").length;
    const unclear = verdicts.filter((v) => v === "unclear").length;
    const screened = relevant + notRelevant + unclear;
    return {
      id: run.id,
      ts: run.ts,
      origin: run.origin,
      ...(run.question === undefined ? {} : { question: run.question }),
      ...(run.model === undefined ? {} : { model: run.model }),
      ...(run.sessionId === undefined ? {} : { sessionId: run.sessionId }),
      ...(run.doiChecks === undefined ? {} : { doiChecks: run.doiChecks }),
      queries: run.queries.map(({ keys, coverage, ...query }) => ({
        ...query,
        coverage: coverage.map(
          ({ provider, status, liveCheck, returned, detail, requested, kept, omitted, total }) => ({
            provider,
            status,
            ...(liveCheck === undefined ? {} : { liveCheck }),
            ...(returned === undefined ? {} : { returned }),
            ...(detail === undefined ? {} : { detail }),
            ...(requested === undefined ? {} : { requested }),
            ...(kept === undefined ? {} : { kept }),
            ...(omitted === undefined ? {} : { omitted }),
            ...(total === undefined ? {} : { total }),
          }),
        ),
        count: keys.length,
      })),
      found: run.keys.length,
      hidden: run.rejected?.length ?? 0,
      hits: run.hits,
      screened,
      relevant,
      notRelevant,
      unclear,
      notAssessed: run.keys.length - screened,
    };
  }
  function expansionSummary(
    expansion: ExpansionRecord,
  ): Methods["discover.expand"]["result"]["expansion"] {
    const { id, ts, direction, depth, budget, used, seeds, stoppedBy, detail } = expansion;
    const { seedsDropped, frontierDropped, doiChecks, libraryId, yearFrom, yearTo, about } =
      expansion;
    return {
      id,
      ts,
      direction,
      depth,
      budget,
      used,
      seeds,
      stoppedBy,
      ...(detail === undefined ? {} : { detail }),
      ...(seedsDropped === undefined ? {} : { seedsDropped }),
      ...(frontierDropped === undefined ? {} : { frontierDropped }),
      ...(libraryId === undefined ? {} : { libraryId }),
      ...(about === undefined ? {} : { about: { ...about } }),
      ...(yearFrom === undefined ? {} : { yearFrom }),
      ...(yearTo === undefined ? {} : { yearTo }),
      ...(doiChecks === undefined ? {} : { doiChecks }),
    };
  }
  const expansionResult = (expansion: ExpansionRecord) => {
    const libraryOf = worksInLibraries(options.library);
    return {
      expansion: expansionSummary(expansion),
      candidates: expansion.candidates.map((candidate) =>
        workOf(candidate.key, libraryOf, expansion),
      ),
      hidden: [...(expansion.rejected ?? [])],
    };
  };

  /** What the agent proposes to add, with each work as it stands now. */
  const proposedOf = ({ id, ts, gap, works, decision }: ProposedWorks) => {
    const libraryOf = worksInLibraries(options.library);
    return {
      id,
      ts,
      gap,
      works: works.flatMap(({ key, reason, packet }) =>
        readWork(workspace, key) === undefined
          ? []
          : [{ work: workOf(key, libraryOf), reason, ...(packet === undefined ? {} : { packet }) }],
      ),
      ...(decision === undefined
        ? {}
        : {
            decision: {
              status: decision.status,
              ...(decision.keys === undefined ? {} : { added: decision.keys.length }),
              ...(decision.libraryId === undefined ? {} : { libraryId: decision.libraryId }),
            },
          }),
    };
  };

  /**
   * Imports into one library run one after another, in the order asked: each takes the next import id
   * from what the one before wrote, so two at once would collide. A person may click several works
   * quickly; they queue here, not in the page.
   */
  const importQueues = new Map<string, Promise<unknown>>();
  function importSelected(keys: readonly string[], libraryId: string) {
    const run = () => importNow(keys, libraryId);
    const next = (importQueues.get(libraryId) ?? Promise.resolve()).then(run, run);
    importQueues.set(
      libraryId,
      next.catch(() => undefined),
    );
    return next;
  }
  async function importNow(keys: readonly string[], libraryId: string) {
    const target = writable(libraryId);
    return domainAsync(async () => {
      checkDiscoverWorkspace(workspace);
      const result = await importWorks({
        workspace,
        libraryRoot: target.root,
        keys,
        actor: "app:workbench",
        now: options.now,
      });
      // One work that failed never hides the others that were admitted.
      if (result.imported.length) options.libraryChanged(libraryId);
      options.changed({});
      const left = (result.outcomes ?? []).flatMap((outcome) =>
        outcome.action === "failed" || outcome.action === "already_in_library"
          ? [
              {
                key: outcome.key,
                action: outcome.action,
                ...(outcome.sourceId === undefined ? {} : { sourceId: outcome.sourceId }),
                ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
              },
            ]
          : [],
      );
      return {
        imported: result.imported.map(({ key, action, sourceId }) => ({
          key,
          action,
          ...(sourceId === undefined ? {} : { sourceId }),
        })),
        problems: result.problems,
        ...(left.length === 0 ? {} : { outcomes: left }),
      };
    });
  }

  /** The keys a saved search found new in its last run: server-side, beside the saved records. */
  const newKeysFile = (id: string) =>
    join(workspace, DISCOVER_DIRECTORY, "saved-new", `${id}.json`);
  /** What a saved search brought: what is new in its last run, and everything any of its runs had. */
  interface Brought {
    readonly runId: string;
    readonly keys: readonly string[];
    /** The works it had before that a source describes otherwise now. */
    readonly changed?: readonly string[];
    readonly since?: string;
    /** Every work any run had, and the sources that ever answered: what a new work is told by. */
    readonly known?: readonly string[];
    readonly answered?: readonly string[];
  }
  const readBrought = (id: string, runId: string | undefined): Brought | undefined => {
    try {
      const stored = JSON.parse(readFileSync(newKeysFile(id), "utf8")) as Brought;
      return stored.runId === runId && Array.isArray(stored.keys) ? stored : undefined;
    } catch {
      return undefined;
    }
  };
  /** The sources that answered every request of a run. */
  const answeredIn = (run: RunRecord): string[] => {
    const states = new Map<string, boolean>();
    for (const query of run.queries)
      for (const { provider, status } of query.coverage)
        states.set(provider, (states.get(provider) ?? true) && status === "ok");
    return [...states].flatMap(([provider, ok]) => (ok ? [provider] : []));
  };

  return {
    begin,
    cancelled,
    /** Stop the search or walk that was given this `searchId`. */
    cancel(params: Methods["discover.cancel"]["params"]): Methods["discover.cancel"]["result"] {
      const controller = active.get(params.searchId);
      if (controller === undefined) return { cancelled: false };
      controller.abort();
      return { cancelled: true };
    },
    progress: options.progress,
    /** What the person set for an agent session, and how many of its works the agent has screened. */
    session({
      sessionId,
    }: Methods["discover.session"]["params"]): Methods["discover.session"]["result"] {
      try {
        validateRunSessionId(sessionId);
      } catch (error) {
        throw new InvalidParams(error instanceof Error ? error.message : "invalid sessionId");
      }
      return checked(() => {
        const stored = readSessionConstraints(workspace, sessionId);
        const screened = screenedInSession(workspace, sessionId);
        return {
          screened: screened.size,
          ...(stored?.include === undefined ? {} : { include: stored.include }),
          ...(stored?.exclude === undefined ? {} : { exclude: stored.exclude }),
          ...(stored?.screenLimit === undefined || stored.screenLimit === 0
            ? {}
            : { screenLimit: stored.screenLimit }),
          ...(stored?.providers === undefined ? {} : { providers: [...stored.providers] }),
          ...(stored?.yearFrom === undefined ? {} : { yearFrom: stored.yearFrom }),
          ...(stored?.yearTo === undefined ? {} : { yearTo: stored.yearTo }),
        };
      });
    },
    sessionRun(sessionId: string) {
      return checked(() => {
        const runs = listRuns(workspace)
          .filter((run) => run.origin === "agent" && run.sessionId === sessionId)
          .sort((a, b) => a.id.localeCompare(b.id));
        if (runs.length === 0) return undefined;
        // Every run of the session adds up; a work found by two runs counts once.
        const keys = new Set(runs.flatMap((run) => run.keys));
        const screened = [...keys].filter(
          (key) => effective(readJudgment(workspace, key))?.verdict !== undefined,
        ).length;
        return {
          queries: runs.reduce((total, run) => total + run.queries.length, 0),
          found: keys.size,
          screened,
          runIds: runs.map((run) => run.id),
        };
      });
    },
    record(input: NewRun) {
      return checked(() => {
        const run = recordRun(workspace, input);
        options.changed({ runId: run.id });
        const libraryOf = worksInLibraries(options.library);
        return {
          runId: run.id,
          hidden: [...(run.rejected ?? [])],
          hits: run.hits,
          unique: run.keys.length,
          results: run.keys.map((key) => workOf(key, libraryOf)),
        };
      });
    },
    runs: (): Methods["discover.runs"]["result"] =>
      checked(() => ({
        runs: listRuns(workspace).slice(0, 50).map(runSummary),
        counts: relevanceCounts(workspace),
      })),
    run: ({ runId }: Methods["discover.run"]["params"]) =>
      checked(() => {
        const run = runOf(runId);
        const libraryOf = worksInLibraries(options.library);
        return {
          run: runSummary(run),
          results: run.keys.map((key) => workOf(key, libraryOf)),
          hidden: [...(run.rejected ?? [])],
        };
      }),
    judge: (params: Methods["discover.judge"]["params"]) =>
      checked(() => {
        const keys = validateKeys(params.keys);
        for (const key of keys)
          if (!readWork(workspace, key)) throw refusal("not_found", "work not found");
        for (const key of keys)
          judge(workspace, key, {
            by: "person",
            verdict: params.verdict,
            ...(params.reason === undefined ? {} : { reason: params.reason }),
            ts: options.now().toISOString(),
          });
        options.changed({});
        return { judged: keys.length };
      }),
    import: (params: Methods["discover.import"]["params"]) =>
      importSelected(validateKeys(params.keys), params.libraryId),
    proposed: ({
      proposalId,
    }: Methods["discover.proposed"]["params"]): Methods["discover.proposed"]["result"] =>
      checked(() => {
        const proposed = readProposedWorks(workspace, proposalId);
        return { proposed: proposed === undefined ? null : proposedOf(proposed) };
      }),
    async decideProposed(
      params: Methods["discover.proposed.decide"]["params"],
    ): Promise<Methods["discover.proposed.decide"]["result"]> {
      const waiting = checked(() => readProposedWorks(workspace, params.proposalId));
      if (waiting === undefined) throw refusal("not_found", "proposal not found");
      if (waiting.decision !== undefined)
        throw refusal("conflict", "this proposal was already decided");
      const decide = (decision: Omit<NonNullable<ProposedWorks["decision"]>, "ts">) => {
        const ts = options.now().toISOString();
        const decided = checked(() =>
          proposedOf(decideProposedWorks(workspace, waiting.id, { ...decision, ts })),
        );
        options.changed({});
        return decided;
      };
      if (params.decision === "reject")
        return { proposed: decide({ status: "rejected" }), problems: [] };
      const { libraryId } = params;
      if (libraryId === undefined) throw new InvalidParams("libraryId: required to accept");
      const keys = validateKeys(params.keys ?? []);
      if (keys.some((key) => !waiting.works.some((one) => one.key === key)))
        throw new InvalidParams("keys: not in this proposal");
      const result = await importSelected(keys, libraryId);
      const added = keys.filter(
        (key) =>
          result.imported.some((one) => one.key === key) ||
          result.outcomes?.some((one) => one.key === key && one.action === "already_in_library"),
      );
      return {
        proposed:
          added.length === 0
            ? checked(() => proposedOf(waiting))
            : decide({ status: "accepted", keys: added, libraryId }),
        problems: result.problems,
      };
    },
    async expand({ problem, ...params }: Methods["discover.expand"]["params"]) {
      if (params.depth < 1 || params.depth > 3) throw new InvalidParams("depth must be 1 to 3");
      if (params.budget < 1 || params.budget > 500)
        throw new InvalidParams("budget must be 1 to 500");
      validateYears(params);
      const target = options.library.importTarget(params.libraryId);
      const from: Partial<Awaited<ReturnType<typeof statedIn>>> =
        problem === undefined ? {} : await statedIn(problem, params.libraryId, target.root);
      return domainAsync(async () => {
        checkDiscoverWorkspace(workspace);
        // Gated on the OpenAlex key exactly as the citations refresh is: nothing is sent without it.
        const key = providerKey("OPENALEX_API_KEY", options);
        if (granted(options.http) && key === undefined) {
          const gated = recordExpansion(workspace, {
            ts: options.now().toISOString(),
            libraryId: params.libraryId,
            ...(from.about === undefined ? {} : { about: from.about }),
            direction: params.direction,
            depth: params.depth,
            budget: params.budget,
            used: 0,
            seeds: 0,
            stoppedBy: "error",
            detail: NO_KEY_REASON,
            candidates: [],
          });
          options.changed({ expansionId: gated.id });
          return expansionResult(gated);
        }
        const { searchId, libraryId, ...walk } = params;
        const operation = begin(searchId);
        try {
          const expansion = await expandFromSeeds({
            workspace,
            libraryRoot: target.root,
            libraryId,
            ...from,
            ...walk,
            http: options.http,
            now: options.now,
            env: options.env,
            ...(key === undefined ? {} : { openAlexKey: key }),
            ...(operation.signal ? { signal: operation.signal } : {}),
            ...(searchId === undefined
              ? {}
              : {
                  onProgress: (event) =>
                    options.progress?.({
                      searchId,
                      operation: "expand",
                      kind: event.kind,
                      used: event.used,
                      budget: event.budget,
                      fetched: event.fetched,
                    }),
                }),
          });
          // The walk records what it had when it was stopped; a cancelled call keeps nothing.
          if (operation.signal?.aborted) {
            rmSync(join(workspace, DISCOVER_DIRECTORY, "expansions", `${expansion.id}.json`), {
              force: true,
            });
            throw cancelled();
          }
          options.changed({ expansionId: expansion.id });
          return expansionResult(expansion);
        } finally {
          operation.end();
        }
      });
    },
    expansions: () =>
      checked(() => ({
        expansions: listExpansions(workspace)
          .slice(0, 20)
          .map((expansion) => ({
            ...expansionSummary(expansion),
            candidates: expansion.candidates.length,
            accepted: expansion.candidates.filter((candidate) => candidate.accepted).length,
            undecided: expansion.candidates.filter(
              ({ key }) => effective(readJudgment(workspace, key))?.verdict === undefined,
            ).length,
          })),
      })),
    citedOutside: ({ libraryId, refs, atLeast }: Methods["discover.citedOutside"]["params"]) =>
      checked(() => {
        const last = listExpansions(workspace).find(
          (expansion) =>
            expansion.libraryId === libraryId &&
            // One that started from a few of its references does not say what the rest cite.
            expansion.about === undefined &&
            expansion.candidates.some((candidate) => candidate.citedByDois !== undefined),
        );
        if (last === undefined) return { works: 0 };
        const catalog = LibraryCatalog.open(options.library.importTarget(libraryId).root);
        const asked = new Set(refs);
        const doisOf = (source: (typeof catalog.state.sources)[number]) =>
          source.externalIds.flatMap(({ scheme, value }) =>
            scheme === "doi" ? [value.toLowerCase()] : [],
          );
        const citing = new Set(
          catalog.state.sources
            .filter((source) => asked.has(qualifyRef(libraryId, source.id)))
            .flatMap(doisOf),
        );
        // A work added since then is not missing any more.
        const held = new Set(catalog.state.sources.flatMap(doisOf).map((doi) => workKey({ doi })));
        const works = last.candidates.filter(
          ({ key, accepted, citedByDois = [] }) =>
            accepted !== true &&
            !held.has(key) &&
            citedByDois.filter((doi) => citing.has(doi)).length >= atLeast,
        ).length;
        return { works, expansionId: last.id };
      }),
    expansion: ({ expansionId }: Methods["discover.expansion"]["params"]) =>
      checked(() => expansionResult(expansionOf(expansionId))),
    async accept(
      params: Methods["discover.accept"]["params"],
    ): Promise<Methods["discover.accept"]["result"]> {
      checked(() => {
        if (
          !expansionOf(params.expansionId).candidates.some(
            (candidate) => candidate.key === params.key,
          )
        )
          throw refusal("not_found", "candidate not found");
      });
      const result = await importSelected([params.key], params.libraryId);
      const imported = result.imported[0];
      const target = options.library.importTarget(params.libraryId);
      const work = checked(() => readWork(workspace, params.key));
      // importWorks intentionally skips earlier destinations. A repeated Accept still succeeds.
      const prior = [work?.imported, ...(work?.importedTo ?? [])].find(
        (item) => item?.libraryId === params.libraryId || item?.libraryId === target.root,
      );
      if (imported?.action === "pending" || (!imported?.sourceId && !prior))
        throw refusal("rejected", "the candidate was not imported");
      checked(() => acceptCandidateOf(workspace, params.expansionId, params.key));
      options.changed({ expansionId: params.expansionId });
      const sourceId = imported?.sourceId ?? prior?.sourceId;
      return {
        accepted: true,
        action: imported?.action ?? "matched",
        ...(sourceId === undefined ? {} : { sourceId }),
      };
    },
    savedList: () =>
      checked(() => ({
        saved: listSavedSearches(workspace).map((saved) => {
          const brought = readBrought(saved.id, saved.lastRunId);
          return brought === undefined
            ? saved
            : {
                ...saved,
                newKeys: [...brought.keys],
                changedKeys: [...(brought.changed ?? [])],
                ...(brought.since === undefined ? {} : { newSince: brought.since }),
              };
        }),
      })),
    savedSave: (params: Methods["discover.saved.save"]["params"]) =>
      checked(() => {
        validateYears(params);
        const providers = validateDiscoveryQuery(params.query, params.providers);
        const { runId, id, ...search } = params;
        if (id !== undefined) {
          savedOf(id);
          updateSavedSearch(workspace, id, { name: params.name, weekly: params.weekly === true });
          options.changed({});
          return { id };
        }
        const run = runId === undefined ? undefined : runOf(runId);
        const cites = [...new Set(run?.queries.flatMap((query) => query.cites ?? []))];
        const saved = saveSavedSearch(workspace, {
          ...search,
          ...(cites.length === 0 ? {} : { cites }),
          providers,
          // The results it is saved with are the first look: the next one is a week after them.
          ...(run === undefined
            ? {}
            : { lastRunId: run.id, count: run.keys.length, checkedAt: run.ts }),
          ts: options.now().toISOString(),
        });
        options.changed({});
        return { id: saved.id };
      }),
    savedRemove: ({ id }: Methods["discover.saved.remove"]["params"]) =>
      checked(() => {
        savedOf(id);
        removeSavedSearch(workspace, id);
        rmSync(newKeysFile(id), { force: true });
        options.changed({});
        return {};
      }),
    savedSeen: ({ id }: Methods["discover.saved.seen"]["params"]) =>
      checked(() => {
        const { newCount = 0, changedCount = 0 } = savedOf(id);
        if (newCount + changedCount === 0) return {};
        updateSavedSearch(workspace, id, { newCount: 0, changedCount: 0 });
        options.changed({});
        return {};
      }),
    /** `watched`: nobody is looking at it, so what they have not opened yet stays new. */
    async savedRun(
      { id, searchId }: Methods["discover.saved.run"]["params"],
      search: Search,
      watched = false,
    ) {
      const saved = checked(() => savedOf(id));
      const previous = checked(() =>
        saved.lastRunId === undefined ? undefined : readRun(workspace, saved.lastRunId),
      );
      const result = await search({
        query: saved.query,
        providers: saved.providers,
        ...(saved.yearFrom === undefined ? {} : { yearFrom: saved.yearFrom }),
        ...(saved.yearTo === undefined ? {} : { yearTo: saved.yearTo }),
        ...(searchId === undefined ? {} : { searchId }),
      });
      const at = options.now().toISOString();
      const runId = result.runId;
      // A source that cannot run these words, or was read as far as its limit, has not failed.
      const run = runId === undefined ? undefined : checked(() => readRun(workspace, runId));
      const settled = new Set(
        run?.queries.flatMap(({ coverage }) =>
          coverage.flatMap(({ provider, status }) =>
            status === "unsupported_query" || status === "budget_exhausted" ? [provider] : [],
          ),
        ),
      );
      const silent = result.perProvider.filter(
        ({ id: provider, status }) =>
          status === "offline" || (status === "error" && !settled.has(provider)),
      );
      const nobody = result.perProvider.every(({ status }) => status !== "ok");
      checked(() => {
        // A source that did not answer is said, and never read as "nothing new" (ADR-0020 decision 1).
        const outcome =
          silent.length === 0
            ? { checkedAt: at, failure: undefined }
            : {
                failure: {
                  at,
                  reason: silent
                    .map(({ id: provider, reason }) =>
                      reason === undefined ? provider : `${provider}: ${reason}`,
                    )
                    .join("; "),
                },
              };
        if (runId === undefined || nobody) {
          // What it had stays: an answer from nobody takes nothing away.
          updateSavedSearch(workspace, id, outcome);
          options.changed({});
          return;
        }
        const brought = readBrought(id, saved.lastRunId);
        // A source that never answered this search cannot say what was absent.
        const answered = new Set(
          brought?.answered ?? (previous === undefined ? [] : answeredIn(previous)),
        );
        const known = new Set(brought?.known ?? previous?.keys);
        // As it is now: the person can have opened the list while the sources answered.
        const { newCount = 0, changedCount = 0 } = savedOf(id);
        const fresh = result.results
          .filter(
            (work) =>
              previous === undefined ||
              (!known.has(work.key) &&
                (work.providers ?? []).some((provider) => answered.has(provider))),
          )
          .map((work) => work.key);
        const listed = new Set(result.results.map((work) => work.key));
        // What waits to be opened goes on waiting, and is counted from when it began to.
        const waits = watched && newCount + changedCount > 0;
        const unopened = waits
          ? (brought?.keys ?? []).filter((key) => listed.has(key) && !fresh.includes(key))
          : [];
        const since =
          unopened.length > 0 || (waits && (brought?.changed ?? []).length > 0)
            ? brought?.since
            : previous?.ts;
        const keys = [...unopened, ...fresh];
        // One that waits to be opened as new can be in a library by now, where only what changed in it is news.
        const changed = result.results
          .filter(
            ({ key, library, changes = [] }) =>
              since !== undefined &&
              !(library === null && keys.includes(key)) &&
              !fresh.includes(key) &&
              changes.some(({ at }) => at > since),
          )
          .map(({ key }) => key);
        mkdirSync(join(workspace, DISCOVER_DIRECTORY, "saved-new"), { recursive: true });
        writeFileSync(
          newKeysFile(id),
          `${JSON.stringify({
            runId,
            keys,
            changed,
            ...(since === undefined ? {} : { since }),
            known: [...new Set([...known, ...listed])],
            answered: [
              ...new Set([
                ...answered,
                ...result.perProvider.flatMap((one) => (one.status === "ok" ? [one.id] : [])),
              ]),
            ],
          } satisfies Brought)}\n`,
        );
        updateSavedSearch(workspace, id, {
          ...outcome,
          lastRunId: runId,
          count: result.unique,
          newCount: keys.filter((key) => !changed.includes(key)).length,
          changedCount: changed.length,
        });
        options.changed({ runId });
      });
      return result;
    },
    concepts(
      params: Methods["discover.concepts"]["params"],
    ): Methods["discover.concepts"]["result"] {
      const locations =
        params.libraryId === undefined
          ? options.library
              .libraries()
              .path.filter((location) => location.status === "ok" || location.status === "unnamed")
          : [{ id: params.libraryId, root: options.library.importTarget(params.libraryId).root }];
      let pending = 0;
      const concepts = locations.flatMap((location) => {
        if (location.root === undefined) return [];
        const { state } = LibraryCatalog.open(location.root);
        pending += readEquivalenceQueue({
          workspace,
          libraryRoot: location.root,
          status: "pending",
        }).proposals.length;
        return state.concepts.map((concept) => ({
          id: concept.id,
          name: concept.preferredLabel,
          labels: concept.equivalences.flatMap((equivalence) => {
            const label = state.keywordLabels.find((label) => label.id === equivalence.labelId);
            return label ? [label.label] : [];
          }),
          origin: concept.provenance.origin,
        }));
      });
      return { concepts, pending };
    },
  };
}
