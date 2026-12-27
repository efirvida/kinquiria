import { type Area, type ChartFile, figureOf } from "@kinquiria/formats";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import type { ViewerProps } from "../types";
import { chartOfPart } from "./chart-of-part";
import { useChartPicture } from "./useChartPicture";

/** A figure with several charts, one of which is being chosen: for this file, or for another one. */
export function useChartPart(chart: ChartFile, path: string, host: ViewerProps["host"]) {
  const { t } = useLingui();
  const figure = figureOf(chart);
  const [choosing, setChoosing] = useState<{ part?: Area; another?: true } | undefined>(() =>
    chart.figure?.panels !== undefined &&
    chart.figure.part === undefined &&
    chart.table === undefined
      ? {}
      : undefined,
  );
  const whole = useChartPicture(host, choosing && figure.picture).picture;
  /** The parts that have a chart of their own already. */
  const [readParts, setReadParts] = useState<readonly Area[]>([]);
  const figurePath = figure.picture.path;
  const isChoosing = choosing !== undefined;
  useEffect(() => {
    if (!isChoosing) return;
    let live = true;
    host.request("charts.parts", { picture: figurePath }).then(
      ({ parts }) => live && setReadParts(parts.map(({ part }) => part)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [host, isChoosing, figurePath]);

  const [taking, setTaking] = useState(false);
  /** Reads the one that was chosen: gives what this file is now, or opens the new file of another one. */
  const take = async (): Promise<ChartFile | undefined> => {
    if (choosing?.part === undefined || whole === undefined) return undefined;
    setTaking(true);
    try {
      const nameOf = (number: number) => t`Series ${number}`;
      const made = await chartOfPart(host, chart, whole, choosing.part, nameOf);
      if (choosing.another) {
        const created = await host.request("charts.create", {
          name: (path.split("/").at(-1) ?? path).replace(/\.chart\.json$/, ""),
          ...made,
        });
        setChoosing(undefined);
        host.openAt(created.path, 1);
        return undefined;
      }
      const picture = await host.request("charts.picture", { path, picture: made.picture });
      return { ...made.chart, picture: { ...made.chart.picture, path: picture.path } };
    } finally {
      setTaking(false);
    }
  };
  return { choosing, setChoosing, whole, readParts, taking, take };
}
