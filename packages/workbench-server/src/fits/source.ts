/** The bytes of a FITS file, read where it is a piece at a time; one that is packed whole (`.fits.gz`) is held in memory. */
import { type FileHandle, open } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

/** What is wrong with a file, or with what was asked of it; the service says it in words. */
export type FitsReason = "not" | "short" | "kind" | "large";
export class FitsTrouble extends Error {
  constructor(
    readonly reason: FitsReason,
    readonly what = "",
  ) {
    super(reason);
  }
}

/** The most a packed file may hold. */
const MOST_UNPACKED = 500 * 1024 * 1024;
const unpack = promisify(gunzip);
/** The last one that was unpacked: a page of a table, or a step nearer, is asked of the same file a moment later. */
let last:
  | { readonly of: string; readonly whole: Promise<Buffer>; forget: NodeJS.Timeout }
  | undefined;
const KEPT_MS = 60_000;

/** The whole file, unpacked once for all who ask for it while it is the same. */
function unpacked(file: FileHandle, of: string, size: number): Promise<Buffer> {
  if (last?.of === of) {
    last.forget.refresh();
    return last.whole;
  }
  clearTimeout(last?.forget);
  const whole = fill(file, 0, size).then((bytes) =>
    unpack(bytes, { maxOutputLength: MOST_UNPACKED }).catch((error: NodeJS.ErrnoException) => {
      throw new FitsTrouble(error.code === "ERR_BUFFER_TOO_LARGE" ? "large" : "short");
    }),
  );
  const mine = {
    of,
    whole,
    forget: setTimeout(() => {
      if (last === mine) last = undefined;
    }, KEPT_MS).unref(),
  };
  last = mine;
  whole.catch(() => {
    if (last === mine) last = undefined;
  });
  return whole;
}

export interface FitsSource {
  readonly size: number;
  read(at: number, length: number): Promise<Buffer>;
}

async function fill(file: FileHandle, at: number, length: number): Promise<Buffer> {
  const bytes = Buffer.allocUnsafe(length);
  let have = 0;
  while (have < length) {
    const { bytesRead } = await file.read(bytes, have, length - have, at + have);
    if (bytesRead === 0) throw new FitsTrouble("short");
    have += bytesRead;
  }
  return bytes;
}

/** Opens the file, gives it to `work`, and closes it whatever happens. */
export async function withSource<T>(
  path: string,
  work: (source: FitsSource) => Promise<T>,
): Promise<T> {
  const file = await open(path, "r");
  try {
    const { size, mtimeMs, ino } = await file.stat();
    const head = size < 2 ? Buffer.alloc(2) : await fill(file, 0, 2);
    if (head[0] !== 0x1f || head[1] !== 0x8b)
      return await work({ size, read: (at, length) => fill(file, at, length) });
    if (size > MOST_UNPACKED) throw new FitsTrouble("large");
    const whole = await unpacked(file, `${path}\0${size}\0${mtimeMs}\0${ino}`, size);
    return await work({
      size: whole.length,
      read: async (at, length) => {
        if (at + length > whole.length) throw new FitsTrouble("short");
        // It is at hand: the others are let through, as they are while a disk is read.
        await new Promise(setImmediate);
        return whole.subarray(at, at + length);
      },
    });
  } finally {
    await file.close();
  }
}
