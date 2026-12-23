/**
 * The project's ledgers, read for the Ledger page (ADR-0056 decision 9, B1). Each library keeps a ledger under its root
 * (ADR-0016); the claims of all of them are listed, a claim id held by two being the first library's on the path. Read
 * only: no ledger is created and none is written. A ledger's journal is watched while a view reads it, and `changed`
 * says when a commit or a recovery touched it.
 */
import { existsSync, type FSWatcher, watch as fsWatch } from "node:fs";
import { join } from "node:path";
import { ClaimBook, type ClaimDetail, type ClaimRow, countClaims } from "@kinquiria/ledger";
import { MethodError } from "./errors.js";
import type { Methods } from "./methods.js";

/** A person reads a sentence, not a file: the longest text served for a claim, a reason or a quote. */
const MAX_TEXT = 2000;
const DEBOUNCE_MS = 200;

const cut = (text: string): string =>
  text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;

export interface LedgerServiceOptions {
  /** The folders that may hold a ledger, in path order. */
  readonly roots: () => readonly string[];
  /** The journal of a ledger changed. */
  readonly changed: () => void;
  /** `false` never starts a watcher. */
  readonly watch?: boolean;
  /** Replaces `fs.watch`, as the files service's option does. */
  readonly watchFn?: typeof fsWatch;
}

const shortened = <T extends { text: string }>(row: T): T => ({ ...row, text: cut(row.text) });

export function createLedgerService(options: LedgerServiceOptions) {
  const watchers = new Map<string, { folder: string; watcher: FSWatcher }>();
  let timer: NodeJS.Timeout | undefined;
  const touched = () => {
    clearTimeout(timer);
    timer = setTimeout(options.changed, DEBOUNCE_MS);
    timer.unref();
  };
  /**
   * Watches the journal folder of each ledger that is read, or the library's own folder until it has one, so the first
   * claim a project records reaches an open page; a root that left the path is let go.
   */
  const follow = (roots: readonly string[]) => {
    if (options.watch === false) return;
    const letGo = (root: string) => {
      watchers.get(root)?.watcher.close();
      watchers.delete(root);
    };
    for (const root of [...watchers.keys()]) if (!roots.includes(root)) letGo(root);
    for (const root of roots) {
      const journal = join(root, "ledger");
      const folder = existsSync(journal) ? journal : root;
      if (watchers.get(root)?.folder === folder) continue;
      letGo(root);
      if (!existsSync(folder)) continue;
      try {
        const watcher = (options.watchFn ?? fsWatch)(folder, { persistent: false }, (_, name) => {
          if (folder === journal || name === "ledger") touched();
        });
        watcher.on("error", () => {
          if (watchers.get(root)?.watcher === watcher) letGo(root);
        });
        watchers.set(root, { folder, watcher });
      } catch {
        // A platform or a folder that cannot be watched has no change events; reading still works.
      }
    }
  };

  const open = async (): Promise<ClaimBook[]> => {
    const roots = options.roots();
    follow(roots);
    const books: ClaimBook[] = [];
    for (const root of roots) {
      const book = await ClaimBook.open(root);
      if (book !== undefined) books.push(book);
    }
    return books;
  };

  /** The ids of the claims that rest on each reference, by qualified ref: a library's ledger names its own sources. */
  const claimsByReference = async (
    libraries: readonly { readonly id: string; readonly root: string }[],
  ): Promise<ReadonlyMap<string, readonly string[]>> => {
    const found = new Map<string, readonly string[]>();
    for (const { id, root } of libraries) {
      const book = await ClaimBook.open(root);
      for (const [sourceId, claims] of book?.claimsBySource() ?? [])
        found.set(`${id}:${sourceId}`, claims);
    }
    return found;
  };

  return {
    claimsByReference,

    /** The claims that rest on one reference, with the state of each check. */
    async claimsOn(
      libraries: readonly { readonly id: string; readonly root: string }[],
      qualifiedRef: string,
    ): Promise<Methods["library.source.uses"]["result"]["claims"]> {
      const library = libraries.find(({ id }) => qualifiedRef.startsWith(`${id}:`));
      const book = library === undefined ? undefined : await ClaimBook.open(library.root);
      if (library === undefined || book === undefined) return [];
      const ids = book.claimsBySource().get(qualifiedRef.slice(library.id.length + 1)) ?? [];
      const claims = await Promise.all(ids.map((id) => book.claim(id)));
      return claims.flatMap((claim) =>
        claim === undefined ? [] : [{ id: claim.id, text: cut(claim.text), states: claim.states }],
      );
    },

    async claims(): Promise<Methods["ledger.claims"]["result"]> {
      const books = await open();
      const rows: ClaimRow[] = [];
      const kinds: Record<string, number> = {};
      let truncated = false;
      for (const book of books) {
        const read = await book.claims();
        truncated ||= read.truncated;
        for (const row of read.rows) if (!rows.some((seen) => seen.id === row.id)) rows.push(row);
        for (const [kind, count] of Object.entries(book.kinds()))
          kinds[kind] = (kinds[kind] ?? 0) + count;
      }
      return {
        truncated,
        claims: rows.map(shortened),
        counts: countClaims(rows, kinds),
      };
    },

    async claim(id: string): Promise<Methods["ledger.claim"]["result"]> {
      for (const book of await open()) {
        const found: ClaimDetail | undefined = await book.claim(id);
        if (found === undefined) continue;
        return {
          ...shortened(found),
          evidence: found.evidence.map((line) => ({
            ...line,
            ...(line.quote === undefined ? {} : { quote: cut(line.quote) }),
          })),
          checks: found.checks.map((line) => ({ ...line, reason: cut(line.reason) })),
          findingList: found.findingList.map((line) => ({ ...line, reason: cut(line.reason) })),
        };
      }
      throw new MethodError("not_found", `no claim ${id}`);
    },

    close(): void {
      clearTimeout(timer);
      for (const { watcher } of watchers.values()) watcher.close();
      watchers.clear();
    },
  };
}
