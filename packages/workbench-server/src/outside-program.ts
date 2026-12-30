/**
 * What `kinquiria mcp <folder>` does (ADR-0083): it passes the lines of another program to whoever answers for the project. That is
 * the application when it has the project open, and the person sees the work there; if not, a server with nobody in front, which
 * gives its place to the application as soon as this opens.
 */
import { readFileSync } from "node:fs";
import { createMcpPeer } from "./mcp.js";
import { type Line, reachDoor, type Serve } from "./outside-door.js";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };
/** Who answers, as the other program is told. */
export const OURSELVES = { name: "kinquiria", title: "Kinquiria", version };

/** How long the server with nobody in front waits for the next call before it closes. */
const IDLE_MS = 5 * 60_000;

export function createOutsideProgram(options: {
  readonly configDir: string;
  readonly projectDir: string;
  /** Writes one line to the other program. */
  readonly say: (line: string) => void;
  /** Opens the project with nobody in front. */
  readonly open: () => Promise<{ readonly outside: Serve; close(): Promise<void> }>;
  readonly idleMs?: number;
}) {
  let client: string | undefined;
  /** The application, or our own server: one at a time. */
  let app: Line | undefined;
  let own: { readonly peer: ReturnType<Serve>; close(): Promise<void> } | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  /** What was asked and has no answer yet. */
  const asked = new Set<string | number>();
  let turn: Promise<void> = Promise.resolve();

  const hear = (line: string): void => {
    const { id, method } = messageOf(line);
    if (method === undefined && id !== undefined) asked.delete(id);
    options.say(line);
  };
  /** Who was answering is gone: what waited for it is told so, and can be asked again. */
  const lost = (): void => {
    app = undefined;
    for (const id of asked)
      options.say(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: -32603, message: "Kinquiria was closed. Call again." },
        }),
      );
    asked.clear();
  };
  const closeOwn = async (): Promise<void> => {
    clearTimeout(idle);
    const mine = own;
    own = undefined;
    mine?.peer.close();
    await mine?.close();
  };
  const rest = (): void => {
    clearTimeout(idle);
    if (own === undefined) return;
    idle = setTimeout(() => {
      turn = turn.then(() => (asked.size === 0 ? closeOwn() : rest()));
    }, options.idleMs ?? IDLE_MS);
    idle.unref();
  };

  async function answering(): Promise<{ take(line: string): void }> {
    // A call that our server is answering ends there.
    if (app === undefined && (own === undefined || asked.size === 0)) {
      app = await reachDoor({
        configDir: options.configDir,
        projectDir: options.projectDir,
        client,
        line: hear,
        closed: lost,
      });
      if (app !== undefined) await closeOwn();
    }
    if (app !== undefined) {
      const { send } = app;
      return { take: send };
    }
    if (own === undefined) {
      const server = await options.open();
      own = { peer: server.outside(hear, client), close: () => server.close() };
    }
    const { peer } = own;
    return { take: (line) => peer.receive(line) };
  }

  return {
    /** One line of the other program. They are taken in order. */
    receive(line: string): Promise<void> {
      turn = turn.then(async () => {
        const { id, method, params } = messageOf(line);
        try {
          const { take } = await answering();
          // Its name is told again to whoever answers next, which did not hear the beginning.
          client = params?.clientInfo?.name ?? client;
          if (id !== undefined && method !== undefined) asked.add(id);
          take(line);
        } catch (error) {
          // A program shows its person only that the server failed. It is answered, with nothing to use and the reason.
          const why = `The project could not be opened, so nothing of it can be used. Tell the person why, and that they can open it in Kinquiria: ${error instanceof Error ? error.message : String(error)}`;
          asked.delete(id ?? "");
          createMcpPeer(
            {
              info: OURSELVES,
              instructions: () => why,
              tools: async () => [],
              prompts: () => [],
              call: async () => ({ content: [{ type: "text", text: why }], isError: true }),
            },
            (message) => options.say(JSON.stringify(message)),
            client,
          ).receive(line);
        }
        rest();
      });
      return turn;
    },
    async close(): Promise<void> {
      await turn;
      app?.close();
      await closeOwn();
    },
  };
}

interface Said {
  readonly id?: string | number;
  readonly method?: string;
  readonly params?: { readonly clientInfo?: { readonly name?: string } };
}
function messageOf(line: string): Said {
  try {
    return (JSON.parse(line) ?? {}) as Said;
  } catch {
    // Whoever answers says what is wrong with it.
    return {};
  }
}
