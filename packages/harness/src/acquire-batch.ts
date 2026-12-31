import { budgeted, type HttpClient, hostLimited } from "@kinquiria/discovery";
import { acquisitionState, describeSource } from "@kinquiria/library";
import {
  type AcquireContext,
  type AcquireResult,
  acquireSourceCore,
  acquisitionHttp,
  acquisitionLibrary,
} from "./acquire-tools.js";
import { pausableLimit, type SiteGate, type WaitHooks } from "./site-gate.js";

export interface PlanAcquisitionRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly sourceIds?: readonly string[];
  readonly includeUnknown?: boolean;
  readonly retryAfterDays?: number;
  readonly limit?: number;
}
export interface RunAcquisitionRequest extends PlanAcquisitionRequest {
  /** Most requests the whole pass may make; by default enough for every work's full chain. */
  readonly requestBudget?: number;
  readonly maxSources: number;
  /** Works looked up at the same time, 1 to 8; 4 by default. */
  readonly concurrency?: number;
}

/** How a work ended, in the words the person sees (ADR-0028). */
export type WorkOutcome = "stored" | "no_open_copy" | "open_it_yourself" | "failed";

export interface AcquisitionProgress {
  readonly done: number;
  readonly total: number;
  readonly counts: Readonly<Record<WorkOutcome, number>>;
  /** Works being looked up now. */
  readonly current: readonly string[];
}
type Reason = "open_access_known" | "arxiv" | "doi_only";
export interface AcquisitionQueueItem {
  readonly sourceId: string;
  readonly title?: string;
  readonly reason: Reason;
  readonly lastStatus?: string;
}
export interface AcquisitionPlan {
  readonly counts: Record<
    | Reason
    | "has_text"
    | "stored_no_text"
    | "no_identifier"
    | "recently_failed"
    | "doi_only_skipped",
    number
  >;
  readonly queue: AcquisitionQueueItem[];
  readonly omitted: number;
  readonly estimatedRequestsMax: number;
}
export interface BatchAcquisitionResult {
  attempted: number;
  stored: number;
  notFound: number;
  errors: number;
  budgetExhausted: boolean;
  remainingQueue: number;
  cancelled?: boolean;
  results: {
    sourceId: string;
    status: AcquireResult["status"] | "timed_out" | "error";
    outcome: WorkOutcome;
    textStatus: AcquireResult["text"]["status"];
    attemptedLocations: number;
    /** Where a check or a sign-in stopped the lookup: for the person to open. */
    blocked?: { url: string; reason: string };
    error?: string;
  }[];
}
function integer(value: number, name: string, minimum: number, maximum: number) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
}

/** Pure library inspection: no HTTP, credentials, catalog rebuild or writes. */
export async function planAcquisition(
  request: PlanAcquisitionRequest,
  context: Pick<AcquireContext, "now"> = {},
): Promise<AcquisitionPlan> {
  const retryAfterDays = request.retryAfterDays ?? 30;
  const limit = request.limit ?? 100;
  integer(retryAfterDays, "retryAfterDays", 0, 365);
  integer(limit, "limit", 1, 1000);
  const { state } = acquisitionLibrary(request);
  const selected = request.sourceIds === undefined ? undefined : new Set(request.sourceIds);
  for (const id of selected ?? []) {
    if (!state.sources.some((source) => source.id === id))
      throw new Error(`source ${id} does not exist`);
  }
  const counts: AcquisitionPlan["counts"] = {
    has_text: 0,
    stored_no_text: 0,
    no_identifier: 0,
    recently_failed: 0,
    open_access_known: 0,
    arxiv: 0,
    doi_only: 0,
    doi_only_skipped: 0,
  };
  const queue: AcquisitionQueueItem[] = [];
  const now = (context.now ?? (() => new Date()))().getTime();
  for (const source of state.sources) {
    if (selected !== undefined && !selected.has(source.id)) continue;
    const current = acquisitionState(state, source.id);
    if (current.state === "has_text" || current.state === "stored_no_text") {
      counts[current.state]++;
      continue;
    }
    const doi = source.externalIds.some((id) => id.scheme === "doi");
    const arxiv = source.externalIds.some((id) => id.scheme === "arxiv");
    if (!doi && !arxiv) {
      counts.no_identifier++;
      continue;
    }
    // A budget interruption is unfinished work, not a negative lookup: resume
    // it immediately, while genuine failed lookups observe the retry window.
    if (
      current.state === "failed" &&
      current.status !== "budget_exhausted" &&
      current.ts !== undefined &&
      Date.parse(current.ts) > now - retryAfterDays * 86_400_000
    ) {
      counts.recently_failed++;
      continue;
    }
    const descriptor = describeSource(state.descriptors, source.id);
    const reason: Reason =
      descriptor.pdfUrls.length > 0 || descriptor.openAccess.value === true
        ? "open_access_known"
        : arxiv
          ? "arxiv"
          : "doi_only";
    if (reason === "doi_only" && !request.includeUnknown) {
      counts.doi_only_skipped++;
      continue;
    }
    counts[reason]++;
    queue.push({
      sourceId: source.id,
      title: source.title,
      reason,
      ...(current.status === undefined ? {} : { lastStatus: current.status }),
    });
  }
  const priority = { open_access_known: 0, arxiv: 1, doi_only: 2 };
  queue.sort(
    (a, b) =>
      priority[a.reason] - priority[b.reason] ||
      (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0),
  );
  return {
    counts,
    queue: queue.slice(0, limit),
    omitted: Math.max(0, queue.length - limit),
    estimatedRequestsMax: Math.min(queue.length, limit) * 6,
  };
}

