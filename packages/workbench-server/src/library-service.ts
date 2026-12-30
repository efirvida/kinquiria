/**
 * The Library view's read and write methods. Everything here calls `packages/library` and
 * `packages/harness`; the only logic of its own is presentation (rows, details, what differs).
 * The project directory is the harness workspace, so a library root outside it is not usable.
 */
import { type InboxRecord, inboxRecords } from "@kinquiria/library";
import { MethodError } from "./errors.js";
import { inTurn } from "./in-turn.js";
import type { LibraryServiceOptions } from "./library-common.js";
import { createLibraryExchange } from "./library-exchange.js";
import { createLibraryInbox } from "./library-inbox.js";
import { createLibraryRemoval } from "./library-removal.js";
import { createLibraryShelves } from "./library-shelves.js";
import { createLibrarySources } from "./library-sources.js";

import type { Methods } from "./protocol.js";

export type { LibraryServiceOptions } from "./library-common.js";

/** The libraries that change while several documents are worked on are told once, at the end. */
function createQuiet(changed: LibraryServiceOptions["changed"]) {
  let held: Set<string> | undefined;
  return {
    changed: (libraryId: string) => {
      if (held === undefined) changed(libraryId);
      else held.add(libraryId);
    },
    /** One after another; what one of them refuses does not stop the others. */
    async each(
      ids: readonly string[],
      act: (id: string) => Promise<unknown>,
    ): Promise<Methods["imports.promoteMany"]["result"]> {
      const outer = held;
      const mine = outer ?? new Set<string>();
      held = mine;
      const results: Methods["imports.promoteMany"]["result"]["results"][number][] = [];
      try {
        for (const id of ids)
          try {
            await act(id);
            results.push({ id });
          } catch (failure) {
            if (!(failure instanceof MethodError)) throw failure;
            const { code, message, said } = failure;
            results.push({
              id,
              refused: { code, message, ...(said === undefined ? {} : { said }) },
            });
          }
      } finally {
        if (outer === undefined) {
          held = undefined;
          for (const libraryId of mine) changed(libraryId);
        }
      }
      return { results };
    },
  };
}

export function createLibraryService(given: LibraryServiceOptions) {
  const quiet = createQuiet(given.changed);
  const options: LibraryServiceOptions = { ...given, changed: quiet.changed };
  const shelves = createLibraryShelves(options);
  const removal = createLibraryRemoval(options, shelves);
  const inbox = createLibraryInbox(options, shelves, removal);
  const sources = createLibrarySources(options, shelves);
  /** The documents that an addition of several read at its start. */
  const snapshots = new Set<Map<string, InboxRecord>>();
  const turn = inTurn();
  /** What changes a document waits for what is being done with another, and no addition goes on with what it was before. */
  const alone = <T>(id: string, work: () => T | Promise<T>): Promise<T> =>
    turn(async () => {
      try {
        return await work();
      } finally {
        for (const records of snapshots) records.delete(id);
      }
    });
  /** Whatever was said of its PDF, a document that went to a library, or away, takes with it what came with it. */
  const leaving = async <T>(id: string, work: () => T | Promise<T>): Promise<T> => {
    try {
      return await work();
    } finally {
      await options.left?.([id]);
    }
  };
  /** As `leaving`, for many: where they went is read once, after the last. */
  const leavingAll = async <T>(ids: readonly string[], work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } finally {
      await options.left?.(ids);
    }
  };
  const one =
    <P extends { readonly id: string }, T>(work: (params: P) => T | Promise<T>) =>
    (params: P) =>
      alone(params.id, () => work(params));
  return {
    ...sources.methods,
    ...shelves.methods,
    ...inbox.methods,
    ...removal.methods,
    importsUpdate: one(inbox.methods.importsUpdate),
    importsSettle: one(inbox.methods.importsSettle),
    importsKeepApart: one(inbox.methods.importsKeepApart),
    importsPromote: one((params: Methods["imports.promote"]["params"]) =>
      leaving(params.id, () => inbox.methods.importsPromote(params)),
    ),
    importsDiscard: one((params: Methods["imports.discard"]["params"]) =>
      leaving(params.id, () => removal.methods.importsDiscard(params)),
    ),
    importsPromoteMany({ ids, libraryId }: Methods["imports.promoteMany"]["params"]) {
      const location = shelves.writable(libraryId);
      const records = new Map(
        inboxRecords(options.projectDir).map((record) => [record.document.id, record]),
      );
      snapshots.add(records);
      return leavingAll(ids, () =>
        quiet
          .each([...new Set(ids)], (id) =>
            alone(id, () => inbox.methods.importsPromote({ id, libraryId }, { location, records })),
          )
          .finally(() => snapshots.delete(records)),
      );
    },
    importsJoinMany({ ids }: Methods["imports.joinMany"]["params"]) {
      const rows = new Map(inbox.methods.importsList().documents.map((row) => [row.id, row]));
      return leavingAll(ids, () =>
        quiet.each([...new Set(ids)], (id) =>
          alone(id, () => inbox.methods.joinToReference(id, rows.get(id)?.heldBy)),
        ),
      );
    },
    importsDiscardMany({ ids }: Methods["imports.discardMany"]["params"]) {
      return leavingAll(ids, () =>
        quiet.each(ids, (id) => alone(id, () => removal.methods.importsDiscard({ id }))),
      );
    },
    /** A whole library as a file. */
    file: createLibraryExchange(options, shelves),
  };
}
export type LibraryService = ReturnType<typeof createLibraryService>;
