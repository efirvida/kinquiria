/**
 * Unpacks a verified download that is a whole tree (LTeX+ with its Java runtime), safely, into a folder that is empty and
 * that the caller made. It streams: the archive is hundreds of megabytes and is never held in memory.
 *
 * What is refused, with the entry named, and then the caller deletes the folder (nothing is half-installed):
 *
 * - a name that is absolute, has a drive letter, a `..` segment or a NUL: nothing is written outside the folder;
 * - a symbolic link whose target is absolute or leaves the folder (read as text, and again after the unpack with the
 *   links resolved, so a chain of links cannot lead out), and any entry written *through* a link the archive made;
 * - a hard link, a device, a FIFO and every other kind of entry; a symbolic link in a zip;
 * - the same path twice, more entries or more bytes than the limits, a header that does not add up, an archive that ends
 *   inside a file.
 */
import { createReadStream } from "node:fs";
import { type FileHandle, mkdir, open, realpath, symlink } from "node:fs/promises";
import { dirname, isAbsolute, join, posix, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { crc32, createGunzip, createInflateRaw, createZstdDecompress } from "node:zlib";
import { Refused, shown } from "./managed-tool.js";

export interface TreeLimits {
  /** The most bytes of file content the tree may hold. */
  readonly maxBytes: number;
  readonly maxEntries: number;
}
export const TREE_LIMITS: TreeLimits = { maxBytes: 2 * 1024 ** 3, maxEntries: 50_000 };

/** It holds more bytes than its limit. */
export class TooLarge extends Refused {}

const damaged = (what: string) =>
  new Refused(`The archive is damaged: ${what}. Nothing was installed.`);
const unpackable = (name: string) =>
  new Refused(
    `The archive has an entry this application will not unpack: ${shown(name)}. Nothing was installed.`,
  );

/** The one place that decides where an entry may go, and keeps the account of what was made. */
class Tree {
  private readonly seen = new Set<string>();
  private readonly links = new Map<string, string>();
  private entries = 0;
  private bytes = 0;
  constructor(
    readonly root: string,
    private readonly limits: TreeLimits,
    private readonly signal: AbortSignal,
  ) {}

  /** The entry's path relative to the folder, or a refusal. */
  name(raw: string): string {
    if (raw.includes("\0") || raw.startsWith("/") || /^[A-Za-z]:/.test(raw) || raw.includes("\\"))
      throw unpackable(raw);
    const parts = raw.split("/").filter((part) => part !== "" && part !== ".");
    if (parts.includes("..")) throw unpackable(raw);
    // "./" is the folder itself: it names nothing to make, and only a folder may say it.
    if (parts.length === 0 && !(raw.endsWith("/") || raw === ".")) throw unpackable(raw);
    return parts.join("/");
  }

  /** Counts the entry against the limits and makes its parent folders; never through a link the archive made. */
  async prepare(rel: string, size: number): Promise<string> {
    if (this.signal.aborted) throw new Error("aborted");
    if (++this.entries > this.limits.maxEntries)
      throw new Refused(
        "The archive holds more entries than this application will unpack. Nothing was installed.",
      );
    this.bytes += size;
    if (this.bytes > this.limits.maxBytes)
      throw new TooLarge(
        "The archive holds more than this application will unpack. Nothing was installed.",
      );
    const parts = rel.split("/");
    for (let i = 1; i < parts.length; i++)
      if (this.links.has(parts.slice(0, i).join("/"))) throw unpackable(rel);
    const target = join(this.root, rel);
    await mkdir(dirname(target), { recursive: true }).catch(() => {
      throw unpackable(rel);
    });
    return target;
  }

  once(rel: string): void {
    if (this.seen.has(rel))
      throw new Refused(`The archive names ${shown(rel)} twice. Nothing was installed.`);
    this.seen.add(rel);
  }

  async directory(rel: string): Promise<void> {
    if (rel === "") return;
    const target = await this.prepare(rel, 0);
    await mkdir(target, { recursive: true }).catch(() => {
      throw unpackable(rel);
    });
  }

  async file(
    rel: string,
    size: number,
    executable: boolean,
  ): Promise<{ handle: FileHandle; target: string }> {
    this.once(rel);
    const target = await this.prepare(rel, size);
    const handle = await open(target, "wx", executable ? 0o755 : 0o644).catch(() => {
      throw unpackable(rel);
    });
    return { handle, target };
  }

  async link(rel: string, to: string): Promise<void> {
    if (
      to === "" ||
      to.includes("\0") ||
      to.startsWith("/") ||
      /^[A-Za-z]:/.test(to) ||
      to.includes("\\")
    )
      throw unpackable(`${rel} -> ${to}`);
    if (rel === "") throw unpackable(rel);
    const lexical = posix.normalize(posix.join(posix.dirname(rel), to));
    if (lexical === ".." || lexical.startsWith("../")) throw unpackable(`${rel} -> ${to}`);
    this.once(rel);
    const target = await this.prepare(rel, 0);
    await symlink(to, target).catch(() => {
      throw unpackable(rel);
    });
    this.links.set(rel, to);
  }

  /** With every link resolved, none may lead outside the folder. */
  async verifyLinks(): Promise<void> {
    const real = await realpath(this.root);
    for (const [rel, to] of this.links) {
      const resolved = await realpath(join(this.root, rel)).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return undefined;
          throw unpackable(`${rel} -> ${to}`);
        },
      );
      if (resolved === undefined) continue;
      const inside = relative(real, resolved);
      if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside))
        throw unpackable(`${rel} -> ${to}`);
    }
  }
}

