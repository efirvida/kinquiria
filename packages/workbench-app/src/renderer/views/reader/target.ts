import { useSyncExternalStore } from "react";

/** The PDF the reader shows: a library reference (with the file when it holds several) or a file of the project. */
export type ReaderTarget =
  | { readonly ref: string; readonly byteHash?: string }
  | { readonly path: string };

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

/** The page an address asks for (`&page=N`, as a grounded answer's "Open source N at the passage" builds it); undefined when it names none. */
export function parsePage(hash: string): number | undefined {
  const at = hash.indexOf("?");
  if (!hash.startsWith("#/reader") || at < 0) return undefined;
  const value = new URLSearchParams(hash.slice(at + 1)).get("page");
  if (value === null || !/^\d+$/.test(value)) return undefined;
  const page = Number(value);
  return page >= 1 && Number.isSafeInteger(page) ? page : undefined;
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
export const useReaderPage = (): { readonly page: number | undefined; readonly hash: string } => {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return { page: parsePage(hash), hash };
};
