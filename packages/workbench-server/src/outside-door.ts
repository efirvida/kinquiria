/**
 * Where the open application is found by `kinquiria mcp` (ADR-0083): a socket of this computer in a folder of the person, and a
 * file only they can read that says which one and the word that opens it. Nothing listens on the network.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { projectKey } from "./outside-access.js";
import { writeConfiguration } from "./settings-store.js";

interface Address {
  readonly at: string;
  readonly word: string;
}
/** What a program that arrives says first: the word, and its name when another connection knew it. */
interface Hello {
  readonly word?: unknown;
  readonly client?: unknown;
}
/** One side of a conversation in lines. */
export interface Line {
  send(line: string): void;
  close(): void;
}
/** Answers one program: it is given where to write, and gives what takes its lines. */
export type Serve = (
  send: (line: string) => void,
  client: string | undefined,
) => { receive(line: string): void; close(): void };

/** The longest line that is taken: a call with a whole file inside. */
const LONGEST = 16 * 1024 * 1024;

const doorFile = (configDir: string, projectDir: string): string =>
  join(configDir, "outside", `${projectKey(projectDir)}.door.json`);

function addressOf(file: string): Address | undefined {
  try {
    const { at, word } = JSON.parse(readFileSync(file, "utf8")) as Partial<Address>;
    return typeof at === "string" && typeof word === "string" ? { at, word } : undefined;
  } catch {
    return undefined;
  }
}

/** Gives each whole line of a socket; one that never ends closes it. */
function linesOf(socket: Socket, line: (text: string) => void): void {
  let long = 0;
  socket.on("data", (part: Buffer) => {
    const end = part.lastIndexOf(10);
    long = end < 0 ? long + part.length : part.length - end - 1;
    if (long > LONGEST) socket.destroy();
  });
  // A socket that breaks says so by itself; the reader of its lines says it again.
  createInterface({ input: socket, crlfDelay: Number.POSITIVE_INFINITY })
    .on("line", line)
    .on("error", () => undefined);
}

export async function openDoor(options: {
  readonly configDir: string;
  readonly projectDir: string;
  readonly serve: Serve;
}): Promise<{ close(): void }> {
  const word = randomBytes(32).toString("hex");
  const folder =
    process.platform === "win32" ? undefined : mkdtempSync(join(tmpdir(), "kinquiria-"));
  const at =
    folder === undefined
      ? `\\\\.\\pipe\\kinquiria-${randomBytes(16).toString("hex")}`
      : join(folder, "door");
  const inside = new Set<Socket>();
  const server = createServer((socket) => {
    inside.add(socket);
    let peer: ReturnType<Serve> | undefined;
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      inside.delete(socket);
      peer?.close();
    });
    linesOf(socket, (text) => {
      if (peer !== undefined) {
        peer.receive(text);
        return;
      }
      const hello = helloOf(text);
      const said = Buffer.from(String(hello.word));
      const mine = Buffer.from(word);
      if (said.length !== mine.length || !timingSafeEqual(said, mine)) {
        socket.destroy();
        return;
      }
      peer = options.serve(
        (line) => {
          if (!socket.destroyed) socket.write(`${line}\n`);
        },
        typeof hello.client === "string" ? hello.client : undefined,
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(at, resolve);
  });
  // It never keeps a process that wants to end.
  server.unref();
  const file = doorFile(options.configDir, options.projectDir);
  writeConfiguration(file, { at, word });
  return {
    close() {
      server.close();
      for (const socket of inside) socket.destroy();
      if (addressOf(file)?.word === word) rmSync(file, { force: true });
      if (folder !== undefined) rmSync(folder, { recursive: true, force: true });
    },
  };
}
const helloOf = (text: string): Hello => {
  try {
    return (JSON.parse(text) ?? {}) as Hello;
  } catch {
    return {};
  }
};

/** The application that has this project open; nothing when there is none, also when it ended without closing its door. */
export async function reachDoor(options: {
  readonly configDir: string;
  readonly projectDir: string;
  readonly client: string | undefined;
  readonly line: (text: string) => void;
  readonly closed: () => void;
}): Promise<Line | undefined> {
  const address = addressOf(doorFile(options.configDir, options.projectDir));
  if (address === undefined) return undefined;
  const socket = createConnection(address.at);
  const there = await new Promise<boolean>((resolve) => {
    socket.once("connect", () => resolve(true));
    socket.once("error", () => resolve(false));
  });
  if (!there) return undefined;
  socket.on("error", () => socket.destroy());
  socket.on("close", options.closed);
  linesOf(socket, options.line);
  const { client } = options;
  socket.write(
    `${JSON.stringify({ word: address.word, ...(client === undefined ? {} : { client }) })}\n`,
  );
  return {
    send: (text) => void socket.write(`${text}\n`),
    close: () => void socket.destroy(),
  };
}
