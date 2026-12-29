/**
 * The files of another computer, by the SFTP that its `ssh` gives (ADR-0108). It is spoken here, over a pipe of the `ssh` of
 * this computer: there is nothing to install or to mount, and a request that waits is only that one. One connection serves
 * all, and is opened again when it is asked for something after it was cut.
 */
import { createHash, randomBytes } from "node:crypto";
import type { RemoteShell, Running } from "../remote-shell.js";
import { type PlaceEntry, PlaceError, type PlaceFiles, type PlaceStat } from "./place-files.js";
import {
  ANSWER,
  ASK,
  type Attributes,
  mode,
  OPEN,
  Reader,
  STATUS,
  text,
  u32,
  u64,
} from "./sftp-wire.js";

/** What every server takes in one piece, and how many pieces go without waiting for the ones before. */
const PIECE = 32 * 1024;
const AT_ONCE = 16;
const LONGEST_PACKET = 1024 * 1024;
const ANSWER_MS = 30_000;

const POSIX_RENAME = "posix-rename@openssh.com";
const FSYNC = "fsync@openssh.com";
const STATVFS = "statvfs@openssh.com";
const COPY = "copy-data";
/** What the server copies in one answer, and the most that is copied by way of this computer when it cannot. */
const COPIED_AT_ONCE = 64 * 1024 * 1024;
const MOST_BY_HERE = 200 * 1024 * 1024;

interface Reply {
  readonly type: number;
  readonly body: Reader;
}
interface Waiting {
  readonly resolve: (reply: Reply) => void;
  readonly reject: (error: Error) => void;
}
interface Line {
  /** What the server can do beside the version that it speaks. */
  readonly can: ReadonlySet<string>;
  ask(type: number, ...parts: readonly Buffer[]): Promise<Reply>;
  readonly over: boolean;
  end(): void;
}

async function openLine(start: () => Promise<Running>, answerMs: number): Promise<Line> {
  const program = await start();
  const waiting = new Map<number, Waiting>();
  let last = 0;
  let held: Buffer = Buffer.alloc(0);
  let ended: PlaceError | undefined;
  const finish = (error: PlaceError) => {
    if (ended !== undefined) return;
    ended = error;
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
    program.stdin.destroy();
  };
  return new Promise<Line>((ready, refuse) => {
    const slow = setTimeout(() => finish(new PlaceError("silent")), answerMs);
    const failed = (error: PlaceError) => {
      clearTimeout(slow);
      finish(error);
      refuse(ended ?? error);
    };
    waiting.set(-1, { resolve: () => undefined, reject: refuse });
    void program.ended.then(
      ({ err }) =>
        failed(new PlaceError("gone", err.trim().split("\n").filter(Boolean).slice(-2).join(" "))),
      (error: unknown) => failed(new PlaceError("gone", String((error as Error)?.message ?? ""))),
    );
    const line: Line = {
      can: new Set(),
      get over() {
        return ended !== undefined;
      },
      end: () => finish(new PlaceError("gone")),
      ask(type, ...parts) {
        if (ended !== undefined) return Promise.reject(ended);
        last = (last + 1) >>> 0;
        const id = last;
        const body = Buffer.concat([Buffer.from([type]), u32(id), ...parts]);
        return new Promise<Reply>((resolve, reject) => {
          const late = setTimeout(() => {
            // An answer that comes later finds nobody. A folder or a file that it opened is closed.
            waiting.set(id, {
              resolve: ({ type: said, body: more }) => {
                if (said === ANSWER.handle)
                  void line.ask(ASK.close, text(more.raw())).catch(() => undefined);
              },
              reject: () => undefined,
            });
            reject(new PlaceError("silent"));
          }, answerMs);
          waiting.set(id, {
            resolve: (reply) => {
              clearTimeout(late);
              resolve(reply);
            },
            reject: (error) => {
              clearTimeout(late);
              reject(error);
            },
          });
          program.stdin.write(Buffer.concat([u32(body.length), body]));
        });
      },
    };
    const took = (packet: Buffer) => {
      const body = new Reader(packet);
      const type = body.byte();
      if (type === ANSWER.version) {
        body.u32();
        const can = line.can as Set<string>;
        while (body.left > 0) {
          can.add(body.text());
          body.raw();
        }
        clearTimeout(slow);
        waiting.delete(-1);
        return ready(line);
      }
      const id = body.u32();
      const one = waiting.get(id);
      waiting.delete(id);
      one?.resolve({ type, body });
    };
    program.stdout.on("data", (chunk: Buffer) => {
      held = held.length === 0 ? chunk : Buffer.concat([held, chunk]);
      try {
        while (held.length >= 4) {
          const size = held.readUInt32BE(0);
          // A computer that prints something when a person comes in, as "Welcome", says it here as if it were a size.
          if (size === 0 || size > LONGEST_PACKET)
            return failed(
              new PlaceError("failed", held.subarray(0, 200).toString("utf8").split("\n")[0]),
            );
          if (held.length < 4 + size) return;
          const packet = held.subarray(4, 4 + size);
          held = held.subarray(4 + size);
          took(packet);
        }
      } catch (error) {
        failed(new PlaceError("failed", (error as Error).message));
      }
    });
    program.stdin.write(Buffer.concat([u32(5), Buffer.from([ASK.init]), u32(3)]));
  });
}