// ---- tar.gz ------------------------------------------------------------------------------------------------------------

const cstring = (bytes: Buffer): string => {
  const end = bytes.indexOf(0);
  return bytes.subarray(0, end === -1 ? bytes.length : end).toString("utf8");
};

/** `path`, `linkpath` and `size` from a pax extended header ("<length> <key>=<value>\n" records). */
export function paxRecords(body: Buffer): Record<string, string> {
  const records: Record<string, string> = {};
  let at = 0;
  while (at < body.length) {
    const space = body.indexOf(0x20, at);
    const length =
      space === -1 ? Number.NaN : Number.parseInt(body.subarray(at, space).toString("ascii"), 10);
    if (!Number.isSafeInteger(length) || length < 4 || at + length > body.length)
      throw damaged("an extended header cannot be read");
    const record = body.subarray(space + 1, at + length - 1).toString("utf8");
    const eq = record.indexOf("=");
    if (eq > 0) records[record.slice(0, eq)] = record.slice(eq + 1);
    at += length;
  }
  return records;
}

type Body =
  | { kind: "header" }
  | { kind: "skip"; remaining: number }
  | { kind: "meta"; type: string; remaining: number; padding: number; chunks: Buffer[] }
  | { kind: "file"; remaining: number; padding: number; handle: FileHandle };

