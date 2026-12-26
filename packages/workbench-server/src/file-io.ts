/**
 * Two small things the services that touch files all need: the code of a system error, and the hash of a
 * file read as a stream. Each was written again in every module that needed it.
 */
import { createHash } from "node:crypto";
import { open } from "node:fs/promises";

/** The code of a system error (`ENOENT`, `ENOTDIR`, ...), or nothing when the value is not one. */
export const errno = (error: unknown): string | undefined =>
  (error as NodeJS.ErrnoException | undefined)?.code;

/** `sha256:` and the hex of a file's bytes, read as a stream: the file is never held whole in memory. */
export async function sha256OfFile(target: string): Promise<string> {
  const hash = createHash("sha256");
  const handle = await open(target, "r");
  try {
    for await (const chunk of handle.createReadStream()) hash.update(chunk as Buffer);
  } finally {
    await handle.close();
  }
  return `sha256:${hash.digest("hex")}`;
}
