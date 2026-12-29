import { lstat, readFile } from "node:fs/promises";
import { refusal } from "./errors.js";
import { errno } from "./file-io.js";

/** The bytes of a file, once it is known to be a regular file small enough to hold in memory. */
export async function readBounded(target: string, most: number): Promise<Buffer> {
  try {
    const stat = await lstat(target);
    if (!stat.isFile()) throw refusal("rejected", "not a file");
    if (stat.size > most) throw refusal("rejected", "file too large");
    return await readFile(target);
  } catch (error) {
    if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
    throw error;
  }
}

export function decodeText(bytes: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw refusal("rejected", "not UTF-8 text");
  }
}