/** Unpacks a `.tar.gz` (or a `.tar.zst`, by its `decompress`) of any size into `root`. */
export async function extractTarGz(
  archivePath: string,
  root: string,
  limits: TreeLimits,
  signal: AbortSignal,
  decompress: () => NodeJS.ReadWriteStream = createGunzip,
): Promise<void> {
  const tree = new Tree(root, limits, signal);
  let state = { kind: "header" } as Body;
  let buffer: Buffer = Buffer.alloc(0);
  let finished = false;
  // What a pax or GNU long-name header says about the entry that follows it.
  let next: { path?: string; linkpath?: string; size?: number } = {};

  const finishFile = async () => {
    if (state.kind === "file") await state.handle.close();
  };

  const unpack = async (source: AsyncIterable<Buffer>) => {
    for await (const chunk of source) {
      if (finished) continue;
      buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
      while (buffer.length > 0 && !finished) {
        if (state.kind === "header") {
          if (buffer.length < 512) break;
          const header = buffer.subarray(0, 512);
          buffer = buffer.subarray(512);
          if (header.every((byte) => byte === 0)) {
            finished = true;
            break;
          }
          let sum = 0;
          for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (header[i] as number);
          if (sum !== Number.parseInt(cstring(header.subarray(148, 156)).trim() || "x", 8))
            throw damaged("a header in it cannot be read");
          const sizeText = cstring(header.subarray(124, 136)).trim();
          let size = /^[0-7]+$/.test(sizeText) ? Number.parseInt(sizeText, 8) : Number.NaN;
          if (!Number.isSafeInteger(size)) throw damaged("a header in it cannot be read");
          const type = String.fromCharCode(header[156] ?? 0);
          const magic = header.subarray(257, 263).toString("latin1");
          const prefix = magic === "ustar\0" ? cstring(header.subarray(345, 500)) : "";
          const own = cstring(header.subarray(0, 100));
          const padding = (512 - (size % 512)) % 512;
          if (type === "x" || type === "L" || type === "K" || type === "g") {
            if (size > 1 << 20) throw damaged("an extended header is too large");
            state = { kind: "meta", type, remaining: size, padding, chunks: [] };
            continue;
          }
          const name = next.path ?? (prefix === "" ? own : `${prefix}/${own}`);
          const linkpath = next.linkpath ?? cstring(header.subarray(157, 257));
          if (next.size !== undefined) size = next.size;
          next = {};
          const rel = tree.name(name);
          if (type === "5") {
            await tree.directory(rel);
            continue;
          }
          if (type === "2") {
            await tree.link(rel, linkpath);
            continue;
          }
          if (type !== "0" && type !== "\0" && type !== "7") throw unpackable(name);
          const mode = Number.parseInt(cstring(header.subarray(100, 108)).trim() || "0", 8);
          const { handle } = await tree.file(rel, size, (mode & 0o111) !== 0);
          state = {
            kind: "file",
            remaining: size,
            padding: (512 - (size % 512)) % 512,
            handle,
          };
          if (size === 0) {
            await finishFile();
            state = { kind: "header" };
          }
          continue;
        }
        // A body: some bytes of a file, of a header that describes the next entry, or the padding after one.
        const take = Math.min(buffer.length, state.remaining);
        const part = buffer.subarray(0, take);
        buffer = buffer.subarray(take);
        if (state.kind === "file") await state.handle.write(part);
        else if (state.kind === "meta") state.chunks.push(Buffer.from(part));
        state.remaining -= take;
        if (state.remaining > 0) break;
        if (state.kind === "file") {
          await finishFile();
          state = { kind: "skip", remaining: state.padding };
        } else if (state.kind === "meta") {
          const body = Buffer.concat(state.chunks);
          if (state.type === "x") {
            const records = paxRecords(body);
            const size = records.size === undefined ? undefined : Number(records.size);
            next = {
              ...next,
              ...(records.path === undefined ? {} : { path: records.path }),
              ...(records.linkpath === undefined ? {} : { linkpath: records.linkpath }),
              ...(size !== undefined && Number.isSafeInteger(size) && size >= 0 ? { size } : {}),
            };
          } else if (state.type === "L") next = { ...next, path: cstring(body) };
          else if (state.type === "K") next = { ...next, linkpath: cstring(body) };
          state = { kind: "skip", remaining: state.padding };
        } else state = { kind: "header" };
      }
    }
  };

  // Kept here because Node 22 gives the pipeline's own "premature close" in place of the reason it was stopped for.
  let refused: Refused | undefined;
  try {
    await pipeline(
      createReadStream(archivePath),
      decompress(),
      (source: AsyncIterable<Buffer>) =>
        unpack(source).catch((error: unknown) => {
          if (error instanceof Refused) refused = error;
          throw error;
        }),
      { signal },
    );
  } catch (error) {
    if (state.kind === "file") await state.handle.close().catch(() => undefined);
    if (refused !== undefined) throw refused;
    if (signal.aborted) throw error;
    // The decompressor's own words ("unexpected end of file", "incorrect header check") are not for the person.
    throw damaged("it cannot be read to the end");
  }
  if (!finished && (state.kind === "file" || state.kind === "meta" || buffer.length > 0))
    throw damaged("it ends inside a file");
  await tree.verifyLinks();
}

// ---- zip ---------------------------------------------------------------------------------------------------------------

