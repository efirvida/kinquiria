import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import type { SourceRow } from "./types";

export type SourceParams = Omit<Methods["library.sources"]["params"], "offset" | "limit">;

const FIRST = 100;
/** The most rows `library.sources` gives in one answer. */
const PAGE = 500;

/** Every row the parameters give, not only the ones that were scrolled to. */
export async function allSourceRows(
  bridge: ReturnType<typeof useBridge>,
  params: SourceParams,
): Promise<readonly SourceRow[]> {
  const rows: SourceRow[] = [];
  for (;;) {
    const page = await bridge.request("library.sources", {
      ...params,
      offset: rows.length,
      limit: PAGE,
    });
    rows.push(...page.rows);
    if (page.rows.length === 0 || rows.length >= page.total) return rows;
  }
}

/**
 * The rows of the references table, read as the person scrolls. A change of the library reads again as many rows as
 * were on screen, and replaces them together, so the table never jumps to its first page.
 */
export function useSourceRows(params: SourceParams) {
  const bridge = useBridge();
  const key = JSON.stringify(params);
  const [state, setState] = useState<{
    key: string;
    rows: readonly SourceRow[];
    total: number;
    error?: string;
  }>();
  const [wanted, setWanted] = useState(FIRST);
  const [revision, setRevision] = useState(0);
  const lastKey = useRef(key);
  useEvent("library.changed", () => setRevision((value) => value + 1));
  useEvent("reading.changed", () => {
    if (params.reading !== undefined) setRevision((value) => value + 1);
  });
  useEvent("project.changed", () => setRevision((value) => value + 1));

  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` asks again after a change
  useEffect(() => {
    let current = true;
    const asked = lastKey.current === key ? wanted : FIRST;
    if (lastKey.current !== key) {
      lastKey.current = key;
      setWanted(FIRST);
    }
    const read = async (attempt: number): Promise<void> => {
      try {
        const rows: SourceRow[] = [];
        let total = 0;
        do {
          const page = await bridge.request("library.sources", {
            ...(JSON.parse(key) as SourceParams),
            offset: rows.length,
            limit: Math.min(PAGE, asked - rows.length),
          });
          rows.push(...page.rows);
          total = page.total;
          if (page.rows.length === 0) break;
        } while (current && rows.length < Math.min(asked, total));
        if (current) setState({ key, rows, total });
      } catch (failure) {
        if (!current) return;
        // The data changed while it was being read: ask again, as `useRequest` does.
        if ((failure as { code?: unknown } | null)?.code === "project_changed" && attempt < 3)
          return read(attempt + 1);
        setState((before) => ({
          key,
          rows: before?.key === key ? before.rows : [],
          total: before?.key === key ? before.total : 0,
          error: messageOf(failure),
        }));
      }
    };
    void read(0);
    return () => {
      current = false;
    };
  }, [bridge, key, wanted, revision]);

  const more = useCallback(() => setWanted((value) => value + FIRST), []);
  return {
    rows: state?.rows ?? [],
    /** Undefined until the first answer. */
    total: state?.total,
    error: state?.error,
    /** The rows on screen answer another question: the new ones are on their way. */
    stale: state !== undefined && state.key !== key,
    more,
  };
}
