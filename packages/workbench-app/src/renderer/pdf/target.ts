import { useSyncExternalStore } from "react";

/** How much of a passage a link carries (`&q=`): enough to find it on its page, short enough for an address. */
export const PASSAGE_QUOTE_LENGTH = 120;
/** The PDF the reader shows: a library reference (with the file when it holds several) or a file of the project. */
export type ReaderTarget =
  { readonly ref: string; readonly byteHash?: string } | { readonly path: string };

/** The address that opens the reader on `target`. Phase C wires the Open PDF buttons to this. */
export function readerHref(target: ReaderTarget): string {
  const query =
    "ref" in target
      ? new URLSearchParams({
          ref: target.ref,
          ...(target.byteHash === undefined ? {} : { file: target.byteHash }),
        })
      : new URLSearchParams({ path: target.path });
  return `#/reader?${query.toString()}`;
}

export function parseTarget(hash: string): ReaderTarget | undefined {
  const at = hash.indexOf("?");
  if (!hash.startsWith("#/reader") || at < 0) return undefined;
  const query = new URLSearchParams(hash.slice(at + 1));
  const ref = query.get("ref");
  const path = query.get("path");
  const file = query.get("file");
  if (ref !== null && ref !== "" && path === null)
    return { ref, ...(file === null || file === "" ? {} : { byteHash: file }) };
  if (path !== null && path !== "" && ref === null) return { path };
  return undefined;
}

/** The start of a passage's text as an address carries it: blanks collapsed, cut at a word, at most PASSAGE_QUOTE_LENGTH characters. */
export function passageQuote(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= PASSAGE_QUOTE_LENGTH) return flat;
  const cut = flat.slice(0, PASSAGE_QUOTE_LENGTH);
  const space = cut.lastIndexOf(" ");
  return space > PASSAGE_QUOTE_LENGTH / 2 ? cut.slice(0, space) : cut;
}

/** The reader address `base` with the page and the first words of the passage a grounded answer cites. */
export function passageHash(base: string, page: number, text: string): string {
  const quote = passageQuote(text);
  return `${base}&page=${page}${quote === "" ? "" : `&q=${encodeURIComponent(quote)}`}`;
}

/** The address of a passage of a reference; of the reference alone when its page is not known. */
export function passageHref(ref: string, page: number, quote: string): string {
  const base = readerHref({ ref });
  return Number.isSafeInteger(page) && page >= 1 ? passageHash(base, page, quote) : base;
}

/** The page an address asks for (`&page=N`, as a grounded answer's "Open source N at the passage" builds it); undefined when it names none. */
export function parsePage(hash: string): number | undefined {
  const at = hash.indexOf("?");
  if (!hash.startsWith("#/reader") || at < 0) return undefined;
  const value = new URLSearchParams(hash.slice(at + 1)).get("page");
  if (value === null || !/^\d+$/.test(value)) return undefined;
  const page = Number(value);
  return page >= 1 && Number.isSafeInteger(page) ? page : undefined;
}

/** The passage text an address asks to show (`&q=…`, a grounded answer's cited passage); undefined when it names none. */
export function parseQuote(hash: string): string | undefined {
  const at = hash.indexOf("?");
  if (!hash.startsWith("#/reader") || at < 0) return undefined;
  const value = new URLSearchParams(hash.slice(at + 1)).get("q")?.trim();
  return value === undefined || value === "" ? undefined : value;
}

/** The waiting document a reader path names (`inbox:D-0007`, Documents to review); undefined for any other target. */
export function inboxIdOf(target: ReaderTarget | undefined): string | undefined {
  return target !== undefined && "path" in target
    ? /^inbox:(D-\d+)$/.exec(target.path)?.[1]
    : undefined;
}

const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

/** The target in the address now; the same object while the address does not change. */
let last: { hash: string; target: ReaderTarget | undefined } = { hash: "", target: undefined };
const current = (): ReaderTarget | undefined => {
  const hash = window.location.hash;
  if (hash !== last.hash) last = { hash, target: parseTarget(hash) };
  return last.target;
};
export const useReaderTarget = (): ReaderTarget | undefined =>
  useSyncExternalStore(subscribe, current);

/** The page in the address now, and the address itself, so the same link opened again asks again. */
export const useReaderPage = (): {
  readonly page: number | undefined;
  readonly quote: string | undefined;
  readonly hash: string;
} => {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return { page: parsePage(hash), quote: parseQuote(hash), hash };
};
