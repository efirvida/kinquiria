import { type Area, type ChartFile, figureOf } from "@kinquiria/formats";
import type { TextHost } from "../types";
import type { ChartPicture } from "./useChartPicture";

/** The same chart with nothing read on it yet. */
export function unread(chart: ChartFile, seriesName: string): ChartFile {
  const { area: _, corners: __, y2: ___, table: ____, reading: _____, ...rest } = chart;
  const none = { label: "", scale: "linear", known: [] } as const;
  return { ...rest, x: none, y: none, series: [{ name: seriesName, axis: "y", points: [] }] };
}

/**
 * One chart of a figure that has several: a picture of its own. From a PDF it is read again from its page, larger, with the numbers of
 * its axes and what is drawn in it; where the page cannot be reached it is cut out of the picture.
 */
export async function chartOfPart(
  host: TextHost,
  chart: ChartFile,
  whole: ChartPicture,
  part: Area,
  seriesName: (number: number) => string,
): Promise<{ chart: ChartFile; picture: string }> {
  const { part: _, ...figure } = figureOf(chart);
  const { box } = figure;
  const { path, ref, page, sha256 } = chart.source;
  const target = ref !== undefined ? { ref } : path !== undefined ? { path } : undefined;
  const chosen = { ...figure, part };
  if (box !== undefined && page !== undefined && target !== undefined)
    try {
      const [{ openPdf }, { chartOfFigure }] = await Promise.all([
        import("../../views/reader/pdf"),
        import("../../views/reader/chart-of-figure"),
      ]);
      const pdf = await openPdf(host, target);
      try {
        // Another edition of the paper can have something else in that place.
        if (sha256 !== undefined && pdf.byteHash !== sha256) throw new Error("another file");
        const by = box[2] / figure.picture.width;
        const made = await chartOfFigure(
          pdf.doc,
          page,
          [
            box[0] + part.left * by,
            box[1] + part.top * by,
            (part.right - part.left) * by,
            (part.bottom - part.top) * by,
          ],
          chart.source,
          seriesName,
        );
        return { ...made, chart: { ...made.chart, figure: chosen } };
      } finally {
        void pdf.doc.loadingTask.destroy();
      }
    } catch {
      // The picture is still there.
    }
  const [width, height] = [
    Math.max(1, Math.round(part.right - part.left)),
    Math.max(1, Math.round(part.bottom - part.top)),
  ];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const { data, width: across, height: down } = whole.pixels;
  canvas
    .getContext("2d")
    ?.putImageData(
      new ImageData(new Uint8ClampedArray(data), across, down),
      -Math.round(part.left),
      -Math.round(part.top),
    );
  return {
    picture: canvas.toDataURL("image/png"),
    chart: {
      ...unread(chart, seriesName(1)),
      picture: { path: "picture.png", width, height },
      figure: chosen,
    },
  };
}
