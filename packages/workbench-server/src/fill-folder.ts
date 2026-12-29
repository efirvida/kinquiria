/** The one way in which a folder is copied, inside the project or into it from outside. */
import { cp, lstat, rm } from "node:fs/promises";
import { basename } from "node:path";

/**
 * Puts in `to`, a folder that was made empty for it, what `from` has. Links and what is of Git stay out. When something cannot
 * be read or does not fit nothing stays: half a folder would look as if it were whole.
 */
export async function fillFolder(from: string, to: string): Promise<void> {
  try {
    await cp(from, to, {
      recursive: true,
      filter: async (one) => basename(one) !== ".git" && !(await lstat(one)).isSymbolicLink(),
    });
  } catch (error) {
    await rm(to, { recursive: true, force: true });
    throw error;
  }
}