/** Unpacks a `.zip` (of Windows) into `root`; reads the archive from its file by ranges. */
export async function extractZip(
  archivePath: string,
  root: string,
  limits: TreeLimits,
  signal: AbortSignal,
  /** Only these files of the archive. */
  only?: (name: string) => boolean,
): Promise<void> {
  const tree = new Tree(root, limits, signal);
  const file = await open(archivePath, "r");
  try {
    const { size } = await file.stat();
    const tailLength = Math.min(size, 22 + 65535);
    const tail = Buffer.alloc(tailLength);
    await file.read(tail, 0, tailLength, size - tailLength);
    let end = -1;
    for (let i = tailLength - 22; i >= 0; i--)
      if (tail.readUInt32LE(i) === 0x06054b50) {
        end = i;
        break;
      }
    if (end === -1) throw damaged("no directory in it");
    const count = tail.readUInt16LE(end + 10);
    const directorySize = tail.readUInt32LE(end + 12);
    const directoryAt = tail.readUInt32LE(end + 16);
    if (count === 0xffff || directorySize === 0xffffffff || directoryAt === 0xffffffff)
      throw new Refused(
        "The archive is a zip64 file, which this application does not read. Nothing was installed.",
      );
    if (directoryAt + directorySize > size) throw damaged("its directory is outside it");
    const directory = Buffer.alloc(directorySize);
    await file.read(directory, 0, directorySize, directoryAt);
    let at = 0;
    for (let n = 0; n < count; n++) {
      if (at + 46 > directory.length || directory.readUInt32LE(at) !== 0x02014b50)
        throw damaged("a directory entry cannot be read");
      const madeBy = directory.readUInt16LE(at + 4);
      const flags = directory.readUInt16LE(at + 8);
      const method = directory.readUInt16LE(at + 10);
      const crc = directory.readUInt32LE(at + 16);
      const packed = directory.readUInt32LE(at + 20);
      const unpacked = directory.readUInt32LE(at + 24);
      const nameLength = directory.readUInt16LE(at + 28);
      const extraLength = directory.readUInt16LE(at + 30);
      const commentLength = directory.readUInt16LE(at + 32);
      const attributes = directory.readUInt32LE(at + 38);
      const local = directory.readUInt32LE(at + 42);
      const raw = directory.subarray(at + 46, at + 46 + nameLength).toString("utf8");
      at += 46 + nameLength + extraLength + commentLength;
      // Windows tools sometimes write the separator as a backslash; the checks below see the same name either way.
      const rel = tree.name(raw.replaceAll("\\", "/"));
      if (only !== undefined && !only(rel)) continue;
      const mode = madeBy >> 8 === 3 ? attributes >>> 16 : 0;
      if ((flags & 1) !== 0 || (mode & 0o170000) === 0o120000) throw unpackable(raw);
      if (raw.endsWith("/")) {
        await tree.directory(rel);
        continue;
      }
      if (method !== 0 && method !== 8)
        throw new Refused(
          "The archive uses a compression this application does not read. Nothing was installed.",
        );
      if (local + 30 > size) throw damaged("a file header cannot be read");
      const header = Buffer.alloc(30);
      await file.read(header, 0, 30, local);
      if (header.readUInt32LE(0) !== 0x04034b50) throw damaged("a file header cannot be read");
      const start = local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      if (start + packed > size) throw damaged("a file is outside it");
      const { handle } = await tree.file(rel, unpacked, (mode & 0o111) !== 0);
      let written = 0;
      let sum = 0;
      try {
        if (packed > 0) {
          const source = createReadStream(archivePath, { start, end: start + packed - 1 });
          let chunks: AsyncIterable<Buffer> = source;
          if (method === 8) {
            const inflater = createInflateRaw();
            source.on("error", (error) => inflater.destroy(error));
            source.pipe(inflater);
            chunks = inflater;
          }
          for await (const chunk of chunks) {
            written += chunk.length;
            if (written > unpacked) throw damaged("a file is longer than it states");
            sum = crc32(chunk, sum);
            await handle.write(chunk);
          }
        }
      } catch (error) {
        if (error instanceof Refused || signal.aborted) throw error;
        throw damaged("a file in it cannot be read");
      } finally {
        await handle.close();
      }
      if (written !== unpacked || sum !== crc)
        throw damaged("a file is not what the archive states");
    }
    await tree.verifyLinks();
  } finally {
    await file.close();
  }
}

export const extractTree = (
  kind: "tar.gz" | "tar.zst" | "zip",
  archivePath: string,
  root: string,
  limits: TreeLimits,
  signal: AbortSignal,
) =>
  kind === "zip"
    ? extractZip(archivePath, root, limits, signal)
    : extractTarGz(
        archivePath,
        root,
        limits,
        signal,
        kind === "tar.zst" ? createZstdDecompress : createGunzip,
      );
