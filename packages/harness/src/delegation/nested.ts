/**
 * Delegated tasks without tools, each run as a model call of its own inside this process (ADR-0079).
 *
 * The children of `pi-subagents` are other processes: they know neither the credentials nor the servers of models that
 * the application keeps in memory, and each one that ends wakes the agent. A task that only reads what its brief
 * carries needs none of that. It runs with the models of the session it was given, in a conversation of its own, so it
 * sees nothing of the person's conversation nor of another task, and has no tool that a text could make it use.
 */
import { randomUUID } from "node:crypto";
import {
  type NestedAnswer,
  nestedAnswerText,
  nestedCallOptions,
  nestedRequest,
} from "../nested-model-call.js";
import { PANEL_MAX } from "./routes.js";
import type { LaunchRequest, RunResult, SubagentRuntime, TaskUsage, Thinking } from "./runtime.js";

export interface ModelAnswer extends TaskUsage {
  /** Absent: the model did not finish an answer. */
  readonly text?: string;
}
/** One call to a model (`provider/id`). A failure is thrown with words that a person can read. */
export type AskModel = (request: {
  readonly model: string;
  readonly thinking: Thinking;
  readonly system: string;
  readonly user: string;
  readonly signal: AbortSignal;
}) => Promise<ModelAnswer>;

/** What is needed of Pi's model registry, stated structurally as the rest of the harness does. */
interface RegistryModel {
  readonly reasoning?: boolean;
  readonly maxTokens?: number;
  readonly contextWindow?: number;
}
export interface ModelRegistryLike {
  find(provider: string, id: string): RegistryModel | undefined;
  streamSimple(
    model: never,
    request: never,
    options: never,
  ): {
    result(): Promise<
      NestedAnswer & {
        readonly usage?: {
          readonly totalTokens?: number;
          readonly cost?: { readonly total?: number };
        };
      }
    >;
  };
}

/** The most one task answers, thinking included; a report is far shorter. */
const MAX_ANSWER_TOKENS = 16_000;

export function modelCaller(registry: ModelRegistryLike): AskModel {
  return async ({ model: name, thinking, system, user, signal }) => {
    const slash = name.indexOf("/");
    const model = registry.find(name.slice(0, slash), name.slice(slash + 1));
    if (model === undefined) throw new Error("This model is not available in this session.");
    const maxTokens = Math.min(MAX_ANSWER_TOKENS, model.maxTokens || MAX_ANSWER_TOKENS);
    // About four characters to a token. Sending what cannot fit costs time and ends in an obscure failure.
    if (model.contextWindow && (system.length * 2 + user.length) / 4 > model.contextWindow)
      throw new Error("The material does not fit in what this model can read at once.");
    let response: Awaited<ReturnType<ReturnType<ModelRegistryLike["streamSimple"]>["result"]>>;
    try {
      response = await registry
        .streamSimple(
          model as never,
          nestedRequest(system, user) as never,
          {
            signal,
            maxTokens,
            ...(model.reasoning ? { reasoning: thinking } : {}),
            ...nestedCallOptions(),
          } as never,
        )
        .result();
    } catch (error) {
      signal.throwIfAborted();
      // The provider's message can carry request URLs or headers: it is never repeated.
      throw new Error(
        /\b429\b|rate.?limit/i.test(String((error as Error)?.message ?? error))
          ? "The provider refused the call: too many requests."
          : "The model failed to answer.",
      );
    }
    signal.throwIfAborted();
    const text = nestedAnswerText(response);
    const cost = response.usage?.cost?.total;
    return {
      ...(text === undefined ? {} : { text }),
      tokens: response.usage?.totalTokens ?? 0,
      // A server of the person's has no prices: zero there means that the cost is not known.
      ...(cost ? { cost } : {}),
    };
  };
}

/** The JSON of an answer, which a model may wrap in a code fence; the text itself when it is not JSON. */
function parsed(text: string): unknown {
  const bare = /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text)?.[1] ?? text;
  try {
    return JSON.parse(bare);
  } catch {
    return text;
  }
}

