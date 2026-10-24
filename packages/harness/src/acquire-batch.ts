import { budgeted } from "@gentle-science/discovery";
import { acquisitionState, describeSource } from "@gentle-science/library";
import {
  type AcquireContext,
  type AcquireResult,
  acquireSourceCore,
  acquisitionHttp,
  acquisitionLibrary,
} from "./acquire-tools.js";

export interface PlanAcquisitionRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly sourceIds?: readonly string[];
  readonly includeUnknown?: boolean;
  readonly retryAfterDays?: number;
  readonly limit?: number;
}
export interface RunAcquisitionRequest extends PlanAcquisitionRequest {
  readonly requestBudget: number;
  readonly maxSources: number;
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
  results: {
    sourceId: string;
    status: AcquireResult["status"];
    textStatus: AcquireResult["text"]["status"];
    attemptedLocations: number;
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
  integer(limit, "limit", 1, 200);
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

/** One bounded, sequential pass, with a single HTTP budget for every source. */
export async function runAcquisition(
  request: RunAcquisitionRequest,
  context: AcquireContext,
): Promise<BatchAcquisitionResult> {
  integer(request.requestBudget, "requestBudget", 1, 300);
  integer(request.maxSources, "maxSources", 1, 100);
  const plan = await planAcquisition(request, context);
  const http = budgeted(acquisitionHttp(context), request.requestBudget);
  const result: BatchAcquisitionResult = {
    attempted: 0,
    stored: 0,
    notFound: 0,
    errors: 0,
    budgetExhausted: false,
    remainingQueue: plan.queue.length + plan.omitted,
    results: [],
  };
  for (const item of plan.queue.slice(0, request.maxSources)) {
    const acquired = await acquireSourceCore(
      { ...request, sourceId: item.sourceId },
      { ...context, http },
    );
    result.attempted++;
    result.results.push({
      sourceId: item.sourceId,
      status: acquired.status,
      textStatus: acquired.text.status,
      attemptedLocations: acquired.attempts.length,
    });
    if (acquired.status === "attached") result.stored++;
    else if (acquired.status === "not_found") result.notFound++;
    else if (acquired.status === "rejected") result.errors++;
    else {
      result.budgetExhausted = true;
      break;
    }
    result.remainingQueue--;
  }
  return result;
}
