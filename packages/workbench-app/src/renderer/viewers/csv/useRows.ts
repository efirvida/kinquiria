import { useEffect, useState } from "react";
import { messageOf } from "../../bridge/bridge";
import type { DocumentHandle, HostApi } from "../types";
import type { Rows } from "./sheet";

const PAGE = 5000;

/**
 * The rows of a table that is too large to be offered whole, page after page until all of them are here (ADR-0072
 * decision 9). It is `total` long from the start, so the table has its size and every row its place.
 */
export function useRows(
  host: HostApi,
  document: DocumentHandle,
  total: number,
  enabled: boolean,
): { rows: Rows; error: string | undefined } {
  const [rows, setRows] = useState<Rows>([]);
  const [error, setError] = useState<string>();
  const { path, revision } = document;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const all: (readonly string[] | undefined)[] = Array.from({ length: total });
    setRows(all.slice());
    setError(undefined);
    void (async () => {
      let shown = 0;
      for (let from = 0; from < total; from += PAGE) {
        const page = await host.request("files.rows", { path, from, count: PAGE });
        // The file changed meanwhile: the document is read again, and this starts over with it.
        if (!live || page.revision !== revision) return;
        for (const [at, row] of page.rows.entries()) all[from + at] = row;
        // The first page is shown at once; the rest in larger and larger steps, so the table is not drawn at every page.
        if (from === 0 || from >= shown * 2 || from + PAGE >= total) {
          shown = from;
          setRows(all.slice());
        }
      }
    })().catch((failure: unknown) => live && setError(messageOf(failure)));
    return () => {
      live = false;
    };
  }, [host, path, revision, total, enabled]);
  return { rows, error };
}
