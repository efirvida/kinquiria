/**
 * The tools of the application's agent, for an agent that is not of the application (ADR-0083). The same definitions register
 * here, with the same checks around each call, so there is one tool of each kind and not a second one.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type MessageSchema, messageProblems } from "@kinquiria/core";

interface Answer {
  readonly content: readonly { readonly type: string; readonly text?: string }[];
  readonly details?: unknown;
}
export interface HostedTool {
  readonly name: string;
  readonly label?: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly annotations?: { readonly readOnlyHint?: boolean };
  execute(
    id: string,
    params: Record<string, unknown>,
    signal: AbortSignal | undefined,
    onUpdate: undefined,
    context: HostContext,
  ): Promise<Answer>;
}
/** What a tool may ask of its session: where it is, and the person when there is one. */
export interface HostContext {
  readonly cwd: string;
  readonly hasUI: boolean;
  readonly ui: { confirm(title: string, message: string, options?: unknown): Promise<unknown> };
}
type Hook = (event: Record<string, unknown>, context: HostContext) => unknown;
export type ToolExtension = (pi: never) => unknown;

/** The extensions of this package that a session of the agent loads. */
export async function packageExtensions(): Promise<ToolExtension[]> {
  const root = join(import.meta.dirname, "..");
  const { pi } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    pi: { extensions: string[] };
  };
  return Promise.all(
    pi.extensions.map(
      async (file) =>
        ((await import(pathToFileURL(join(root, file)).href)) as { default: ToolExtension })
          .default,
    ),
  );
}

/** A session with nobody's model in it: the extensions register their tools, and each call goes through their checks. */
export async function createToolHost(extensions: readonly ToolExtension[]) {
  const tools = new Map<string, HostedTool>();
  const before: Hook[] = [];
  const after: Hook[] = [];
  const known: Readonly<Record<string, unknown>> = {
    registerTool: (tool: HostedTool) => void tools.set(tool.name, tool),
    on(event: string, hook: Hook) {
      if (event === "tool_call") before.push(hook);
      if (event === "tool_result") after.push(hook);
    },
    getActiveTools: () => [],
    getAllTools: () => [...tools.values()],
  };
  // What else a session offers (commands, messages, the prompt) has no use here.
  const pi = new Proxy(known, { get: (target, name: string) => target[name] ?? (() => undefined) });
  for (const extension of extensions) await extension(pi as never);

  return {
    tools: (): readonly HostedTool[] => [...tools.values()],
    /** Throws, with a sentence that says what to do, as the tool does for the agent of the application. */
    async call(
      name: string,
      given: Readonly<Record<string, unknown>>,
      context: HostContext,
      { id, signal }: { readonly id: string; readonly signal?: AbortSignal },
    ): Promise<Answer> {
      const tool = tools.get(name);
      if (tool === undefined) throw new Error(`there is no tool ${name}`);
      const wrong = messageProblems(tool.parameters as MessageSchema, given);
      if (wrong.length > 0)
        throw new Error(wrong.map(({ path, message }) => `${path} ${message}`).join("; "));
      const input = structuredClone(given) as Record<string, unknown>;
      const call = { toolName: name, toolCallId: id, input };
      for (const hook of before) {
        const said = (await hook(call, context)) as { block?: true; reason?: string } | undefined;
        if (said?.block) throw new Error(said.reason ?? "this call is not allowed");
      }
      let answer = await tool.execute(id, input, signal, undefined, context);
      for (const hook of after) {
        const said = (await hook({ ...call, ...answer, isError: false }, context)) as
          | Partial<Answer>
          | undefined;
        if (said !== undefined) answer = { ...answer, ...said };
      }
      return answer;
    },
  };
}
export type ToolHost = Awaited<ReturnType<typeof createToolHost>>;
