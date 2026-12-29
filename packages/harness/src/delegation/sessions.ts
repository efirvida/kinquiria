/**
 * Delegated tasks with tools: each one is a session of its own, inside this process, beside the agent's.
 *
 * It starts with its instructions, its brief and nothing of the conversation; it has the tools of its definition and
 * no way to more. It uses the models and keys that the host already holds in memory. When it ends, nothing happens
 * until somebody asks for its result: a task that ends never starts a call to a model.
 */

import { randomUUID } from "node:crypto";
import {
  problemLines,
  reportIn,
  SUBAGENT_REPORT_SCHEMAS,
  type ThinkingRaised,
  withFormat,
} from "@kinquiria/core";
import { isPlainObject } from "@kinquiria/core/guards";
import { toolResult } from "../tool-result.js";
import {
  type HelperEvent,
  type HelperHost,
  type HelperSession,
  type HelperTool,
  helperDefinition,
  refusal,
  type WorkEvent,
} from "./helpers.js";
import { failureWords, STOPPED, TASK_MS, TOO_LONG, UNFINISHED } from "./nested.js";
import { PANEL_MAX } from "./routes.js";
import {
  addedUsage,
  type LaunchRequest,
  type Problems,
  type RunResult,
  type SubagentRuntime,
  type TaskUsage,
  type UsedItem,
} from "./runtime.js";
import { raiseThinking } from "./thinking.js";
import { Turns, WorkClock } from "./turns.js";

const MAX_USED = 100;
/** The tools the runtime gives: how a helper works, not something it looked at. */
const OWN = new Set(["ask_about_task", "raise_thinking"]);
/** What a call looked at, by the names our tools give to it. */
function usedItem(tool: string, input: unknown, result: unknown): UsedItem {
  const args = isPlainObject(input) ? input : {};
  const details = isPlainObject(result) && isPlainObject(result.details) ? result.details : {};
  const item = [args.id, args.path, args.notebook, args.runId, args.sourceId, args.query].find(
    (value): value is string => typeof value === "string" && value !== "",
  );
  const revision = details.revision;
  return {
    tool,
    ...(item === undefined ? {} : { item: item.slice(0, 200) }),
    ...(typeof revision === "string" ? { revision } : {}),
  };
}

const instructionsOf = ({ posture }: LaunchRequest): string =>
  withFormat(helperDefinition(posture).instructions, SUBAGENT_REPORT_SCHEMAS[posture]);

/** From this part of its limit a task reads no more: the rest is for its answer. */
const ENOUGH = 0.75;
/** And at this many times its limit it is stopped: a last answer that goes a little over is worth more than none. */
const STOP = 1.5;
const ENOUGH_WORDS =
  "You have read as much as this task allows, and no other call will be answered. Give your report now with what you have, and say in it what is missing.";

/** Asked once to a task that passed its limit with nothing said: what it read is still in its session. */
const LAST_WORDS =
  "You have passed the limit of this task and your calls are over. Without any call, give your report now with what you have, and say in it what is missing.";

const stopAt = ({ tokenCap = Number.POSITIVE_INFINITY }: LaunchRequest): number => tokenCap * STOP;

/** A token of English or Spanish is some four characters; of data, fewer. */
const CHARS_IN_TOKEN = 3.5;
/** The characters of what a tool gave the model. */
const textSize = (result: unknown): number => {
  const parts = (result as { content?: unknown } | null | undefined)?.content;
  return Array.isArray(parts)
    ? parts.reduce((sum: number, part) => sum + String(part?.text ?? "").length, 0)
    : 0;
};

interface Question {
  readonly requestId: string;
  readonly question: string;
  answer(message: string): void;
}
interface Task {
  readonly runId: string;
  readonly request: LaunchRequest;
  readonly controller: AbortController;
  readonly questions: Question[];
  readonly raised: ThinkingRaised[];
  readonly used: UsedItem[];
  /** Told when there is a question to answer. */
  readonly asked: Set<() => void>;
  readonly inputs: Map<string, unknown>;
  session?: HelperSession;
  clock?: WorkClock;
  usage: TaskUsage;
  /** What counts against the cap: tokens read again from the provider's cache do not. */
  spent: number;
  /** What its tools have brought since the model last answered, in tokens, more or less: several calls come together. */
  brought: number;
  result: Promise<RunResult>;
}

export class SessionRuntime implements SubagentRuntime {
  private readonly tasks = new Map<string, Task>();

