/**
 * One .zip of a folder's files. The format as every program reads it: each file deflated, its name in UTF-8. Without the
 * extension for large files (zip64), which some programs do not open: over the limits there is no .zip, and the folder stays.
 */
import { open } from "node:fs/promises";
import { join } from "node:path";
import { crc32, createDeflateRaw } from "node:zlib";

export const ZIP_LIMITS = { bytes: 0xffff_ffff, files: 0xffff } as const;
const UTF8 = 0x0800;
const DEFLATED = 8;
/** Bytes that a file can grow when it does not compress, with its headers. */
const spare = (name: number) => 256 + 2 * name;

/** Whether it fits even if nothing compresses. */
export function fitsInZip(
  files: readonly { readonly path: string; readonly bytes: number }[],
): boolean {
  const total = files.reduce(
    (sum, { path, bytes }) =>
      sum + bytes + Math.ceil(bytes / 1000) + spare(Buffer.byteLength(path)),
    64,
  );
  return files.length < ZIP_LIMITS.files && total < ZIP_LIMITS.bytes;
}

/** The date as the format keeps it: two seconds at a time, and none before 1980. */
function dosDate(at: Date): number {
  const date = ((Math.max(at.getFullYear(), 1980) - 1980) << 9) | ((at.getMonth() + 1) << 5);
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  return (((date | at.getDate()) << 16) | time) >>> 0;
}

/** Writes `paths` of `folder` in the file `target`, under the folder `inside`. */
export async function writeZip(
  target: string,
  folder: string,
  paths: readonly string[],
  options: {
    readonly inside: string;
    readonly at: Date;
    readonly signal?: AbortSignal;
    /** Where the bytes of a path are, when they are not in the folder. */
    readonly from?: ReadonlyMap<string, string>;
  },
): Promise<void> {
  const out = await open(target, "w");
  const stamp = dosDate(options.at);
  const central: Buffer[] = [];
  let end = 0;
  const put = async (bytes: Buffer) => {
    await out.write(bytes, 0, bytes.length, end);
    end += bytes.length;
  };
  try {
    for (const path of paths) {
      options.signal?.throwIfAborted();
      const name = Buffer.from(`${options.inside}/${path}`);
      const start = end;
      // What is the same in both headers: version, flags, method, date, then what is known at the end.
      const common = Buffer.alloc(26);
      common.writeUInt16LE(20, 0);
      common.writeUInt16LE(UTF8, 2);
      common.writeUInt16LE(DEFLATED, 4);
      common.writeUInt32LE(stamp, 6);
      common.writeUInt16LE(name.length, 22);
      const local = () => Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, name]);
      await put(local());
      const from = end;
      let crc = 0;
      let size = 0;
      const source = await open(options.from?.get(path) ?? join(folder, path), "r");
      try {
        const deflated = source
          .createReadStream({ autoClose: false })
          .on("data", (chunk) => {
            crc = crc32(chunk, crc);
            size += chunk.length;
          })
          .on("error", (error) => deflated.destroy(error))
          .pipe(createDeflateRaw());
        for await (const chunk of deflated) {
          options.signal?.throwIfAborted();
          await put(chunk as Buffer);
        }
      } finally {
        await source.close();
      }
      common.writeUInt32LE(crc, 10);
      common.writeUInt32LE(end - from, 14);
      common.writeUInt32LE(size, 18);
      const known = local();
      await out.write(known, 0, known.length, start);
      const tail = Buffer.alloc(14);
      // Its place among the others; the attributes say nothing.
      tail.writeUInt32LE(start, 10);
      central.push(
        Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, tail, name]),
      );
    }
    const at = end;
    for (const one of central) await put(one);
    const last = Buffer.alloc(22);
    last.write("PK\x05\x06", "latin1");
    last.writeUInt16LE(paths.length, 8);
    last.writeUInt16LE(paths.length, 10);
    last.writeUInt32LE(end - at, 12);
    last.writeUInt32LE(at, 16);
    await put(last);
  } finally {
    await out.close();
  }
}