const refused = (body: Reader): PlaceError => {
  const code = body.u32();
  const said = body.left > 0 ? body.text() : "";
  if (code === STATUS.noFile) return new PlaceError("not_found", said);
  if (code === STATUS.denied) return new PlaceError("denied", said);
  return new PlaceError("failed", said);
};
const strange = () => new PlaceError("failed", "an answer that is not of what was asked");
/** Of a status, without going past it. */
const codeOf = (body: Reader): number => body.bytes.readUInt32BE(body.bytes.length - body.left);
const known = ({ kind, bytes, changed }: Attributes): PlaceStat => ({ kind, bytes, changed });
const sha = (data: Buffer): string => createHash("sha256").update(data).digest("hex");

export function sftpFiles(options: {
  /** Opens the SFTP of that computer: `ssh -s … sftp`. */
  readonly start: () => Promise<Running>;
  readonly answerMs?: number;
}): PlaceFiles {
  let line: Promise<Line> | undefined;
  let closed = false;
  const connected = async (): Promise<Line> => {
    if (closed) throw new PlaceError("gone");
    const there = await line?.catch(() => undefined);
    if (there !== undefined && !there.over) return there;
    const next = openLine(options.start, options.answerMs ?? ANSWER_MS);
    line = next;
    next.catch(() => undefined);
    return next;
  };
  /** Two that ask at once while there is no connection open only one. */
  let opening: Promise<Line> | undefined;
  const reach = (): Promise<Line> => {
    opening ??= connected().finally(() => {
      opening = undefined;
    });
    return opening;
  };
  const askOn = async (
    there: Line,
    want: number,
    type: number,
    ...parts: readonly Buffer[]
  ): Promise<Reader> => {
    const { type: said, body } = await there.ask(type, ...parts);
    if (said === want && (want !== ANSWER.status || codeOf(body) === STATUS.ok)) return body;
    if (said === ANSWER.status) throw refused(body);
    throw strange();
  };
  const ask = async (want: number, type: number, ...parts: readonly Buffer[]) =>
    askOn(await reach(), want, type, ...parts);
  const done = (type: number, ...parts: readonly Buffer[]) => ask(ANSWER.status, type, ...parts);
  const attributes = async (type: number, path: string) =>
    (await ask(ANSWER.attrs, type, text(path))).attributes();
  const isThere = (path: string): Promise<boolean> =>
    attributes(ASK.lstat, path).then(
      () => true,
      (error: unknown) => {
        if (error instanceof PlaceError && error.problem === "not_found") return false;
        throw error;
      },
    );
  /**
   * What is open there is closed, however the work ends. Its handle is only of the connection that opened it: after a cut, the
   * same one could be of another file.
   */
  async function opened<T>(
    type: number,
    parts: readonly Buffer[],
    work: (there: Line, handle: Buffer) => Promise<T>,
  ): Promise<T> {
    const there = await reach();
    const handle = text((await askOn(there, ANSWER.handle, type, ...parts)).raw());
    try {
      return await work(there, handle);
    } finally {
      await askOn(there, ANSWER.status, ASK.close, handle).catch(() => undefined);
    }
  }
  /** Some pieces at once, in order. */
  async function inPieces(
    from: number,
    bytes: number,
    piece: (at: number, size: number) => Promise<void>,
  ): Promise<void> {
    let next = from;
    const end = from + bytes;
    const one = async () => {
      while (next < end) {
        const at = next;
        next = Math.min(end, at + PIECE);
        await piece(at, next - at);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, one));
  }
  const readPart = (path: string, from: number, bytes: number): Promise<Buffer> =>
    opened(ASK.open, [text(path), u32(OPEN.read), mode(undefined)], async (there, handle) => {
      const all = Buffer.alloc(bytes);
      let end = from + bytes;
      await inPieces(from, bytes, async (at, size) => {
        // A server may answer with less than what was asked for.
        for (let got = 0; got < size && at + got < end; ) {
          const reply = await there.ask(ASK.read, handle, u64(at + got), u32(size - got));
          if (reply.type === ANSWER.data) {
            const data = reply.body.raw();
            data.copy(all, at + got - from);
            got += data.length;
            if (data.length > 0) continue;
          } else if (reply.type !== ANSWER.status) {
            throw strange();
          } else if (codeOf(reply.body) !== STATUS.end) {
            throw refused(reply.body);
          }
          end = Math.min(end, at + got);
        }
      });
      return all.subarray(0, Math.max(0, end - from));
    });
  const read = async (path: string, most: number): Promise<Buffer> => {
    const { bytes, kind } = await attributes(ASK.stat, path);
    if (kind === "folder") throw new PlaceError("failed", "it is a folder");
    if (bytes > most) throw new PlaceError("too_large");
    // One more byte says whether it grew meanwhile; and what the system makes up, as /proc, says that it has none.
    const data = await readPart(path, 0, bytes === 0 ? most + 1 : bytes + 1);
    if (data.length > most) throw new PlaceError("too_large");
    return Buffer.from(data);
  };
  const real = async (path: string): Promise<string> => {
    const body = await ask(ANSWER.name, ASK.realpath, text(path === "" ? "." : path));
    if (body.u32() < 1) throw new PlaceError("not_found");
    return body.text();
  };
  const join = (folder: string, name: string): string => {
    if (name === "" || name === "." || name === ".." || /[/\0]/.test(name))
      throw new PlaceError("failed", "not the name of a file");
    return folder.endsWith("/") ? `${folder}${name}` : `${folder}/${name}`;
  };
  /** A file that is made whole beside its place, and then takes its name; without it when it goes wrong. */
  async function madeAside(
    to: string,
    keep: number | undefined,
    fill: (there: Line, handle: Buffer) => Promise<void>,
    place: (aside: string) => Promise<void>,
  ): Promise<void> {
    const cut = to.lastIndexOf("/") + 1;
    const aside = `${to.slice(0, cut)}.${to.slice(cut).slice(0, 200)}.${randomBytes(4).toString("hex")}~`;
    try {
      await opened(
        ASK.open,
        [text(aside), u32(OPEN.write | OPEN.create | OPEN.exclusive), mode(keep)],
        async (there, handle) => {
          await fill(there, handle);
          if (there.can.has(FSYNC))
            await askOn(there, ANSWER.status, ASK.extended, text(FSYNC), handle);
        },
      );
      // The mask of the account there may have taken something of who can read it or run it.
      if (keep !== undefined) await done(ASK.setstat, text(aside), mode(keep));
      await place(aside);
    } catch (error) {
      await done(ASK.remove, text(aside)).catch(() => undefined);
      throw error;
    }
  }
  /** The plain renaming never takes the place of another file, which is what a new one needs. */
  const asNew = (to: string) => (aside: string) =>
    done(ASK.rename, text(aside), text(to)).then(
      () => undefined,
      async (error: unknown) => {
        throw (await isThere(to)) ? new PlaceError("exists") : error;
      },
    );
  return {
    real,
    join,
    stat: async (path) => known(await attributes(ASK.stat, path)),
    list: (folder) =>
      opened(ASK.opendir, [text(folder)], async (there, handle) => {
        const all: PlaceEntry[] = [];
        for (;;) {
          const { type, body } = await there.ask(ASK.readdir, handle);
          if (type === ANSWER.status) {
            if (codeOf(body) === STATUS.end) return all;
            throw refused(body);
          }
          if (type !== ANSWER.name) throw strange();
          for (let left = body.u32(); left > 0; left -= 1) {
            const name = body.text();
            body.raw();
            const one = body.attributes();
            if (name !== "." && name !== "..") all.push({ name, ...known(one) });
          }
        }
      }),
    read,
    readPart: async (path, from, bytes) => Buffer.from(await readPart(path, from, bytes)),
    async write(path, data, before) {
      let to = path;
      let keep: number | undefined;
      if (before === "new") {
        if (await isThere(path)) throw new PlaceError("exists");
      } else {
        // What a link goes to is what changes, and the link stays.
        to = await real(path);
        const { mode: now, bytes } = await attributes(ASK.stat, to);
        keep = now === undefined ? undefined : now & 0o7777;
        if (sha(await read(to, bytes)) !== before) throw new PlaceError("changed");
      }
      const { can } = await reach();
      const fill = (there: Line, handle: Buffer) =>
        inPieces(0, data.length, async (at, size) => {
          const piece = text(data.subarray(at, at + size));
          await askOn(there, ANSWER.status, ASK.write, handle, u64(at), piece);
        });
      if (before === "new") return madeAside(to, keep, fill, asNew(to));
      return madeAside(to, keep, fill, async (aside) => {
        if (can.has(POSIX_RENAME)) {
          await done(ASK.extended, text(POSIX_RENAME), text(aside), text(to));
          return;
        }
        // Here nothing takes the place of a file at once. The old one is kept beside it until the new one is there.
        const old = `${aside}old`;
        await done(ASK.rename, text(to), text(old));
        await done(ASK.rename, text(aside), text(to)).catch(async (error: unknown) => {
          await done(ASK.rename, text(old), text(to));
          throw error;
        });
        await done(ASK.remove, text(old)).catch(() => undefined);
      });
    },
    async copy(from, to) {
      const { kind, bytes, mode: now } = await attributes(ASK.stat, from);
      if (kind !== "file") throw new PlaceError("failed", "it is not a file");
      if (await isThere(to)) throw new PlaceError("exists");
      const { can } = await reach();
      if (!can.has(COPY) && bytes > MOST_BY_HERE) throw new PlaceError("too_large");
      // The copy of a file that nobody may write is the person's to change.
      const keep = now === undefined ? undefined : (now & 0o7777) | 0o200;
      await madeAside(
        to,
        keep,
        async (there, handle) => {
          const parts = [text(from), u32(OPEN.read), mode(undefined)];
          const source = text((await askOn(there, ANSWER.handle, ASK.open, ...parts)).raw());
          try {
            const most = there.can.has(COPY) ? COPIED_AT_ONCE : PIECE * AT_ONCE;
            for (let at = 0; at < bytes; at += most) {
              const size = Math.min(most, bytes - at);
              if (there.can.has(COPY)) {
                const span = [source, u64(at), u64(size), handle, u64(at)];
                await askOn(there, ANSWER.status, ASK.extended, text(COPY), ...span);
              } else {
                const data = await readPart(from, at, size);
                await inPieces(at, data.length, async (begin, length) => {
                  const piece = text(data.subarray(begin - at, begin - at + length));
                  await askOn(there, ANSWER.status, ASK.write, handle, u64(begin), piece);
                });
              }
            }
          } finally {
            await askOn(there, ANSWER.status, ASK.close, source).catch(() => undefined);
          }
        },
        asNew(to),
      );
    },
    async makeFolder(path) {
      if (await isThere(path)) throw new PlaceError("exists");
      await done(ASK.mkdir, text(path), mode(undefined));
    },
    async move(from, to) {
      if (await isThere(to)) throw new PlaceError("exists");
      await done(ASK.rename, text(from), text(to));
    },
    async remove(path) {
      const { kind } = await attributes(ASK.lstat, path);
      if (kind !== "folder") {
        await done(ASK.remove, text(path));
        return;
      }
      await done(ASK.rmdir, text(path)).catch(async (error: unknown) => {
        // The answer is only "failure", whatever the reason is.
        if (!(error instanceof PlaceError) || error.problem !== "failed") throw error;
        throw new PlaceError("not_empty");
      });
    },
    async space(path) {
      const { can } = await reach();
      if (!can.has(STATVFS)) return undefined;
      const body = await ask(ANSWER.extended, ASK.extended, text(STATVFS), text(path));
      body.u64();
      const block = body.u64();
      const total = body.u64();
      body.u64();
      return { free: body.u64() * block, total: total * block };
    },
    close() {
      closed = true;
      void line?.then((there) => there.end()).catch(() => undefined);
    },
  };
}

/** The files of a computer reached by `ssh`. Its connection ends with what asks for it. */
export const filesBySsh =
  (shell: RemoteShell) =>
  (name: string): PlaceFiles => {
    const over = new AbortController();
    const there = sftpFiles({ start: () => shell.serve(name, "sftp", over.signal) });
    return {
      ...there,
      close() {
        there.close();
        over.abort();
      },
    };
  };