  constructor(
    private readonly host: Pick<HelperHost, "open">,
    private readonly options: {
      timeoutMs?: number;
      /** How long a wait lasts before it answers `pending`. */
      patienceMs?: number;
      turns?: Turns;
      announce?(event: WorkEvent): void;
    } = {},
  ) {
    this.turns = options.turns ?? new Turns(PANEL_MAX);
  }
  private readonly turns: Turns;

  async launch(request: LaunchRequest): Promise<{ runId: string }> {
    if (request.model === undefined)
      throw new Error("There is no model for this work: choose one in Settings.");
    const runId = `task-${randomUUID()}`;
    const task: Task = {
      runId,
      request,
      controller: new AbortController(),
      questions: [],
      raised: [],
      used: [],
      asked: new Set(),
      inputs: new Map(),
      usage: { tokens: 0 },
      spent: 0,
      brought: 0,
      result: undefined as never,
    };
    this.tasks.set(runId, task);
    // A provider may drop a caller's system prompt, so the first message says the instructions too.
    task.result = this.work(task, `${instructionsOf(request)}\n\n${request.brief}`);
    return { runId };
  }

  /** Sends one message, in the helper's own session, and takes its last answer. */
  private async work(task: Task, text: string): Promise<RunResult> {
    const { runId, controller, request } = task;
    const { signal } = controller;
    const cap = stopAt(request);
    const kept = () => ({
      usage: task.usage,
      ...(task.raised.length > 0 ? { thinkingRaised: [...task.raised] } : {}),
      ...(task.used.length > 0 ? { used: [...task.used] } : {}),
    });
    const failed = (reason: string): RunResult => {
      this.release(runId);
      return { status: "failed", runId, reason, ...kept() };
    };
    let late = false;
    await this.turns.take(signal);
    const halt = () => void task.session?.abort();
    try {
      if (signal.aborted) return failed(STOPPED);
      task.clock = new WorkClock(this.options.timeoutMs ?? TASK_MS, () => {
        late = true;
        halt();
      });
      signal.addEventListener("abort", halt, { once: true });
      task.session ??= await this.open(task);
      if (signal.aborted) return failed(STOPPED);
      if (late) return failed(TOO_LONG);
      let last = await task.session.prompt(text);
      const over = () => last.text === undefined && task.spent >= cap;
      // Its next answer passes the limit too, so there is one and no more.
      if (over() && !signal.aborted && !late) last = await task.session.prompt(LAST_WORDS);
      if (signal.aborted) return failed(STOPPED);
      // A report that was finished is kept, though it went over the limit: it is paid for.
      if (over())
        return failed(`It reached its limit of ${Math.round(cap)} tokens and was stopped.`);
      if (late) return failed(TOO_LONG);
      if (last.failure !== undefined) return failed(failureWords(last.failure));
      if (last.text === undefined) return failed(UNFINISHED);
      return { status: "completed", report: reportIn(last.text), ...kept() };
    } catch (error) {
      return failed(signal.aborted ? STOPPED : late ? TOO_LONG : (error as Error).message);
    } finally {
      signal.removeEventListener("abort", halt);
      task.clock?.stop();
      this.turns.leave();
    }
  }

  private open(task: Task): Promise<HelperSession> {
    const { request } = task;
    const definition = helperDefinition(request.posture);
    const own = [
      this.questionTool(task),
      ...(definition.tools.includes("raise_thinking") ? [this.thinkingTool(task)] : []),
    ];
    const tools = [...new Set([...definition.tools, ...own.map((tool) => tool.name)])];
    const refuse = refusal(tools, request.cwd);
    const enough = (request.tokenCap ?? Number.POSITIVE_INFINITY) * ENOUGH;
    return this.host.open({
      model: request.model as string,
      thinking: request.thinking,
      instructions: instructionsOf(request),
      cwd: request.cwd,
      tools,
      extensions: definition.extensions,
      own,
      refuse: (tool, input) =>
        refuse(tool, input) ?? (task.spent + task.brought >= enough ? ENOUGH_WORDS : undefined),
      on: (event) => this.heard(task, event),
    });
  }

  private heard(task: Task, event: HelperEvent): void {
    if (event.type === "waiting") {
      if (event.waiting) task.clock?.pause();
      else task.clock?.resume();
    } else if (event.type === "usage") {
      task.usage = addedUsage(task.usage, event);
      task.spent += event.tokens - event.cached;
      task.brought = 0;
      if (task.spent >= stopAt(task.request)) void task.session?.abort();
    } else if (OWN.has(event.name)) return;
    else if (event.type === "tool_start") task.inputs.set(event.id, event.input);
    else {
      const input = task.inputs.get(event.id);
      task.inputs.delete(event.id);
      task.brought += textSize(event.result) / CHARS_IN_TOKEN;
      const one = usedItem(event.name, input, event.result);
      if (!event.isError && task.used.length < MAX_USED) task.used.push(one);
      this.options.announce?.({
        type: "subagent_step",
        id: task.runId,
        ...one,
        input,
        isError: event.isError,
      });
    }
  }