/** A full chain of locations needs about this many requests; a work gets at most this. */
const PER_WORK = 16;
/** A work that is still looking after this long is stopped and reported. */
const PER_WORK_MS = 120_000;

export const outcomeOf = (
  status: string,
  attempts: AcquireResult["attempts"],
): { outcome: WorkOutcome; blocked?: { url: string; reason: string } } => {
  if (status === "attached") return { outcome: "stored" };
  // A check stood in front of the work and no file came, even after a pass (a reader page in place of the
  // PDF, say): the copy is there and the person can open it, so it is theirs to open, never "no open copy".
  // The reason is the last check met.
  const block = attempts.findLast((a) => a.outcome === "blocked");
  if (status === "not_found" && block !== undefined)
    return {
      outcome: "open_it_yourself",
      blocked: { url: block.url, reason: block.detail ?? "the site asked for a check" },
    };
  // The references say where an open copy is, and it was not reached: that is no answer about whether there is one.
  const unreached = attempts.some((a) => a.source === "metadata" && a.outcome === "error");
  if (status === "not_found" && !unreached) return { outcome: "no_open_copy" };
  return { outcome: "failed" };
};

/**
 * One pass over the queue, several works at a time (ADR-0028 decision 5). The network work runs
 * in parallel, never more than two requests at once to one host; writes to the library run one
 * after another. Each work has its own request cap and time limit, so one slow or greedy work
 * cannot starve the others; the pass also stops at its total budget, or when cancelled.
 */
