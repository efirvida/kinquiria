import {
  type ChartFile,
  chartValue,
  colourAt,
  type Pixels,
  type Place,
  pointValue,
  type ReadChart,
} from "@kinquiria/formats";
import { useLingui } from "@lingui/react/macro";
import type { AxisName, Placing } from "./chart-edit";
import type { Tool } from "./SeriesStep";
import { shownValue } from "./words";

/** What the bar under the picture says: what a click does now, or the value of the place that is looked at. */
export function useWhere({
  chart,
  axes,
  pixels,
  step,
  placing,
  traced,
  tool,
  series,
  choosing,
  straightening,
  picking,
  drawing,
  at,
}: {
  chart: ChartFile;
  axes: ReadChart | undefined;
  pixels: Pixels | undefined;
  step: "chart" | "axes" | "series" | "data";
  placing: Placing | undefined;
  traced: ReadonlySet<AxisName>;
  tool: Tool;
  series: number;
  choosing: boolean;
  straightening: boolean;
  picking: boolean;
  drawing: boolean;
  /** The point that is chosen, or the place under the pointer. */
  at: Place | undefined;
}): string {
  const { t } = useLingui();
  const [map, polar, ternary] = [
    chart.kind === "map",
    chart.kind === "polar",
    chart.kind === "ternary",
  ];
  if (choosing) return t`Drag over one chart`;
  if (straightening) return t`Drag the corners`;
  if (picking && map) return t`Drag over the map`;
  if (picking) return t`Click a colour, or drag over the part to look in`;
  if (step === "axes" && placing?.axis === "centre") return t`Click the centre of the chart`;
  if (step === "axes" && polar && placing !== undefined)
    return placing.axis === "x"
      ? t`Click a place whose angle you know`
      : t`Click a place whose distance from the centre you know`;
  if (step === "axes" && ternary && placing !== undefined)
    return t`Click the corner where this component is all there is`;
  if (step === "axes" && placing?.axis === "c")
    return t`Click a known value of the colour scale, on its bar`;
  if (step === "axes" && placing !== undefined)
    return placing.axis === "x"
      ? traced.size > 0
        ? t`Drag along the horizontal axis`
        : t`Click a known value of the horizontal axis`
      : traced.size > 0
        ? t`Drag along the vertical axis`
        : t`Click a known value of the vertical axis`;
  if (drawing) return tool === "curve" ? t`Enter ends the curve` : t`Enter ends the line`;
  const own = chart.series[series];
  if (axes === undefined || at === undefined || own === undefined) return "";
  const value = pointValue(axes, own, { at, made: "hand" });
  const y = own.axis === "y2" && chart.y2 ? chart.y2 : chart.y;
  const place = `${shownValue(value.x, value.xUncertainty, chart.x.scale)}, ${shownValue(value.y, value.yUncertainty, y.scale)}`;
  const colour = map && pixels ? { colour: colourAt(pixels, at) } : {};
  const { z, zUncertainty } = chartValue(chart.kind, axes, own, { at, made: "hand", ...colour });
  if (typeof z !== "number") return place;
  return `${place}${map ? ":" : ","} ${shownValue(z, zUncertainty, chart.c?.scale ?? "linear")}`;
}