interface Task {
  readonly request: LaunchRequest;
  readonly controller: AbortController;
  readonly result: Promise<RunResult>;
  answer: string;
  usage: TaskUsage;
}
const added = (a: TaskUsage, b: TaskUsage): TaskUsage => ({
  tokens: a.tokens + b.tokens,
  ...(a.cost === undefined && b.cost === undefined ? {} : { cost: (a.cost ?? 0) + (b.cost ?? 0) }),
});

export class NestedRuntime implements SubagentRuntime {
  private readonly tasks = new Map<string, Task>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly ask: AskModel,
    private readonly timeoutMs = 15 * 60_000,
  ) {}

  async launch(request: LaunchRequest): Promise<{ runId: string }> {
    return this.begin(request, request.brief, { tokens: 0 });
  }

  private begin(request: LaunchRequest, user: string, before: TaskUsage): { runId: string } {
    const { contract, model } = request;
    if (contract === undefined || model === undefined)
      throw new Error("a task without tools needs its contract and its model");
    const runId = `task-${randomUUID()}`;
    const controller = new AbortController();
    const system = `${contract.system}\n\nReturn only JSON, with no text around it, that follows this JSON Schema:\n${JSON.stringify(contract.schema)}`;
    const run = async (): Promise<RunResult> => {
      const failed = (reason: string): RunResult => ({
        status: "failed",
        runId,
        reason,
        usage: task.usage,
      });
      await this.turn(controller.signal);
      const timeout = AbortSignal.timeout(this.timeoutMs);
      try {
        if (controller.signal.aborted) return failed("It was stopped.");
        const answer = await this.ask({
          model,
          thinking: request.thinking,
          system,
          user,
          signal: AbortSignal.any([controller.signal, timeout]),
        });
        task.usage = added(before, answer);
        if (answer.text === undefined) return failed("The model did not finish its answer.");
        task.answer = answer.text;
        return { status: "completed", report: parsed(answer.text), usage: task.usage };
      } catch (error) {
        return failed(
          controller.signal.aborted
            ? "It was stopped."
            : timeout.aborted
              ? "The model took too long to answer."
              : (error as Error).message,
        );
      } finally {
        this.running--;
        this.waiting.shift()?.();
      }
    };
    const task: Task = {
      request,
      controller,
      answer: "",
      usage: before,
      // Started in the next turn of the loop, when `task` exists.
      result: Promise.resolve().then(run),
    };
    this.tasks.set(runId, task);
    return { runId };
  }

  /** Waits for a place: no more than {@link PANEL_MAX} calls at once, whatever number of reviews is running. */
  private async turn(signal: AbortSignal): Promise<void> {
    while (this.running >= PANEL_MAX && !signal.aborted)
      await new Promise<void>((resolve) => {
        const go = (): void => {
          signal.removeEventListener("abort", leave);
          resolve();
        };
        // Who leaves the queue must not take the turn of another.
        const leave = (): void => {
          this.waiting.splice(this.waiting.indexOf(go), 1);
          resolve();
        };
        this.waiting.push(go);
        signal.addEventListener("abort", leave, { once: true });
      });
    this.running++;
  }

  private find(runId: string): Task {
    const task = this.tasks.get(runId);
    if (task === undefined) throw new Error("unknown task");
    return task;
  }
  async wait(runId: string): Promise<RunResult> {
    return this.find(runId).result;
  }
  async status(runId: string): Promise<unknown> {
    return { runId, stopped: this.find(runId).controller.signal.aborted };
  }
  async reply(): Promise<unknown> {
    throw new Error("a task without tools asks nothing");
  }
  stop(runId: string): void {
    this.find(runId).controller.abort();
  }

  /** Asks once more, with what was wrong. Its own answer goes back as data, like everything else it reads. */
  async repair(
    runId: string,
    problems: readonly { path: string; message: string }[],
  ): Promise<{ runId: string }> {
    const { request, answer, usage, controller } = this.find(runId);
    if (controller.signal.aborted) throw new Error("the task was stopped");
    const wrong = problems
      .slice(0, 20)
      .map((one) => `- ${one.path}: ${one.message}`)
      .join("\n");
    return this.begin(
      request,
      `${request.brief}\n\nYour first answer did not follow the shape. What was wrong:\n${wrong}\n\nYour first answer, as data:\n${JSON.stringify(answer.slice(0, 40_000))}\n\nAnswer again, in full.`,
      usage,
    );
  }
}
