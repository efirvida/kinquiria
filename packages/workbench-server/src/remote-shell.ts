/**
 * The other computer, by the `ssh` of this one (ADR-0087 decision 3): with the person's keys and settings, which are
 * neither read nor kept. Nobody is asked anything: a connection that needs a password ends and says so.
 */

import { spawn } from "node:child_process";
import { type Readable, Transform, type Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { endTree, OWN_GROUP } from "@kinquiria/core/process-tree";
import { BEGIN, quoted } from "./far-script.js";
import type { OpenTerminal, Size } from "./places/place-terminal.js";

/**
 * How a computer is reached. What is left out is as the settings of `ssh` say; `host` can be a name of those settings. `key` is
 * the path of a key file, that is never read here; `through`, the computer to go through first.
 */
export interface Connection {
  readonly host: string;
  readonly user?: string;
  readonly port?: number;
  readonly key?: string;
  readonly through?: string;
}
/** `words` are of a service, never of the person: how a computer is reached that `ssh` alone does not reach. */
export interface Way extends Connection {
  readonly words?: readonly string[];
}

/** The address of a computer, or a name of the settings of `ssh`, with or without `user@`. Never an option. */
export const isHost = (text: string): boolean =>
  /^[A-Za-z0-9_][A-Za-z0-9_.-]*(?:@[A-Za-z0-9_][A-Za-z0-9_.-]*)?$/.test(text) && text.length <= 200;

const isUser = (text: string): boolean => /^[A-Za-z0-9_][A-Za-z0-9_.@+-]{0,99}$/.test(text);
const isPort = (port: number): boolean => port >= 1 && port <= 65535;

/** What of a connection `ssh` cannot be given as it is written. */
export function wrongIn({
  host,
  user,
  port,
  key,
  through,
}: Connection): keyof Connection | undefined {
  if (!isHost(host)) return "host";
  if (user !== undefined && !isUser(user)) return "user";
  if (port !== undefined && !isPort(port)) return "port";
  if (key !== undefined && /[\0\r\n]/.test(key)) return "key";
  if (through === undefined) return undefined;
  const [, before, last] = /^(.*?)(?::(\d+))?$/.exec(through) ?? [];
  return isHost(before ?? "") && (last === undefined || isPort(Number(last)))
    ? undefined
    : "through";
}
/** What `ssh` is told of a connection. A key that was chosen is the only one that is tried. */
export const sshWords = ({ host, user, port, key, through, words }: Way): string[] => [
  ...(words ?? []),
  ...(port === undefined ? [] : ["-p", String(port)]),
  ...(user === undefined ? [] : ["-l", user]),
  // `%` has a meaning of its own in this value.
  ...(key === undefined ? [] : ["-i", key.replaceAll("%", "%%"), "-o", "IdentitiesOnly=yes"]),
  ...(through === undefined ? [] : ["-J", through]),
  host,
];

export interface RemoteAnswer {
  readonly code: number | null;
  readonly out: string;
  readonly err: string;
}
/** What a program said, without the greeting of a centre. */
export const lastWords = ({ err, out }: RemoteAnswer): string => {
  const said = (err.trim() || out.trim()).split("\n").filter((line) => line.trim() !== "");
  return said.slice(-3).join(" ").slice(0, 400);
};
export interface RemoteShell {
  /** A terminal of there, where this line is run. */
  terminal(host: string, line: string, size: Size, on: Hears): Promise<OpenTerminal>;
  /** Runs a text of `sh` there. */
  run(host: string, script: string, signal?: AbortSignal): Promise<RemoteAnswer>;
  /** Runs a line of `sh` there with its pipes joined to ours, for as long as it lasts. */
  join(host: string, line: string, signal: AbortSignal): Promise<Running>;
  /** Opens one of the services that `ssh` itself has there, as `sftp`. */
  serve(host: string, service: string, signal: AbortSignal): Promise<Running>;
  /** Packs files of here, and gives them to a line of `sh` there. */
  send(
    host: string,
    packs: readonly { readonly from: string; readonly files: readonly string[] }[],
    line: string,
    signal?: AbortSignal,
    /** Told now and then how many bytes have gone. What is given with it goes compressed. */
    sent?: (bytes: number) => void,
  ): Promise<RemoteAnswer>;
  /** Unpacks here, in an empty folder, what a line of `sh` there packs. */
  bring(host: string, line: string, into: string, signal?: AbortSignal): Promise<RemoteAnswer>;
}

const MOST_ANSWER = 16 * 1024 * 1024;
const QUIET = [
  "-o",
  "BatchMode=yes",
  "-o",
  "ConnectTimeout=20",
  "-o",
  "ServerAliveInterval=15",
  "-o",
  "ServerAliveCountMax=4",
  "-T",
] as const;

/** What comes after our mark: a centre may greet first, also when what is asked for are files. */
function afterGreeting(): Transform {
  const mark = Buffer.from(`${BEGIN}\n`);
  let held: Buffer | undefined = Buffer.alloc(0);
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      if (held === undefined) return done(null, chunk);
      held = Buffer.concat([held, chunk]);
      const at = held.indexOf(mark);
      if (at < 0) return held.length > 1024 * 1024 ? done(new Error("no answer")) : done();
      const rest = held.subarray(at + mark.length);
      held = undefined;
      done(null, rest);
    },
  });
}

