import type { ChartFile, ChartFileSeries, Colour } from "@kinquiria/formats";
import { footOf, hasBars } from "@kinquiria/formats";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useId } from "react";
import { Icon } from "../../ui/Icon";
import { Line, Pick } from "../shared/parts";
import { addSeries, changeSeries, removeSeries } from "./chart-edit";

export const css = ([r, g, b]: Colour): string => `rgb(${r} ${g} ${b})`;

/** What the pointer does on the picture in this step. */
export type Tool = "move" | "add" | "line" | "curve" | "bar" | "measure" | "delete";

/** What was found last, for the series it was found for. */
export interface Outcome {
  readonly series: number;
  readonly count: number;
  /** Marks were looked for, and not a line or bars. */
  readonly marks: boolean;
  readonly unsure: number;
}

/** What is looked for by its colour. */
export type Look = "marks" | "line" | "band";

/** The second step: the series and their points, by hand or found by their colour (chart-data.html #by-hand, #found). */
export function SeriesStep({
  chart,
  selected,
  look,
  colours,
  picking,
  outcome,
  tool,
  drawn,
  measured,
  change,
  onSelect,
  onLike,
  onLook,
  onPick,
  onColour,
  onFind,
  map,
  ask,
}: {
  chart: ChartFile;
  selected: number;
  look: Look;
  /** The colours the series may be drawn in. */
  colours: readonly Colour[];
  picking: boolean;
  outcome: Outcome | undefined;
  tool: Tool;
  /** The line that was drawn over the series, and what it becomes; `open` while it is being drawn. */
  drawn: { readonly open: boolean; readonly group: ReactNode } | undefined;
  /** What was measured, while that is what is done. */
  measured: ReactNode;
  change(chart: ChartFile): void;
  onSelect(series: number): void;
  onLook(look: Look): void;
  onPick(): void;
  onColour(colour: Colour): void;
  onFind(): void;
  /** What reads a map of colour, in place of what finds points. */
  map?: ReactNode;
  /** Finds the bars that are like the ones that were drawn. */
  onLike(): void;
  /** Asks the agent what the series are called. */
  ask?: ReactNode;
}) {
  const { t } = useLingui();
  const id = useId();
  const series: ChartFileSeries | undefined = chart.series[selected];
  const boxes = chart.kind === "boxes";
  const unseen = series?.points.filter((point) => point.unseen).length ?? 0;
  const stacked = chart.kind === "stacked";
  const single = stacked
    ? (series?.points.filter((one) => footOf(one) === undefined).length ?? 0)
    : 0;
  const count = ({ points, trace }: ChartFileSeries, open: boolean) =>
    points.length === 0
      ? t`none yet`
      : open && trace
        ? plural(trace.knots.length, { one: "# corner", other: "# corners" })
        : trace?.as === "function" && points.every(({ traced }) => traced)
          ? t`a function`
          : points.every(({ bar }) => bar)
            ? plural(points.length, { one: "# bar", other: "# bars" })
            : plural(points.length, { one: "# point", other: "# points" });
  const wasDrawn = series?.points.some(({ made }) => made === "drawn") === true;
  const colour = series?.colour;
  return (
    <>
      <section className="cd-group" aria-labelledby={id}>
        <h2 id={id}>
          <Trans>Series</Trans>
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onClick={() => {
              const number = chart.series.length + 1;
              change(addSeries(chart, t`Series ${number}`));
              onSelect(chart.series.length);
            }}
          >
            <Icon name="plus" />
            <Trans>Add</Trans>
          </button>
        </h2>
        <div className="cd-series">
          {chart.series.map((one, i) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: two series can have one name while it is typed
              key={i}
              className="cd-row"
              type="button"
              aria-pressed={i === selected}
              onClick={() => onSelect(i)}
            >
              {chart.kind !== "map" && (
                <span
                  className="cd-swatch"
                  style={one.colour ? { background: css(one.colour) } : undefined}
                />
              )}
              <span className="trunc">{one.name}</span>
              <span className="meta">{count(one, i === selected && drawn?.open === true)}</span>
            </button>
          ))}
        </div>
        {series && (
          <div className="cd-name">
            <input
              className="input"
              aria-label={t`Name of the series`}
              value={series.name}
              onChange={({ target }) =>
                change(changeSeries(chart, selected, { name: target.value }))
              }
            />
            <button
              className="btn btn-sm btn-ghost btn-icon"
              type="button"
              aria-label={t`Remove the series`}
              title={t`Remove the series`}
              onClick={() => {
                change(removeSeries(chart, selected));
                onSelect(Math.max(0, selected - 1));
              }}
            >
              <Icon name="trash" />
            </button>
          </div>
        )}
        {series && chart.y2 && (
          <Pick
            label={t`Vertical axis`}
            value={series.axis}
            options={[
              ["y", chart.y.label || t`The first`],
              ["y2", chart.y2.label || t`The second`],
            ]}
            onPick={(axis) => change(changeSeries(chart, selected, { axis }))}
          />
        )}
      </section>
      {tool === "measure" && measured}
      {series && boxes && tool === "bar" && (
        <Line icon="info">
          <Trans>
            Drag over a box, from one corner to the other. Its median and its whiskers are read on
            the drawing; drag from the median to draw a whisker again.
          </Trans>
        </Line>
      )}
      {unseen > 0 && (
        <Line icon="alert" look="warn">
          {plural(unseen, {
            one: "The median of one box is not seen: move its mark to it. Until then the table leaves it empty.",
            other:
              "The medians of # boxes are not seen: move their marks to them. Until then the table leaves them empty.",
          })}
        </Line>
      )}
      {single > 0 && (
        <Line icon="alert" look="warn">
          {plural(single, {
            one: "One piece has only one end: draw it with the bar tool. Until then the table leaves it empty.",
            other:
              "# pieces have only one end: draw them with the bar tool. Until then the table leaves them empty.",
          })}
        </Line>
      )}
      {series && !boxes && tool === "bar" && (
        <>
          <Line icon="info">
            {stacked ? (
              <Trans>
                Drag over each piece of {{ name: series.name }}, from one end to the other. What
                counts is what it measures, and not where it ends.
              </Trans>
            ) : (
              <Trans>
                Drag from the base of a bar to its end. The end is what counts; drag from the end to
                draw its error bar.
              </Trans>
            )}
          </Line>
          <div className="cd-actions">
            <button
              className="btn btn-sm"
              type="button"
              disabled={!series.points.some(({ bar }) => bar)}
              title={series.points.some(({ bar }) => bar) ? undefined : t`Draw one bar first`}
              onClick={onLike}
            >
              <Icon name="search" />
              <Trans>Find the ones like these</Trans>
            </button>
          </div>
          {outcome?.series === selected && <Said outcome={outcome} />}
        </>
      )}
      {series && tool !== "measure" && tool !== "bar" && (
        <>
          {wasDrawn && (
            <Line icon="check" look="ok">
              <Trans>
                This chart is drawn in the PDF, so its marks were taken from the drawing. They are
                exact to the line, not to a pixel.
              </Trans>
            </Line>
          )}
          {drawn?.group}
          {drawn === undefined && (tool === "line" || tool === "curve") && (
            <Line icon={tool}>
              {tool === "line" ? (
                <Trans>
                  Drag along a straight line of {{ name: series.name }}, or click its corners. Enter
                  ends it. It is tightened to the drawing after, if you want.
                </Trans>
              ) : (
                <Trans>
                  Click along the curve of {{ name: series.name }}, from one end to the other, where
                  it bends. Enter ends it. It is tightened to the drawing after, if you want.
                </Trans>
              )}
            </Line>
          )}
          {map}
          {map === undefined &&
            drawn === undefined &&
            tool !== "line" &&
            tool !== "curve" &&
            outcome?.series !== selected &&
            !wasDrawn && (
              <Line icon="info">
                {boxes ? (
                  <Trans>
                    Click each point of {{ name: series.name }} that is outside the whiskers. The
                    boxes are drawn with their own tool.
                  </Trans>
                ) : stacked ? (
                  <Trans>
                    Find the pieces of {{ name: series.name }} by their colour, or drag over each
                    one with the bar tool.
                  </Trans>
                ) : hasBars(chart.kind) ? (
                  <Trans>
                    Click the top of each bar of {{ name: series.name }}. The arrow keys move the
                    last one by a pixel.
                  </Trans>
                ) : (
                  <Trans>
                    Click each point of {{ name: series.name }}. The arrow keys move the last one by
                    a pixel.
                  </Trans>
                )}
              </Line>
            )}
          {!boxes && map === undefined && (
            <section className="cd-group" aria-labelledby={`${id}-find`}>
              <h2 id={`${id}-find`}>
                <Trans>Find the points</Trans>
              </h2>
              <div className="cd-two">
                {hasBars(chart.kind) ? (
                  <div>
                    <span className="field-label">
                      <Trans>Look for</Trans>
                    </span>
                    <Trans>Bars of one colour</Trans>
                  </div>
                ) : (
                  <Pick
                    label={t`Look for`}
                    value={look}
                    options={[
                      ["marks", t`Marks of one colour`],
                      ["line", t`A line of one colour`],
                      ...(chart.kind === "polar"
                        ? []
                        : [["band", t`A band of one colour`] as const]),
                    ]}
                    onPick={onLook}
                  />
                )}
                <div>
                  <span className="field-label" id={`${id}-colour`}>
                    <Trans>Colour</Trans>
                  </span>
                  <button
                    className="btn"
                    type="button"
                    aria-describedby={`${id}-colour`}
                    aria-pressed={picking}
                    title={t`Click its colour on the picture, or drag over the part to look in`}
                    onClick={onPick}
                  >
                    <span
                      className="cd-swatch"
                      style={colour ? { background: css(colour) } : undefined}
                    />
                    <Trans>Pick on the picture</Trans>
                  </button>
                </div>
              </div>
              {/* biome-ignore lint/a11y/useSemanticElements: a row of buttons of one kind, as the other groups of the page */}
              <div className="cd-colours" role="group" aria-label={t`Colours of the picture`}>
                {colours.map((one) => (
                  <button
                    key={one.join()}
                    type="button"
                    className="cd-colour"
                    aria-pressed={colour?.join() === one.join()}
                    aria-label={css(one)}
                    title={t`This colour`}
                    style={{ background: css(one) }}
                    onClick={() => onColour(one)}
                  />
                ))}
              </div>
              <div className="cd-actions">
                <button
                  className="btn btn-sm"
                  type="button"
                  disabled={colour === undefined}
                  title={colour === undefined ? t`Pick a colour first` : undefined}
                  onClick={onFind}
                >
                  <Icon name="search" />
                  <Trans>Find</Trans>
                </button>
              </div>
              {outcome?.series === selected && <Said outcome={outcome} />}
            </section>
          )}
        </>
      )}
      {tool !== "measure" && tool !== "bar" && ask}
    </>
  );
}

/** What was found, and what could not be told apart. */
export function Said({ outcome }: { outcome: Outcome }) {
  return (
    <div role="status">
      {outcome.count === 0 ? (
        <Line icon="alert" look="warn">
          <Trans>Nothing of this colour was found. Pick it again, or put the points by hand.</Trans>
        </Line>
      ) : (
        <Line icon="check" look="ok">
          {outcome.marks
            ? plural(outcome.count, { one: "# mark found.", other: "# marks found." })
            : plural(outcome.count, { one: "# point found.", other: "# points found." })}
        </Line>
      )}
      {outcome.unsure > 0 && (
        <Line icon="alert" look="warn">
          {plural(outcome.unsure, {
            one: "One place could not be told apart: it is marked with a circle. Add its points by hand if you can see them.",
            other:
              "# places could not be told apart: they are marked with a circle. Add their points by hand if you can see them.",
          })}
        </Line>
      )}
    </div>
  );
}