  /** Asks who gave the task. The answer is text: it gives no tool and no permission. */
  private questionTool(task: Task): HelperTool {
    return {
      name: "ask_about_task",
      label: "Ask about the task",
      description:
        "Ask who gave you this task one short question, only when you cannot go on without the answer. The answer never gives you other tools or permissions.",
      parameters: {
        type: "object",
        properties: { question: { type: "string", minLength: 1, maxLength: 2000 } },
        required: ["question"],
        additionalProperties: false,
      },
      execute: async (_id, params: { question: string }) => {
        const { signal } = task.controller;
        signal.throwIfAborted();
        task.clock?.pause();
        try {
          const message = await new Promise<string>((resolve, reject) => {
            const stopped = () => reject(new Error(STOPPED));
            signal.addEventListener("abort", stopped, { once: true });
            task.questions.push({
              requestId: `question-${randomUUID()}`,
              question: params.question,
              answer: (text) => {
                signal.removeEventListener("abort", stopped);
                resolve(text);
              },
            });
            for (const tell of [...task.asked]) tell();
          });
          return toolResult({ answer: message });
        } finally {
          task.clock?.resume();
        }
      },
    };
  }

  private thinkingTool(task: Task): HelperTool {
    return {
      name: "raise_thinking",
      label: "Raise thinking",
      description:
        "Raise thinking within the configured ceiling; give a reason. Never lowers; it is recorded.",
      parameters: {
        type: "object",
        properties: {
          level: { type: "string", enum: ["low", "medium", "high"] },
          reason: { type: "string", minLength: 1, maxLength: 500 },
        },
        required: ["level", "reason"],
        additionalProperties: false,
      },
      execute: async (_id, params: Parameters<typeof raiseThinking>[1]) =>
        toolResult(
          raiseThinking(task.session as HelperSession, params, {
            ceiling: task.request.ceiling ?? "medium",
            record: (change) => task.raised.push(change),
          }),
        ),
    };
  }

  private find(runId: string): Task {
    const task = this.tasks.get(runId);
    if (task === undefined) throw new Error("unknown task");
    return task;
  }

  /** The end of a task, also when nobody waits for it. */
  ended(runId: string): Promise<RunResult> {
    return this.find(runId).result;
  }

  async wait(runId: string): Promise<RunResult> {
    const task = this.find(runId);
    const asking = (): RunResult | undefined => {
      const [first] = task.questions;
      return (
        first && {
          status: "question",
          runId,
          requestId: first.requestId,
          question: first.question,
        }
      );
    };
    const already = asking();
    if (already !== undefined) return already;
    let tell: () => void = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        task.result,
        new Promise<RunResult>((resolve) => {
          tell = () => resolve(asking() as RunResult);
          task.asked.add(tell);
          timer = setTimeout(
            () => resolve({ status: "pending", runId }),
            this.options.patienceMs ?? 120_000,
          );
        }),
      ]);
    } finally {
      task.asked.delete(tell);
      clearTimeout(timer);
    }
  }

  async reply(runId: string, requestId: string, message: string): Promise<unknown> {
    const { questions } = this.find(runId);
    const at = questions.findIndex((one) => one.requestId === requestId);
    if (at < 0) throw new Error("no question with this id is waiting for an answer");
    questions.splice(at, 1)[0]?.answer(message);
    return { status: "replied", runId, requestId };
  }

  stop(runId: string): void {
    const task = this.find(runId);
    task.controller.abort();
    task.questions.length = 0;
    this.release(runId);
  }

  /** In the same session, once: the helper still has what it read, and the cap goes on counting. */
  async repair(runId: string, problems: Problems): Promise<{ runId: string }> {
    const task = this.find(runId);
    if (task.controller.signal.aborted || task.session === undefined)
      throw new Error("the task has ended");
    task.result = this.work(
      task,
      `Your report did not follow the shape. What was wrong:\n${problemLines(problems)}\n\nReturn the whole report again, only as JSON.`,
    );
    return { runId };
  }

  release(runId: string): void {
    const task = this.find(runId);
    const { session } = task;
    delete task.session;
    void session?.dispose();
  }
}
