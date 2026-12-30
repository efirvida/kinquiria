/** References of another program, with their PDFs, as documents to review: what every import of a reference manager shares. */
import { type InboxDraft, ingest, sha256Bytes } from "@kinquiria/library";
import type { BroughtService, Brought as With } from "./brought.js";
import { refusal } from "./errors.js";

/** How many documents, with their PDFs, are in memory at once. */
const AT_ONCE = 20;

/** Keeps documents to review for a library, and says which were there already. */
export type Hold = (
  libraryId: string,
  drafts: readonly InboxDraft[],
) => Promise<{
  documentIds: readonly string[];
  existing: number;
  /** How many PDFs are held, or in a library, that were not before. */
  pdfs: number;
}>;

export interface Brought {
  /** The references read, and how many of them were waiting already. */
  documents: number;
  alreadyInInbox: number;
  pdfs: number;
  /** The titles of those whose PDF could not be copied. */
  withoutPdf: string[];
  /** The notes and marks that were not here. */
  notes: number;
  /** How many were not read, because the person stopped it. */
  left?: number;
}

/** One reading of another program at a time: how far it is, and its end when the person asks for it. */
export interface Bringing {
  begin<T>(work: (going: Going) => Promise<T>): Promise<T>;
  stop(): void;
}
export interface Going {
  readonly over: AbortSignal;
  said(done: number, total: number): void;
}
export function createBringing(tell: (done: number, total: number) => void): Bringing {
  let going: AbortController | undefined;
  return {
    async begin(work) {
      if (going !== undefined)
        throw refusal("rejected", "Another library is being read. Wait for it, or stop it.");
      const mine = new AbortController();
      going = mine;
      try {
        return await work({ over: mine.signal, said: tell });
      } finally {
        going = undefined;
      }
    },
    stop: () => going?.abort(),
  };
}

/** A copy of a PDF: only a PDF is taken, whatever the other program says that the file is. */
export const isPdf = (bytes: Buffer): boolean => bytes.subarray(0, 1024).includes("%PDF-");

/**
 * Each item becomes a document with the rules of any other import: a title never joins two works. `pdfsOf` is asked for a few
 * items at a time, and answers for each that has a PDF with its bytes, or with nothing when it could not be copied.
 */
export async function bringReferences<Item>(options: {
  readonly items: readonly Item[];
  /** Where they came from, as the person reads it. */
  readonly source: string;
  readonly libraryId: string;
  readonly hold: Hold;
  readonly keep: BroughtService["keep"];
  readonly going: Going;
  /** What the person made around the reference there; nothing when it is not asked for. */
  withIt?(item: Item): With;
  /** The reference in CSL. */
  cslOf(item: Item): Readonly<Record<string, unknown>>;
  pdfsOf(items: readonly Item[]): Promise<ReadonlyMap<Item, Buffer | undefined>>;
}): Promise<Brought> {
  const { items, source, libraryId, going } = options;
  const done: Brought = { documents: 0, alreadyInInbox: 0, pdfs: 0, withoutPdf: [], notes: 0 };
  for (let from = 0; from < items.length; from += AT_ONCE) {
    if (going.over.aborted) return { ...done, left: items.length - from };
    going.said(from, items.length);
    const some = items.slice(from, from + AT_ONCE);
    const files = await options.pdfsOf(some);
    const read: Item[] = [];
    const drafts = some.flatMap((item): InboxDraft[] => {
      const ingested = ingest("csl-json", JSON.stringify([options.cslOf(item)]), {
        inputName: source,
      });
      const [entry] = ingested.entries;
      if (entry === undefined) return [];
      read.push(item);
      const bytes = files.get(item);
      if (bytes === undefined && files.has(item))
        done.withoutPdf.push(entry.fields.title ?? source);
      return [
        {
          format: "csl-json",
          source,
          libraryId,
          adapterVersion: ingested.adapterVersion,
          payloadHash: ingested.payloadHash,
          entry,
          ...(bytes === undefined ? {} : { bytes }),
        },
      ];
    });
    const held = await options.hold(libraryId, drafts);
    done.documents += held.documentIds.length;
    done.alreadyInInbox += held.existing;
    done.pdfs += held.pdfs;
    const { withIt } = options;
    if (withIt !== undefined)
      done.notes += await options.keep(
        new Map(
          held.documentIds.flatMap((id, at) => {
            const item = read[at];
            if (item === undefined) return [];
            const bytes = files.get(item);
            const pdf = bytes === undefined ? {} : { pdf: sha256Bytes(bytes) };
            return [[id, { ...withIt(item), ...pdf }] as const];
          }),
        ),
      );
  }
  return done;
}
