/**
 * One program that speaks the Model Context Protocol, from the side of who calls it (ADR-0116): started on this computer, or
 * reached at an address. The official library speaks the protocol, in its present version and in those before; here is what
 * the application asks of it, and its failures in words that a person can act on.
 */
import { homedir } from "node:os";
import {
  type CallToolResult,
  Client,
  type OAuthClientProvider,
  OAuthError,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { ConnectorTarget } from "./connector-target.js";
import { MethodError, refusal } from "./errors.js";

/** A program that a package manager brings the first time takes a while to begin. */
const START_MS = 120_000;
const CALL_MS = 5 * 60_000;
/** One that does not know the present version of the protocol may be silent when it is asked. */
const PROBE_MS = 8_000;
const MOST_TOOLS = 200;
const MOST_ABOUT = 1_500;

export interface OfferedTool {
  readonly name: string;
  readonly about: string;
  readonly takes: Readonly<Record<string, unknown>>;
}
export interface Answer {
  readonly text: string;
  readonly notShown: readonly string[];
}
export interface Connection {
  readonly tools: readonly OfferedTool[];
  call(
    tool: string,
    given: Readonly<Record<string, unknown>>,
    signal?: AbortSignal,
  ): Promise<Answer>;
  close(): Promise<void>;
}
export interface Access {
  readonly key?: string;
  readonly variables?: Readonly<Record<string, string>>;
  /** The account of the person there. */
  readonly account?: OAuthClientProvider;
}

/** It asks the person to sign in. */
export class NeedsSignIn extends Error {}

const silentLog = { debug() {}, info() {}, warn() {}, error() {} };

/** A program may repeat what it was started with, in an answer or in a failure: no key of the person goes on. */
async function hiding({ key, variables = {}, account }: Access): Promise<(text: string) => string> {
  const tokens = await account?.tokens();
  const hidden = [
    key,
    ...Object.values(variables),
    tokens?.access_token,
    tokens?.refresh_token,
  ].filter((one) => one !== undefined && one.length >= 8) as string[];
  return (text) => hidden.reduce((left, secret) => left.replaceAll(secret, "…"), text);
}

/** The transport of an address: the one that began the sign-in is the one that ends it. */
export const webTransport = (url: URL, { key, account }: Access): StreamableHTTPClientTransport =>
  new StreamableHTTPClientTransport(url, {
    ...(key !== undefined
      ? { authProvider: { token: async () => key } }
      : account === undefined
        ? {}
        : { authProvider: account }),
  });

/** It does not know who asks. */
const unknown = (error: unknown): boolean =>
  error instanceof UnauthorizedError ||
  // What it gave is not renewed any more: the person took it back, or it is too old.
  error instanceof OAuthError ||
  (error instanceof SdkHttpError && error.status === 401);

/** Why it did not answer, for the person. */
function inWords(error: unknown, target: ConnectorTarget, said: string, hasKey: boolean): Error {
  if (error instanceof MethodError) return error;
  const code = (error as { code?: unknown } | null)?.code;
  if (target.where === "here") {
    if (code === "ENOENT")
      return refusal("rejected", "The program {command} is not on this computer.", {
        command: target.command,
      });
    if (code === "EACCES")
      return refusal(
        "rejected",
        "The program {command} cannot be run: this computer does not allow it.",
        {
          command: target.command,
        },
      );
    // The last thing it wrote is what tells what is missing.
    const last = said.trim().split("\n").at(-1)?.trim().slice(0, 300) ?? "";
    if (last !== "")
      return refusal("rejected", "The program ended or did not answer. It said: {last}", { last });
    return refusal(
      "rejected",
      "The program ended or did not answer. It has to be one that speaks MCP over its input and output.",
    );
  }
  const status = error instanceof SdkHttpError ? error.status : undefined;
  if (unknown(error) || status === 403)
    return hasKey
      ? refusal("rejected", "{site} did not accept the key.", { site: target.url.host })
      : refusal("rejected", "{site} does not let you in.", { site: target.url.host });
  if (status === 404 || status === 405)
    return refusal("rejected", "{site} answers, but there is no connector at that address.", {
      site: target.url.host,
    });
  return refusal(
    "rejected",
    "{site} does not answer as a connector. Check the address and the network.",
    {
      site: target.url.host,
    },
  );
}

function answerOf({ content, structuredContent }: CallToolResult): Answer {
  const text: string[] = [];
  const notShown: string[] = [];
  for (const part of content ?? []) {
    if (part.type === "text") text.push(part.text);
    else if (part.type === "resource" && "text" in part.resource) text.push(part.resource.text);
    else if (part.type === "resource_link") text.push(`${part.title ?? part.name}: ${part.uri}`);
    else
      notShown.push(
        part.type === "resource" ? part.resource.uri : `${part.type} (${part.mimeType})`,
      );
  }
  // The same data come as text too, but not from every program.
  if (text.length === 0 && structuredContent !== undefined)
    text.push(JSON.stringify(structuredContent));
  return { text: text.join("\n\n"), notShown };
}

/** What was asked for, or a failure as soon as nobody waits for it. */
export async function unlessOver<T>(work: Promise<T>, over: AbortSignal | undefined): Promise<T> {
  if (over === undefined) return work;
  let stop: () => void = () => undefined;
  const stopped = new Promise<never>((_, reject) => {
    stop = () => reject(over.reason);
    if (over.aborted) stop();
    else over.addEventListener("abort", stop, { once: true });
  });
  // Whichever of them comes second has nobody to tell.
  work.catch(() => undefined);
  return Promise.race([work, stopped]).finally(() => over.removeEventListener("abort", stop));
}

export async function connect(
  target: ConnectorTarget,
  access: Access,
  version: string,
  gone: () => void = () => undefined,
  /** Nobody waits for it any more: it is not started, or ended while it begins. */
  over?: AbortSignal,
): Promise<Connection> {
  let said = "";
  const transport =
    target.where === "web"
      ? webTransport(target.url, access)
      : new StdioClientTransport({
          command: target.command,
          args: [...target.args],
          // Its own variables and those that every program needs: no key that this application may have in its own.
          env: { ...getDefaultEnvironment(), ...access.variables },
          // A folder of a project may bring settings for the programs that start in it.
          cwd: homedir(),
          stderr: "pipe",
        });
  if (transport instanceof StdioClientTransport)
    transport.stderr?.on("data", (chunk: Buffer) => {
      said = `${said}${chunk.toString("utf8")}`.slice(-4_000);
    });
  const client = new Client(
    { name: "kinquiria", version },
    { versionNegotiation: { mode: "auto", probe: { timeoutMs: PROBE_MS } }, logger: silentLog },
  );
  const failed = async (error: unknown): Promise<Error> =>
    unknown(error) && access.key === undefined
      ? new NeedsSignIn()
      : inWords(error, target, (await hiding(access))(said), access.key !== undefined);
  const begin = async () => {
    await client.connect(transport, { timeout: START_MS });
    return client.listTools(undefined, { timeout: START_MS });
  };
  try {
    const { tools } = await unlessOver(begin(), over);
    client.onclose = gone;
    return {
      tools: tools.slice(0, MOST_TOOLS).map(({ name, title, description = "", inputSchema }) => ({
        name,
        about: (description || title || "").trim().slice(0, MOST_ABOUT),
        takes: inputSchema,
      })),
      async call(name, given, signal) {
        let result: CallToolResult;
        try {
          result = await client.callTool(
            { name, arguments: { ...given } },
            {
              timeout: CALL_MS,
              // It says how it goes only to who listens, and then it has all the time it needs.
              onprogress: () => undefined,
              resetTimeoutOnProgress: true,
              ...(signal === undefined ? {} : { signal }),
            },
          );
        } catch (error) {
          signal?.throwIfAborted();
          const lost =
            error instanceof SdkError &&
            [SdkErrorCode.ConnectionClosed, SdkErrorCode.NotConnected].includes(error.code);
          if (unknown(error) || error instanceof SdkHttpError || lost) throw await failed(error);
          // What it says of what was sent is for who sent it.
          const why = error instanceof Error ? error.message : String(error);
          throw new Error((await hiding(access))(why));
        }
        const hide = await hiding(access);
        const answer = answerOf(result);
        const text = hide(answer.text);
        if (result.isError === true)
          throw new Error(text.slice(0, 4_000) || "The tool failed and did not say why.");
        return { text, notShown: answer.notShown.map(hide) };
      },
      close: () => client.close(),
    };
  } catch (error) {
    await client.close().catch(() => undefined);
    await transport.close().catch(() => undefined);
    throw await failed(error);
  }
}