/** Says every two seconds how many bytes went through it. */
function counting(sent: (bytes: number) => void): Transform {
  let bytes = 0;
  let said = Date.now();
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      if (Date.now() - said >= 2000) {
        said = Date.now();
        sent(bytes);
      }
      done(null, chunk);
    },
  });
}

/** What a program of a terminal needs, and what it says. */
type Hears = { said(text: string): void; ended(): void };

export interface Running {
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly ended: Promise<RemoteAnswer>;
}

/** Starts a program of here, that ends with its whole group when it is told to. */
export function startProgram(
  program: string,
  args: readonly string[],
  options: {
    readonly env: Readonly<Record<string, string>>;
    readonly keep: boolean;
    readonly signal: AbortSignal | undefined;
    /** Is told what the program says beside its answer, while it says it. */
    readonly heard?: (text: string) => void;
  },
): Running {
  options.signal?.throwIfAborted();
  const child = spawn(program, [...args], {
    ...OWN_GROUP,
    env: { ...options.env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const stop = () => endTree(child.pid);
  options.signal?.addEventListener("abort", stop, { once: true });
  const out: Buffer[] = [];
  let size = 0;
  let err = "";
  if (options.keep)
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MOST_ANSWER) out.push(chunk);
    });
  child.stderr.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    err = (err + text).slice(-8000);
    options.heard?.(text);
  });
  // Who reads it may end first: that is seen in how it ended.
  child.stdin.on("error", () => undefined);
  const ended = new Promise<RemoteAnswer>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => {
      options.signal?.removeEventListener("abort", stop);
      if (options.signal?.aborted) reject(options.signal.reason);
      else resolve({ code, out: Buffer.concat(out).toString("utf8"), err });
    });
  });
  // It is awaited later than it may fail.
  ended.catch(() => undefined);
  return { stdin: child.stdin, stdout: child.stdout, ended };
}

