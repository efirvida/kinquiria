/**
 * Delegated tasks without tools, each run as a model call of its own inside this process (ADR-0079).
 *
 * It runs with the models of the session it was given, in a conversation of its own, so it sees nothing of the
 * person's conversation nor of another task, and has no tool that a text could make it use. Tasks with tools are in
 * `sessions.ts`.
 */
import { randomUUID } from "node:crypto";
import {
  type NestedAnswer,
  type NestedPicture,
  nestedAnswerText,
  nestedCallOptions,
  nestedRequest,
} from "../nested-model-call.js";
import { PANEL_MAX } from "./routes.js";
import {
  addedUsage,
  type LaunchRequest,
  type Problems,
  type RunResult,
  type SubagentRuntime,
  type TaskUsage,
  type Thinking,
} from "./runtime.js";
import { Turns } from "./turns.js";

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
  readonly picture?: NestedPicture;
  readonly signal: AbortSignal;
}) => Promise<ModelAnswer>;

/** What is needed of Pi's model registry, stated structurally as the rest of the harness does. */
interface RegistryModel {
  readonly reasoning?: boolean;
  readonly maxTokens?: number;
  readonly contextWindow?: number;
  /** What it takes: "text", and "image" when it can see. */
  readonly input?: readonly string[];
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

/** Why a call failed, in words for a person. The provider's message can carry URLs or headers: it is never repeated. */
export const failureWords = (message: string): string =>
  /\b429\b|rate.?limit/i.test(message)
    ? "The provider refused the call: too many requests."
    : "The model failed to answer.";

export function modelCaller(registry: ModelRegistryLike): AskModel {
  return async ({ model: name, thinking, system, user, picture, signal }) => {
    const slash = name.indexOf("/");
    const model = registry.find(name.slice(0, slash), name.slice(slash + 1));
    if (model === undefined) throw new Error("This model is not available in this session.");
    // Pi leaves the picture out for such a model, and it would answer about nothing.
    if (picture !== undefined && !model.input?.includes("image"))
      throw new Error("This model cannot see pictures. Choose one that can in Settings.");
    const maxTokens = Math.min(MAX_ANSWER_TOKENS, model.maxTokens || MAX_ANSWER_TOKENS);
    // About four characters to a token. Sending what cannot fit costs time and ends in an obscure failure.
    if (model.contextWindow && (system.length * 2 + user.length) / 4 > model.contextWindow)
      throw new Error("The material does not fit in what this model can read at once.");
    let response: Awaited<ReturnType<ReturnType<ModelRegistryLike["streamSimple"]>["result"]>>;
    try {
      response = await registry
        .streamSimple(
          model as never,
          nestedRequest(system, user, Date.now(), picture) as never,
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
      throw new Error(failureWords(String((error as Error)?.message ?? error)));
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

/** What a task is told: its instruction, and the shape of the only thing it returns. */
export const taskSystem = (instruction: string, schema: unknown): string =>
  `${instruction}\n\nReturn only JSON, with no text around it, that follows this JSON Schema:\n${JSON.stringify(schema)}`;
export const problemLines = (problems: Problems): string =>
  problems
    .slice(0, 20)
    .map((one) => `- ${one.path}: ${one.message}`)
    .join("\n");
export const STOPPED = "It was stopped.";
export const TOO_LONG = "The model took too long to answer.";
export const UNFINISHED = "The model did not finish its answer.";
/** How long one task may work. */
export const TASK_MS = 15 * 60_000;

/** The JSON of an answer, which a model may wrap in a code fence; the text itself when it is not JSON. */
export function parsed(text: string): unknown {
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

export class NestedRuntime implements SubagentRuntime {
  private readonly tasks = new Map<string, Task>();

  /** `turns`: no more than its places at once, whatever number of reviews is running. */
  constructor(
    private readonly ask: AskModel,
    private readonly timeoutMs = TASK_MS,
    private readonly turns = new Turns(PANEL_MAX),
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
    const system = taskSystem(contract.system, contract.schema);
    const run = async (): Promise<RunResult> => {
      const failed = (reason: string): RunResult => ({
        status: "failed",
        runId,
        reason,
        usage: task.usage,
      });
      await this.turns.take(controller.signal);
      const timeout = AbortSignal.timeout(this.timeoutMs);
      try {
        if (controller.signal.aborted) return failed(STOPPED);
        const answer = await this.ask({
          model,
          thinking: request.thinking,
          system,
          user,
          signal: AbortSignal.any([controller.signal, timeout]),
        });
        task.usage = addedUsage(before, answer);
        if (answer.text === undefined) return failed(UNFINISHED);
        task.answer = answer.text;
        return { status: "completed", report: parsed(answer.text), usage: task.usage };
      } catch (error) {
        return failed(
          controller.signal.aborted
            ? STOPPED
            : timeout.aborted
              ? TOO_LONG
              : (error as Error).message,
        );
      } finally {
        this.turns.leave();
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

  private find(runId: string): Task {
    const task = this.tasks.get(runId);
    if (task === undefined) throw new Error("unknown task");
    return task;
  }
  async wait(runId: string): Promise<RunResult> {
    return this.find(runId).result;
  }
  async reply(): Promise<unknown> {
    throw new Error("a task without tools asks nothing");
  }
  stop(runId: string): void {
    this.find(runId).controller.abort();
  }

  /** Asks once more, with what was wrong. Its own answer goes back as data, like everything else it reads. */
  async repair(runId: string, problems: Problems): Promise<{ runId: string }> {
    const { request, answer, usage, controller } = this.find(runId);
    if (controller.signal.aborted) throw new Error("the task was stopped");
    return this.begin(
      request,
      `${request.brief}\n\nYour first answer did not follow the shape. What was wrong:\n${problemLines(problems)}\n\nYour first answer, as data:\n${JSON.stringify(answer.slice(0, 40_000))}\n\nAnswer again, in full.`,
      usage,
    );
  }
}
