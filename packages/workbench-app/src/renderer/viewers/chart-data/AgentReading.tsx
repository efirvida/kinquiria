import type { ChartFile, ReadingAxis } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { AskPicture, pngOf } from "../../ui/AskPicture";
import { Icon } from "../../ui/Icon";
import { Line } from "../shared/parts";
import type { TextHost } from "../types";
import { takeReading } from "./chart-edit";
import type { ChartPicture } from "./useChartPicture";
import { scales } from "./words";

/** The picture of the chart as it was measured. */
function drawn({ pixels }: ChartPicture): string {
  const { width, height, data } = pixels;
  const whole = document.createElement("canvas");
  whole.width = width;
  whole.height = height;
  whole.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(data), width), 0, 0);
  return pngOf(whole);
}

/** Asks the agent what the chart shows (chart-data.html #permission, #offline). */
export function AskReading({
  chart,
  host,
  picture,
  change,
}: {
  chart: ChartFile;
  host: TextHost;
  picture: ChartPicture;
  change(chart: ChartFile): void;
}) {
  const { t } = useLingui();
  return (
    <AskPicture
      className="cd-actions"
      label={t`Ask the agent what it shows`}
      note={t`The agent says what kind of chart it is, what the axes read and what each series is called. The points are still measured on this computer. Only this picture is sent, once.`}
      refused={t`The agent did not read it`}
      draw={() => drawn(picture)}
      send={async (sent) => {
        const { reading, by } = await host.request("charts.look", { picture: sent });
        change({ ...chart, reading: { ...reading, by, state: "waiting" } });
      }}
    >
      {(why) => <Line icon="info">{why}</Line>}
    </AskPicture>
  );
}

/** What the agent said of the chart, waiting for a person (chart-data.html #suggested). */
export function Suggestion({
  chart,
  change,
}: {
  chart: ChartFile;
  change(chart: ChartFile): void;
}) {
  const { t } = useLingui();
  const { reading } = chart;
  if (reading === undefined) return null;
  const axis = ({ label, scale, from, to }: ReadingAxis): string =>
    [
      label,
      scales()
        .find(([one]) => one === scale)?.[1]
        .toLocaleLowerCase(),
      from !== "" && to !== "" ? t`${from} to ${to}` : from || to,
    ]
      .filter(Boolean)
      .join(", ");
  const ternary = reading.kind === "ternary";
  const facts: readonly (readonly [string, string])[] = [
    [t`Kind`, reading.shows],
    [ternary ? t`First component` : t`Horizontal`, axis(reading.x)],
    [ternary ? t`Second component` : t`Vertical`, axis(reading.y)],
    [ternary ? t`Third component` : t`Colour`, reading.c ? axis(reading.c) : ""],
    [t`Series`, reading.series.join(", ")],
  ];
  return (
    <section className="cd-suggest" aria-labelledby="cd-suggest-title">
      <h2 id="cd-suggest-title">
        <Icon name="sparkle" />
        <Trans>What the agent reads</Trans>
      </h2>
      <dl className="fx-facts">
        {facts.map(([name, value]) =>
          value === "" ? null : (
            <div key={name} style={{ display: "contents" }}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ),
        )}
      </dl>
      <p className="field-help">
        <Trans>It gives no points: they are measured on the picture.</Trans>
      </p>
      <div className="cd-actions">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          onClick={() => change(takeReading(chart))}
        >
          <Trans>Use it</Trans>
        </button>
        <button
          className="btn btn-sm"
          type="button"
          onClick={() => change({ ...chart, reading: { ...reading, state: "refused" } })}
        >
          <Trans>Not now</Trans>
        </button>
      </div>
    </section>
  );
}
