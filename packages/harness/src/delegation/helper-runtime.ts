import type { HelperHost, WorkEvent } from "./helpers.js";
import { type AskModel, NestedRuntime } from "./nested.js";
import { KIND_OF, PANEL_MAX } from "./routes.js";
import type { LaunchRequest, Problems, RunResult, SubagentRuntime } from "./runtime.js";
import { SessionRuntime } from "./sessions.js";
import { Turns } from "./turns.js";

/**
 * The tasks that one conversation hands over: with tools, a session of their own; without them, a call. They share
 * the places, are stopped together, and tell the trace what kind of work begins and how it ends.
 */
export class HelperRuntime implements SubagentRuntime {
  private readonly sessions: SessionRuntime;
  private readonly calls: NestedRuntime;
  /** Every task by its id, with the id the trace knows it by: a repaired one goes on being the same work. */
  private readonly tasks = new Map<
    string,
    { of: SubagentRuntime; shown: string; request: LaunchRequest }
  >();

  /** The tasks that are at work now. */
  private readonly atWork = new Set<string>();

  constructor(
    host: Pick<HelperHost, "open">,
    ask: AskModel,
    private readonly announce: (event: WorkEvent) => void,
    options: { timeoutMs?: number; patienceMs?: number } = {},
  ) {
    const turns = new Turns(PANEL_MAX);
    this.sessions = new SessionRuntime(host, { ...options, turns, announce });
    this.calls = new NestedRuntime(ask, options.timeoutMs, turns);
  }

  async launch(request: LaunchRequest): Promise<{ runId: string }> {
    const of = request.contract === undefined ? this.sessions : this.calls;
    const run = await of.launch(request);
    this.follow(run.runId, { of, shown: run.runId, request });
    return run;
  }

  private follow(
    runId: string,
    task: { of: SubagentRuntime; shown: string; request: LaunchRequest },
  ): void {
    const { of, shown, request } = task;
    this.tasks.set(runId, task);
    this.atWork.add(runId);
    this.announce({ type: "subagent_start", id: shown, work: KIND_OF[request.posture] });
    const end = of === this.sessions ? this.sessions.ended(runId) : of.wait(runId);
    void end.then((result: RunResult) => {
      this.atWork.delete(runId);
      const reason =
        result.status === "failed"
          ? result.reason
          : result.status === "completed" && request.validate?.(result.report).length
            ? "Its report did not have the expected form."
            : undefined;
      this.announce({
        type: "subagent_end",
        id: shown,
        isError: reason !== undefined,
        ...(reason === undefined ? {} : { reason }),
        ...result.usage,
      });
    });
  }

  private find(runId: string) {
    const task = this.tasks.get(runId);
    if (task === undefined) throw new Error("unknown task");
    return task;
  }
  async wait(runId: string): Promise<RunResult> {
    return this.find(runId).of.wait(runId);
  }
  async reply(runId: string, requestId: string, message: string): Promise<unknown> {
    return this.find(runId).of.reply(runId, requestId, message);
  }
  stop(runId: string): void {
    this.find(runId).of.stop?.(runId);
  }
  /** Whether some task has not ended: the agent will be asked again, for its result. */
  get busy(): boolean {
    return this.atWork.size > 0;
  }

  stopAll(): void {
    for (const runId of this.tasks.keys()) this.stop(runId);
  }
  async repair(runId: string, problems: Problems): Promise<{ runId: string }> {
    const task = this.find(runId);
    if (task.of.repair === undefined) throw new Error("this task cannot be repaired");
    const run = await task.of.repair(runId, problems);
    this.follow(run.runId, task);
    return run;
  }
  release(runId: string): void {
    this.find(runId).of.release?.(runId);
  }
}
