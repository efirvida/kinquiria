import { type ChartFile, chartTablePath } from "@kinquiria/formats";
import { useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { putInManuscript } from "../../ui/into-manuscript";
import type { ViewerProps } from "../types";

/** The table of a chart: it is written again after each save, and goes to a manuscript with its origin. */
export function useChartTable(
  chart: ChartFile,
  document: ViewerProps["document"],
  host: ViewerProps["host"],
  /** The chart has values to write. */
  ready: boolean,
) {
  const { t } = useLingui();
  const [saved, setSaved] = useState<string>();
  const [failure, setFailure] = useState<string>();
  /** Somebody changed the table after it was written, so it was left as it is. */
  const [changedByHand, setChangedByHand] = useState(false);
  const latest = useRef(document);
  latest.current = document;
  const writeTable = useCallback(
    async (replace: boolean) => {
      const open = latest.current;
      setFailure(undefined);
      try {
        const table = await host.request("charts.table", {
          path: open.path,
          ...(replace ? { replace: true } : {}),
        });
        setChangedByHand(table.changed === true);
        setSaved(table.changed ? undefined : table.path);
      } catch (error) {
        setFailure(messageOf(error));
      }
    },
    [host],
  );
  // Who comes back to a chart with its table finds what can be done with it, as after the save.
  const opened = useRef({ table: chart.table, dirty: document.dirty, path: document.path });
  useEffect(() => {
    const { table, dirty, path } = opened.current;
    if (table === undefined || dirty) return;
    let gone = false;
    const target = chartTablePath(path);
    host.request("files.read2", { path: target }).then(
      ({ revision }) => {
        if (!gone && revision === table && !latest.current.dirty) setSaved(target);
      },
      () => undefined, // it was deleted or renamed: the chart is saved again
    );
    return () => {
      gone = true;
    };
  }, [host]);
  const toManuscript = async () => {
    setFailure(undefined);
    try {
      const [x, y] = [chart.x.label || "x", chart.y.label || "y"];
      const table = { path: document.path, title: t`${y} against ${x}` };
      await putInManuscript(
        host.request,
        async () => ({
          kind: "table",
          chosen: (await host.request("charts.keep", table)).reference,
        }),
        host.insertInto,
      );
    } catch (error) {
      setFailure(messageOf(error));
    }
  };
  const wasDirty = useRef(document.dirty);
  useEffect(() => {
    const before = wasDirty.current;
    wasDirty.current = document.dirty;
    if (before && !document.dirty && !document.conflict && document.failure === undefined && ready)
      void writeTable(false);
  }, [document.dirty, document.conflict, document.failure, ready, writeTable]);
  return { saved, failure, changedByHand, setSaved, setFailure, writeTable, toManuscript };
}
