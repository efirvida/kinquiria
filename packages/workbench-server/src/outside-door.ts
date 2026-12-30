/**
 * Where the open application is found by `kinquiria mcp` (ADR-0083): a socket of this computer in a folder of the person, and a
 * file only they can read that says which one and the word that opens it. Nothing listens on the network.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { projectKey } from "./outside-access.js";
import { writeConfiguration } from "./settings-store.js";

interface Address {
  readonly at: string;
  readonly word: string;
  /** The application, with a person in front; without it, the server of another program. */
  readonly attended: boolean;
}
/** What a program that arrives says first: the word, and its name when another connection knew it. */
interface Hello {
  readonly word?: unknown;
  readonly client?: unknown;
}
/** One side of a conversation in lines. */
export interface Line {
  readonly attended: boolean;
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
    const { at, word, attended } = JSON.parse(readFileSync(file, "utf8")) as Partial<Address>;
    return typeof at === "string" && typeof word === "string"
      ? { at, word, attended: attended !== false }
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Gives each whole line that arrives. A line ends only where the protocol says: the reader of lines of Node also cuts at U+2028
 * and U+2029, which a text from a PDF can have inside. One that never ends destroys what it comes from.
 */
export function linesOf(input: Readable, line: (text: string) => void): void {
  const letters = new StringDecoder("utf8");
  let begun: string[] = [];
  let long = 0;
  input.on("data", (part: Buffer) => {
    const [first = "", ...more] = letters.write(part).split("\n");
    begun.push(first);
    long += first.length;
    for (const next of more) {
      line(begun.join("").replace(/\r$/, ""));
      begun = [next];
      long = next.length;
    }
    if (long > LONGEST) input.destroy();
  });
}

/** Whether somebody still answers at that address: a program that broke leaves its file behind. */
async function connected({ at }: Address): Promise<Socket | undefined> {
  const socket = createConnection(at);
  const there = await new Promise<boolean>((resolve) => {
    socket.once("connect", () => resolve(true));
    socket.once("error", () => resolve(false));
  });
  return there ? socket : undefined;
}

export async function openDoor(options: {
  readonly configDir: string;
  readonly projectDir: string;
  readonly serve: Serve;
  readonly attended: boolean;
}): Promise<{ busy(): boolean; close(): void }> {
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
  // The application takes the place of whoever is there; a server with nobody in front never takes that of the application.
  const before = options.attended ? undefined : addressOf(file);
  const application = before?.attended === true ? await connected(before) : undefined;
  application?.destroy();
  if (application === undefined) writeConfiguration(file, { at, word, attended: options.attended });
  return {
    busy: () => inside.size > 0,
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

/**
 * Who has this project open: the application, or the server of another program. Nothing when there is none, also when it ended
 * without closing its door.
 */
export async function reachDoor(options: {
  readonly configDir: string;
  readonly projectDir: string;
  readonly client: string | undefined;
  /** Only the application will do. */
  readonly attended?: boolean;
  readonly line: (text: string) => void;
  readonly closed: () => void;
}): Promise<Line | undefined> {
  const address = addressOf(doorFile(options.configDir, options.projectDir));
  if (address === undefined || (options.attended === true && !address.attended)) return undefined;
  const socket = await connected(address);
  if (socket === undefined) return undefined;
  socket.on("error", () => socket.destroy());
  socket.on("close", options.closed);
  linesOf(socket, options.line);
  const { client } = options;
  socket.write(
    `${JSON.stringify({ word: address.word, ...(client === undefined ? {} : { client }) })}\n`,
  );
  return {
    attended: address.attended,
    send: (text) => void socket.write(`${text}\n`),
    close: () => void socket.destroy(),
  };
}

/**
 * Takes the place of the one server that opens the project with nobody in front, and gives what frees it. Nothing: another
 * program that is still running has it.
 */
export function claimPlace(options: {
  readonly configDir: string;
  readonly projectDir: string;
}): (() => void) | undefined {
  const file = join(options.configDir, "outside", `${projectKey(options.projectDir)}.open`);
  mkdirSync(join(options.configDir, "outside"), { recursive: true });
  for (const last of [false, true]) {
    try {
      writeFileSync(file, String(process.pid), { flag: "wx", mode: 0o600 });
      return () => rmSync(file, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    // Whoever had it may have been killed.
    const who = readFileSync(file, "utf8");
    if (last || who === "" || runs(Number(who))) return undefined;
    rmSync(file, { force: true });
  }
  return undefined;
}
function runs(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
