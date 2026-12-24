import type { ChartFile, ReadingAxis } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useRequest } from "../../bridge/bridge";
import { Ask } from "../../ui/Ask";
import { Icon } from "../../ui/Icon";
import { useOnline } from "../../ui/useOnline";
import type { TextHost } from "../types";
import { takeReading } from "./chart-edit";
import { Line } from "./parts";
import type { ChartPicture } from "./useChartPicture";
import { scales } from "./words";

/** The longer side of the picture that is sent: models look at no more than this. */
const LONGEST = 1568;

/** The picture as it is sent, a PNG as a data URL. */
function sentPicture({ pixels }: ChartPicture): string {
  const { width, height, data } = pixels;
  const whole = document.createElement("canvas");
  whole.width = width;
  whole.height = height;
  whole.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(data), width), 0, 0);
  const scale = Math.min(1, LONGEST / Math.max(width, height));
  if (scale === 1) return whole.toDataURL("image/png");
  const small = document.createElement("canvas");
  small.width = Math.round(width * scale);
  small.height = Math.round(height * scale);
  small.getContext("2d")?.drawImage(whole, 0, 0, small.width, small.height);
  return small.toDataURL("image/png");
}

/** Asks the agent what the chart shows, after showing what is sent and to whom (chart-data.html #permission, #offline). */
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
  const { data: looker } = useRequest("charts.looker", {});
  const online = useOnline();
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string>();
  const offline = !online && looker?.local !== true;
  const why =
    looker?.reason !== undefined
      ? t`The agent needs a model. Connect one in Settings. Everything else works.`
      : offline
        ? t`The agent needs a model, and there is no network. Everything else works.`
        : undefined;
  const provider = looker?.provider ?? "";
  const send = async () => {
    setWorking(true);
    setFailure(undefined);
    try {
      const { reading, by } = await host.request("charts.look", { picture: sentPicture(picture) });
      setAsking(false);
      change({ ...chart, reading: { ...reading, by, state: "waiting" } });
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setWorking(false);
    }
  };
  return (
    <>
      <div className="cd-actions">
        <button
          className="btn btn-sm btn-ask"
          type="button"
          aria-disabled={why !== undefined || looker === undefined || undefined}
          onClick={() => why === undefined && looker !== undefined && setAsking(true)}
        >
          <Icon name="sparkle" />
          <Trans>Ask the agent what it shows</Trans>
        </button>
      </div>
      {why !== undefined && <Line icon="info">{why}</Line>}
      {asking && (
        <Ask
          title={t`Send this picture to ${provider}?`}
          note={t`The agent says what kind of chart it is, what the axes read and what each series is called. The points are still measured on this computer. Only this picture is sent, once.`}
          wide
          error={failure === undefined ? undefined : [t`The agent did not read it`, failure]}
          actions={[
            { label: t`Don’t send`, focus: true, run: () => setAsking(false) },
            {
              label: working ? t`Reading…` : t`Send the picture`,
              look: "primary",
              busy: working,
              run: () => void send(),
            },
          ]}
          onCancel={() => setAsking(false)}
        >
          <div className="cd-shot">
            <svg
              className="cd-pic"
              viewBox={`0 0 ${picture.pixels.width} ${picture.pixels.height}`}
              role="img"
              aria-label={t`The picture that would be sent`}
            >
              <image
                href={picture.url}
                width={picture.pixels.width}
                height={picture.pixels.height}
                preserveAspectRatio="none"
              />
            </svg>
          </div>
        </Ask>
      )}
    </>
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
  const facts: readonly (readonly [string, string])[] = [
    [t`Kind`, reading.shows],
    [t`Horizontal`, axis(reading.x)],
    [t`Vertical`, axis(reading.y)],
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
