/**
 * The Library view's read and write methods. Everything here calls `packages/library` and
 * `packages/harness`; the only logic of its own is presentation (rows, details, what differs).
 * The project directory is the harness workspace, so a library root outside it is not usable.
 */
import type { LibraryServiceOptions } from "./library-common.js";
import { createLibraryExchange } from "./library-exchange.js";
import { createLibraryInbox } from "./library-inbox.js";
import { createLibraryRemoval } from "./library-removal.js";
import { createLibraryShelves } from "./library-shelves.js";
import { createLibrarySources } from "./library-sources.js";

export type { LibraryServiceOptions } from "./library-common.js";

export function createLibraryService(options: LibraryServiceOptions) {
  const shelves = createLibraryShelves(options);
  const removal = createLibraryRemoval(options, shelves);
  const inbox = createLibraryInbox(options, shelves, removal);
  const sources = createLibrarySources(options, shelves);
  return {
    ...sources.methods,
    ...shelves.methods,
    ...inbox.methods,
    ...removal.methods,
    /** A whole library as a file. */
    file: createLibraryExchange(options, shelves),
  };
}
export type LibraryService = ReturnType<typeof createLibraryService>;
