import { useEffect, useSyncExternalStore } from "react";
import { previousLibraryHash } from "../../route";
import { parseTarget, type ReaderTarget, readerHref, useReaderTarget } from "./target";

/**
 * The PDFs open as tabs of the Library (reader.html), in the order they were opened. The address names the one
 * shown; the others live here, in the tab's own storage, so a reload keeps every tab.
 */
const KEY = "kinquiria.openPdfs";
const listeners = new Set<() => void>();
let cached: { raw: string; list: readonly ReaderTarget[] } = { raw: "", list: [] };

const read = (): readonly ReaderTarget[] => {
  let raw = "";
  try {
    raw = window.sessionStorage.getItem(KEY) ?? "";
  } catch {
    // Storage may be unavailable; the tabs then last until the reload.
  }
  if (raw === cached.raw) return cached.list;
  const list: ReaderTarget[] = [];
  try {
    for (const hash of JSON.parse(raw || "[]") as string[]) {
      const target = typeof hash === "string" ? parseTarget(hash) : undefined;
      if (target !== undefined) list.push(target);
    }
  } catch {
    // An unreadable list is an empty one.
  }
  cached = { raw, list };
  return list;
};

const write = (list: readonly ReaderTarget[]): void => {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(list.map(readerHref)));
  } catch {
    // See read().
  }
  for (const listener of listeners) listener();
};

export const sameTarget = (a: ReaderTarget, b: ReaderTarget): boolean => readerHref(a) === readerHref(b);

/** Every PDF open now, including the one the address names (which is remembered as soon as it is seen). */
export function useOpenPdfs(): { readonly tabs: readonly ReaderTarget[]; readonly active: ReaderTarget | undefined } {
  const stored = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
  );
  const active = useReaderTarget();
  const known = active === undefined || stored.some((target) => sameTarget(target, active));
  useEffect(() => {
    if (active !== undefined && !known) write([...read(), active]);
  }, [active, known]);
  return { tabs: known || active === undefined ? stored : [...stored, active], active };
}

/** Close a tab. The one shown returns to the Library page the person came from; the others just go. */
export function closePdf(target: ReaderTarget): void {
  const shown = parseTarget(window.location.hash);
  write(read().filter((other) => !sameTarget(other, target)));
  if (shown !== undefined && sameTarget(shown, target)) window.location.hash = previousLibraryHash();
}

/** A different project starts with no PDF open. */
export function forgetOpenPdfs(): void {
  write([]);
}