export async function runAcquisition(
  request: RunAcquisitionRequest,
  context: AcquireContext & {
    readonly signal?: AbortSignal;
    readonly onProgress?: (progress: AcquisitionProgress) => void;
    /** Each work as it ends, so a caller can show what needs the person while the pass runs. */
    readonly onWork?: (row: BatchAcquisitionResult["results"][number]) => void;
    /** In the workbench: a site's robot check is the person's to pass (ADR-0028 decision 4). */
    readonly gate?: SiteGate;
  },
): Promise<BatchAcquisitionResult> {
  integer(request.maxSources, "maxSources", 1, 1000);
  const concurrency = request.concurrency ?? 4;
  integer(concurrency, "concurrency", 1, 8);
  const plan = await planAcquisition(request, context);
  const works = plan.queue.slice(0, request.maxSources);
  const total = request.requestBudget ?? works.length * PER_WORK;
  integer(total, "requestBudget", 1, 20_000);
  let spent = 0;
  const base = acquisitionHttp(context);
  const counting: HttpClient = {
    get: (url, init) => {
      spent++;
      return base.get(url, init);
    },
    ...(base.getBytes === undefined
      ? {}
      : {
          getBytes: (url, init) => {
            spent++;
            return (base.getBytes as NonNullable<HttpClient["getBytes"]>)(url, init);
          },
        }),
  };
  // The total holds across works running at once; each work also has its own cap below.
  const shared = hostLimited(budgeted(counting, total), 2);
  const result: BatchAcquisitionResult = {
    attempted: 0,
    stored: 0,
    notFound: 0,
    errors: 0,
    budgetExhausted: false,
    remainingQueue: plan.queue.length + plan.omitted,
    results: [],
  };
  const counts: Record<WorkOutcome, number> = {
    stored: 0,
    no_open_copy: 0,
    open_it_yourself: 0,
    failed: 0,
  };
  const current = new Set<string>();
  const report = () =>
    context.onProgress?.({
      done: result.attempted,
      total: works.length,
      counts: { ...counts },
      current: [...current],
    });
  report();
  let next = 0;
  /** Works that are looking for their text now. One that waits for the person is not among them. */
  let busy = 0;
  let failure: unknown;
  const running = new Set<Promise<void>>();
  const fill = () => {
    while (busy < concurrency && failure === undefined && !context.signal?.aborted) {
      if (next < works.length && request.requestBudget !== undefined && spent >= total) {
        result.budgetExhausted = true;
        return;
      }
      const item = works[next++];
      if (item === undefined) return;
      busy++;
      const work = one(item)
        .catch((error: unknown) => {
          failure ??= error;
        })
        .finally(() => {
          running.delete(work);
          busy--;
          fill();
        });
      running.add(work);
    }
  };
  const one = async (item: (typeof works)[number]): Promise<void> => {
    current.add(item.sourceId);
    report();
    // The time limit stops counting while the work waits for the person to pass a check.
    const limit = pausableLimit(PER_WORK_MS, context.signal);
    // And it leaves its place to another: a check that nobody answers holds its site, not the rest of the pass.
    let waits = 0;
    const hooks: WaitHooks = {
      pause() {
        limit.pause();
        if (waits++ > 0) return;
        busy--;
        fill();
      },
      resume() {
        limit.resume();
        if (--waits === 0) busy++;
      },
    };
    const gate = context.gate;
    let row: BatchAcquisitionResult["results"][number];
    try {
      const acquired = await acquireSourceCore(
        { ...request, sourceId: item.sourceId },
        {
          ...context,
          http: budgeted(gate ? gate.client(shared, hooks) : shared, PER_WORK),
          signal: limit.signal,
          ...(gate ? { onBlocked: (url: string) => gate.blocked(url, hooks) } : {}),
        },
      );
      const { outcome, blocked } = outcomeOf(acquired.status, acquired.attempts);
      row = {
        sourceId: item.sourceId,
        status: acquired.status,
        outcome,
        textStatus: acquired.text.status,
        attemptedLocations: acquired.attempts.length,
        ...(blocked ? { blocked } : {}),
      };
    } catch (error) {
      const timedOut = limit.signal.aborted && !context.signal?.aborted;
      row = {
        sourceId: item.sourceId,
        status: timedOut ? "timed_out" : "error",
        outcome: "failed",
        textStatus: "not_extracted",
        attemptedLocations: 0,
        error: timedOut ? `still looking after ${PER_WORK_MS / 1000} s` : (error as Error).message,
      };
    }
    limit.stop();
    current.delete(item.sourceId);
    if (context.signal?.aborted && row.status === "error") {
      report();
      return;
    }
    result.attempted++;
    result.results.push(row);
    counts[row.outcome]++;
    context.onWork?.(row);
    if (row.status === "budget_exhausted" && spent >= total) result.budgetExhausted = true;
    if (row.status === "attached") result.stored++;
    else if (row.status === "not_found") result.notFound++;
    else result.errors++;
    // A work that spent its share stays in the queue for the next pass.
    if (row.status !== "budget_exhausted") result.remainingQueue--;
    report();
  };
  fill();
  while (running.size > 0) await Promise.race(running);
  if (failure !== undefined) throw failure;
  if (context.signal?.aborted) result.cancelled = true;
  return result;
}
