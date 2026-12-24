/**
 * What a helper is (`agents/<posture>.md`) and what the host gives to open one.
 *
 * The host is the application's driver: it holds the models, the keys and the person's dialogs of the session, in
 * memory, and offers to open more sessions beside it through the events of that session. Pi alone offers nothing.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isInsideFolder, PATH_TOOLS } from "../application-folder-guard.js";
import type { ModelAnswer } from "./nested.js";
import type { Posture, TaskUsage, Thinking } from "./runtime.js";

const AGENTS = fileURLToPath(new URL("../../agents/", import.meta.url));
/** The file tools never reach the application's own folder, whoever calls them (ADR-0067). */
const ALWAYS = fileURLToPath(new URL("../../extensions/application-folder.js", import.meta.url));

export interface HelperDefinition {
  readonly instructions: string;
  /** The complete list of its tools. */
  readonly tools: readonly string[];
  /** Files of this package, and `application:<name>` for the tools that only the application has. */
  readonly extensions: readonly string[];
}
const listed = (value: string | undefined): string[] =>
  (value ?? "")
    .split(",")
    .map((one) => one.trim())
    .filter((one) => one !== "");

export function helperDefinition(posture: Posture): HelperDefinition {
  const text = readFileSync(`${AGENTS}${posture}.md`, "utf8");
  const [, front = "", body = ""] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
  const field = (name: string) => new RegExp(`^${name}:(.*)$`, "m").exec(front)?.[1];
  return {
    instructions: body.trim(),
    tools: listed(field("tools")),
    extensions: [
      ALWAYS,
      ...listed(field("extensions")).map((one) =>
        one.startsWith("application:") ? one : resolve(AGENTS, one),
      ),
    ],
  };
}

/** A tool that the runtime gives to one helper: it belongs to that helper's task and to nobody else. */
export interface HelperTool {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  execute(
    id: string,
    params: never,
    signal?: AbortSignal,
  ): Promise<{ content: { type: "text"; text: string }[]; details: unknown }>;
}
export type HelperEvent =
  | {
      readonly type: "tool_start";
      readonly id: string;
      readonly name: string;
      readonly input: unknown;
    }
  | {
      readonly type: "tool_end";
      readonly id: string;
      readonly name: string;
      readonly result: unknown;
      readonly isError: boolean;
    }
  /** One answer of the model. `cached` tokens were read again from the provider's cache. */
  | ({ readonly type: "usage"; readonly cached: number } & TaskUsage)
  /** The person is being asked something by one of its tools, or has answered. */
  | { readonly type: "waiting"; readonly waiting: boolean };

export interface OpenHelperRequest {
  /** `provider/id` */
  readonly model: string;
  readonly thinking: Thinking;
  readonly instructions: string;
  readonly cwd: string;
  /** The complete list; nothing outside it exists for the helper, whatever an extension registers. */
  readonly tools: readonly string[];
  readonly extensions: readonly string[];
  readonly own: readonly HelperTool[];
  /** Asked before each call: the reason to refuse it. */
  refuse(tool: string, input: Readonly<Record<string, unknown>>): string | undefined;
  on(event: HelperEvent): void;
}
export interface HelperSession {
  /** One message and the work it starts, to its last answer. `failure`: the provider's message, never to be shown. */
  prompt(text: string): Promise<Pick<ModelAnswer, "text"> & { failure?: string }>;
  thinking(): string;
  setThinking(level: Thinking): void;
  abort(): Promise<void>;
  dispose(): Promise<void>;
}
export interface HelperHost {
  open(request: OpenHelperRequest): Promise<HelperSession>;
  /** The person stopped the agent, or the session closes. */
  onStop(listener: () => void): void;
  announce(event: WorkEvent): void;
}

/** What the trace is told of a task: the kind of work, never who does it. */
export type WorkEvent =
  | { readonly type: "subagent_start"; readonly id: string; readonly work: string }
  | {
      readonly type: "subagent_step";
      readonly id: string;
      readonly tool: string;
      readonly input: unknown;
      readonly isError: boolean;
      readonly item?: string;
      readonly revision?: string;
    }
  | {
      readonly type: "subagent_end";
      readonly id: string;
      readonly isError: boolean;
      readonly reason?: string;
      readonly tokens?: number;
      readonly cost?: number;
    };

const HELPER_HOST = "kinquiria:helpers";
interface Events {
  emit(name: string, value: unknown): void;
}
/** The host of this session, which answers at once when there is one. */
export function helperHost(events: Events): HelperHost | undefined {
  let host: HelperHost | undefined;
  events.emit(HELPER_HOST, (offered: HelperHost) => {
    host = offered;
  });
  return host;
}

/** A provider bridge may prefix the names of the tools it was given. */
const canonical = (name: string): string => name.replace(/^mcp__custom-tools__/, "");

/**
 * The limits of a helper's calls, over the list of its tools: a file or a project outside the one it works in is
 * refused. What a text asks for changes nothing here.
 */
export function refusal(
  tools: readonly string[],
  cwd: string,
): (tool: string, input: Readonly<Record<string, unknown>>) => string | undefined {
  const allowed = new Set(tools);
  return (called, input) => {
    const tool = canonical(called);
    if (!allowed.has(tool)) return "This tool is not part of this task.";
    const places = [
      ...(PATH_TOOLS.has(tool) && typeof input.path === "string" ? [input.path] : []),
      ...(typeof input.workspace === "string" ? [input.workspace] : []),
    ];
    return places.every((place) => isInsideFolder(cwd, place))
      ? undefined
      : "This is outside the project. The task works only inside it.";
  };
}
