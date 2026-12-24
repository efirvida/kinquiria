/**
 * What was found in a PDF, kept on this computer by the hash of its bytes, so a paper opened again has its figures and its
 * contents at once. It is only a copy: without it the PDF is read again.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReaderObjects } from "./reader-objects.js";

/** Changes when what is found in the same bytes changes. */
const FORM = "2";
const MOST = 400;
const NAME = /^[0-9a-f]{64}\.\d+\.json$/;

export function keptObjects(folder: string) {
  const fileOf = (byteHash: string) => {
    const hex = /^sha256:([0-9a-f]{64})$/.exec(byteHash)?.[1];
    return hex === undefined ? undefined : join(folder, `${hex}.${FORM}.json`);
  };
  /** The oldest go when there are too many; nothing but its own files is touched. */
  async function prune() {
    const names = (await readdir(folder)).filter((name) => NAME.test(name));
    if (names.length <= MOST) return;
    const dated = await Promise.all(
      names.map(async (name) => ({ name, at: (await stat(join(folder, name))).mtimeMs })),
    );
    dated.sort((a, b) => a.at - b.at);
    for (const { name } of dated.slice(0, names.length - MOST))
      await rm(join(folder, name), { force: true });
  }
  return {
    async read(byteHash: string): Promise<ReaderObjects | undefined> {
      const file = fileOf(byteHash);
      if (file === undefined) return undefined;
      try {
        const found = JSON.parse(await readFile(file, "utf8")) as ReaderObjects;
        return Array.isArray(found.objects) && Array.isArray(found.headings) ? found : undefined;
      } catch {
        return undefined;
      }
    },
    /** A copy that cannot be written is one that is not kept: the reader does not hear of it. */
    async write(byteHash: string, found: ReaderObjects): Promise<void> {
      const file = fileOf(byteHash);
      if (file === undefined) return;
      try {
        await mkdir(folder, { recursive: true });
        const part = `${file}.${randomUUID()}.part`;
        await writeFile(part, JSON.stringify(found));
        await rename(part, file);
        await prune();
      } catch {
        // Nothing to do: the next session reads the PDF again.
      }
    },
  };
}
