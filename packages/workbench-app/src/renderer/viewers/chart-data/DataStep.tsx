import type { ChartFile, ChartValue } from "@kinquiria/formats";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useId } from "react";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Line } from "../shared/parts";
import { shownUncertainty, shownValue } from "./words";

/** The third step: the values, what is not known of them, and where they go (chart-data.html #data, #saved). */
export function DataStep({
  chart,
  values,
  saved,
  failure,
  onOpen,
  onNotebook,
  onManuscript,
}: {
  chart: ChartFile;
  values: readonly ChartValue[];
  /** The table as it was written from what is on screen. */
  saved: string | undefined;
  failure: string | undefined;
  onOpen(path: string): void;
  onNotebook(path: string): void;
  onManuscript(): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const points = plural(values.length, { one: "# point", other: "# points" });
  const series = plural(chart.series.length, { one: "# series", other: "# series" });
  const y = new Map(
    chart.series.map((one) => [
      one.name,
      one.axis === "y2" && chart.y2 ? chart.y2.scale : chart.y.scale,
    ]),
  );
  const bars = values.some((value) => value.yLow !== undefined || value.yHigh !== undefined);
  const boxes = values.some((value) => value.q1 !== undefined);
  const pieces = values.some((value) => value.yFrom !== undefined);
  const scale = chart.kind === "map" ? chart.c : undefined;
  const intervals = values.some((value) => value.xLow !== undefined);
  return (
    <section className="cd-group" aria-labelledby={id}>
      <h2 id={id}>
        {points}, {series}
      </h2>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the table scrolls, also with the keyboard */}
      {/* biome-ignore lint/a11y/useSemanticElements: a box that scrolls, and not a part of the page */}
      <div className="cd-table" tabIndex={0} role="group" aria-label={t`Values, ${points}`}>
        <table>
          <thead>
            <tr>
              <th scope="col">
                <Trans>Series</Trans>
              </th>
              <th scope="col">{chart.x.label || "x"}</th>
              {!scale && <th scope="col">±</th>}
              {intervals && <Ends />}
              <th scope="col">{chart.y.label || "y"}</th>
              {!scale && <th scope="col">±</th>}
              {boxes && (
                <>
                  <th scope="col">Q1</th>
                  <th scope="col">Q3</th>
                </>
              )}
              {pieces && <Ends />}
              {bars && <Ends />}
              {scale && (
                <>
                  <th scope="col">{scale.label || "z"}</th>
                  <th scope="col">±</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {values.map((value, i) => {
              const own = y.get(value.series) ?? chart.y.scale;
              const end = (one: number | undefined) =>
                one === undefined ? "" : shownValue(one, value.yUncertainty, own);
              const side = (one: number | undefined) =>
                one === undefined ? "" : shownValue(one, value.xUncertainty, chart.x.scale);
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: two points can have the same values
                <tr key={i}>
                  <td title={value.hard ? t`Hard to read` : undefined}>
                    {value.series}
                    {value.hard && " *"}
                  </td>
                  <Known
                    value={shownValue(value.x, value.xUncertainty, chart.x.scale)}
                    unsure={shownUncertainty(value.x, value.xUncertainty, chart.x.scale)}
                    apart={!scale}
                  />
                  {intervals && (
                    <>
                      <td>{side(value.xLow)}</td>
                      <td>{side(value.xHigh)}</td>
                    </>
                  )}
                  <Known
                    value={shownValue(value.y, value.yUncertainty, own)}
                    unsure={shownUncertainty(value.y, value.yUncertainty, own)}
                    apart={!scale}
                  />
                  {boxes && (
                    <>
                      <td>{end(value.q1)}</td>
                      <td>{end(value.q3)}</td>
                    </>
                  )}
                  {pieces && (
                    <>
                      <td>{end(value.yFrom)}</td>
                      <td>{end(value.yTo)}</td>
                    </>
                  )}
                  {bars && (
                    <>
                      <td>{end(value.yLow)}</td>
                      <td>{end(value.yHigh)}</td>
                    </>
                  )}
                  {scale && (
                    <Known
                      value={shownValue(value.z ?? "", value.zUncertainty, scale.scale)}
                      unsure={shownUncertainty(value.z ?? "", value.zUncertainty, scale.scale)}
                      apart
                    />
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Line icon="info">
        <Trans>
          Read from a picture, not the authors’ numbers. ± comes from the pixel, the axes and the
          size of the marks.
        </Trans>
      </Line>
      {failure !== undefined && (
        <Line icon="alert" look="warn">
          {failure}
        </Line>
      )}
      {saved !== undefined && (
        <div className="cd-group">
          <Line icon="check" look="ok">
            <Trans>
              Saved as <b>{saved}</b>. You can go on correcting it.
            </Trans>
          </Line>
          <div className="cd-actions">
            <button className="btn btn-sm" type="button" onClick={() => onOpen(saved)}>
              <Icon name="table" />
              <Trans>Open the table</Trans>
            </button>
            <button className="btn btn-sm" type="button" onClick={() => onNotebook(saved)}>
              <Icon name="notebook" />
              <Trans>Use in a notebook</Trans>
            </button>
            <a
              className="btn btn-sm"
              href={HREF.files}
              onClick={(event) => {
                event.preventDefault();
                onManuscript();
              }}
            >
              <Icon name="file-text" />
              <Trans>Put in the manuscript…</Trans>
            </a>
          </div>
        </div>
      )}
    </section>
  );
}

/** A value and what is not known of it: beside it, or on it where another column is what is looked for. */
const Known = ({ value, unsure, apart }: { value: string; unsure: string; apart: boolean }) => (
  <>
    <td title={apart || unsure === "" ? undefined : `± ${unsure}`}>{value}</td>
    {apart && <td className="unc">{unsure}</td>}
  </>
);

/** The heads of two columns that say between which values something is. */
const Ends = () => (
  <>
    <th scope="col">
      <Trans>From</Trans>
    </th>
    <th scope="col">
      <Trans>To</Trans>
    </th>
  </>
);