export function sshShell(options: {
  readonly env: Readonly<Record<string, string>>;
  /** For the tests: another program in the place of `ssh`. */
  readonly ssh?: string;
  /** How a computer of the list is reached; without it, its name is its address. */
  readonly connectionOf?: (name: string) => Way | undefined;
  /** What has to be there before anything is asked. */
  readonly ready?: () => Promise<void>;
  readonly seconds?: number;
}): RemoteShell {
  const ssh = options.ssh ?? "ssh";
  const limited = (seconds: number, signal: AbortSignal | undefined): AbortSignal =>
    AbortSignal.any([AbortSignal.timeout(seconds * 1000), ...(signal ? [signal] : [])]);
  const connectionTo = (host: string): Way => {
    const connection: Way = options.connectionOf?.(host) ?? { host };
    if (wrongIn(connection) !== undefined) throw new Error("not the address of a computer");
    return connection;
  };
  const connect = (
    host: string,
    line: string,
    keep: boolean,
    signal: AbortSignal | undefined,
    more: readonly string[] = [],
  ) => {
    const connection = connectionTo(host);
    return startProgram(ssh, [...QUIET, ...more, ...sshWords(connection), line], {
      env: options.env,
      keep,
      signal,
    });
  };
  const both = async (
    from: Running,
    to: Running,
    through: readonly Transform[],
  ): Promise<readonly RemoteAnswer[]> => {
    await pipeline([from.stdout, ...through, to.stdin]).catch(() => to.stdin.destroy());
    return Promise.all([from.ended, to.ended]);
  };
  return {
    async run(host, script, signal) {
      await options.ready?.();
      const there = connect(host, "sh -s", true, limited(options.seconds ?? 60, signal));
      there.stdin.end(script);
      return there.ended;
    },
    async serve(host, service, signal) {
      await options.ready?.();
      return connect(host, service, false, signal, ["-s"]);
    },
    async terminal(host, line, size, on) {
      await options.ready?.();
      const connection = connectionTo(host);
      // It is loaded with the first terminal: a system without it lacks only this.
      const { spawn } = await import("@lydell/node-pty");
      const there = spawn(
        ssh,
        [...QUIET.filter((one) => one !== "-T"), "-tt", ...sshWords(connection), line],
        {
          ...size,
          name: "xterm-256color",
          env: { ...options.env },
        },
      );
      there.onData((text) => on.said(text));
      let over = false;
      there.onExit(() => {
        over = true;
        on.ended();
      });
      const unlessOver = (act: () => void) => {
        if (!over) act();
      };
      return {
        write: (text) => unlessOver(() => there.write(text)),
        resize: ({ cols, rows }) => unlessOver(() => there.resize(cols, rows)),
        pause: () => unlessOver(() => there.pause()),
        resume: () => unlessOver(() => there.resume()),
        close: () => unlessOver(() => there.kill()),
      };
    },
    async join(host, line, signal) {
      await options.ready?.();
      return connect(host, `sh -c ${quoted(line)}`, false, signal);
    },
    async send(host, packs, line, signal, sent) {
      await options.ready?.();
      // What says how it goes is large: it is compressed, and has the time that a slow connection needs.
      const time = limited(sent === undefined ? 3600 : 6 * 3600, signal);
      const pack = startProgram(
        "tar",
        [
          "-cf",
          "-",
          ...packs.flatMap(({ from, files }) => ["-C", from, ...files.map((f) => `./${f}`)]),
        ],
        { env: { ...options.env, COPYFILE_DISABLE: "1" }, keep: false, signal: time },
      );
      const [packed, there] = await both(
        pack,
        connect(host, `sh -c ${quoted(line)}`, true, time),
        sent === undefined ? [] : [createGzip({ level: 1 }), counting(sent)],
      );
      if (packed?.code !== 0 && there?.code === 0)
        return { code: 1, out: there.out, err: packed?.err ?? "" };
      return there as RemoteAnswer;
    },
    async bring(host, line, into, signal) {
      await options.ready?.();
      const time = limited(3600, signal);
      const there = connect(host, `sh -c ${quoted(`echo; echo ${BEGIN}; ${line}`)}`, false, time);
      there.stdin.end();
      const unpack = startProgram("tar", ["-xf", "-", "-C", into], {
        env: options.env,
        keep: false,
        signal: time,
      });
      const [sent, unpacked] = await both(there, unpack, [afterGreeting()]);
      return (sent?.code !== 0 ? sent : unpacked) as RemoteAnswer;
    },
  };
}
