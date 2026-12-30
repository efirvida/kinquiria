import type { AxisProblem, ChartFile, ChartPart, ChartScale, ReadAxis } from "@kinquiria/formats";
import { canLie, hasBars, lies } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useId } from "react";
import { Icon } from "../../ui/Icon";
import { Line, Pick } from "../shared/parts";
import { Suggestion } from "./AgentReading";
import {
  type AxisName,
  axisNames,
  changeAxis,
  changeKnown,
  EMPTY_AXIS,
  knownName,
  knownRows,
  leastKnown,
  type Placing,
  removeKnown,
  withKind,
  withLying,
  withoutSecondAxis,
} from "./chart-edit";
import { kinds, scales } from "./words";

/** A known value this far, in pixels, from where the others put it is said. */
const OFF = 4;

export interface AxesProps {
  chart: ChartFile;
  /** How far each known value is from where the others put it, by axis; or why the axis cannot be read. */
  read: Readonly<Partial<Record<ChartPart, ReadAxis | AxisProblem>>>;
  placing: Placing | undefined;
  /** A known value is where it was read from the page, and nobody has placed it again. */
  proposed: boolean;
  change(chart: ChartFile): void;
  place(at: Placing | undefined): void;
  straighten(): void;
  /** An axis was drawn in one drag. */
  drawing: boolean;
  /** Asks the agent what the chart shows; drawn when nothing is known of it. */
  ask?: ReactNode;
}

/** The first step: what kind of chart it is, and what its axes say (chart-data.html #axes). */
export function AxesStep(props: AxesProps) {
  const { chart, change } = props;
  const { t } = useLingui();
  const id = useId();
  const polar = chart.kind === "polar";
  const ternary = chart.kind === "ternary";
  const nothing = (["x", "y"] as const).every((name) => chart[name].known.length === 0);
  /** The agent said something that nobody has answered: that comes first. */
  const waiting = chart.reading?.state === "waiting";
  return (
    <>
      {waiting && <Suggestion chart={chart} change={change} />}
      <section className="cd-group" aria-label={t`Kind of chart`}>
        <Pick
          label={t`Kind of chart`}
          value={chart.kind}
          options={kinds()}
          onPick={(kind) => change(withKind(chart, kind))}
        />
      </section>
      {props.proposed && !props.drawing && (
        <Line icon="check" look="ok">
          <Trans>
            Read from the numbers printed beside the axes. Look at the marks, and correct what is
            wrong.
          </Trans>
        </Line>
      )}
      {props.drawing && (
        <Line icon="line">
          <Trans>
            Draw each axis from one known value to another, then type the two values. Hold Shift to
            draw it straight.
          </Trans>
        </Line>
      )}
      {nothing && !waiting && (
        <Line icon="target">
          <Trans>
            No numbers could be read in this picture. Click two places on each axis whose value you
            know, or drag along the axis from one to the other. Then type the values.
          </Trans>
        </Line>
      )}
      {polar && (
        <section className="cd-group" aria-labelledby={`${id}-centre`}>
          <h2 id={`${id}-centre`}>
            <Trans>Centre</Trans>
          </h2>
          <div className="cd-actions">
            <button
              className="btn btn-sm"
              type="button"
              aria-pressed={props.placing?.axis === "centre"}
              onClick={() =>
                props.place(
                  props.placing?.axis === "centre" ? undefined : { axis: "centre", index: 0 },
                )
              }
            >
              <Icon name="target" />
              {chart.centre ? t`Place the centre again` : t`Place the centre`}
            </button>
          </div>
        </section>
      )}
      <Axis
        {...props}
        name="x"
        title={polar ? t`Angle` : ternary ? t`First component` : t`Horizontal axis`}
      />
      <Axis
        {...props}
        name="y"
        title={
          polar ? t`Distance from the centre` : ternary ? t`Second component` : t`Vertical axis`
        }
      />
      {polar && (
        <Line icon="info">
          <Trans>
            Two angles that are not opposite say where they begin and which way they turn. They can
            be degrees or radians.
          </Trans>
        </Line>
      )}
      {ternary && (
        <>
          <Axis {...props} name="c" title={t`Third component`} />
          <Line icon="info">
            <Trans>
              Place each one at the corner where it is all there is, and say how much that is: 100,
              or 1.
            </Trans>
          </Line>
        </>
      )}
      {chart.kind === "map" && (
        <>
          <Axis {...props} name="c" title={t`Colour scale`} />
          <Line icon="info">
            <Trans>
              Place its values on the bar of colours itself, and not on the numbers beside it.
            </Trans>
          </Line>
        </>
      )}
      {axisNames(chart).includes("y2") && (
        <>
          <Axis {...props} name="y2" title={t`Second vertical axis`} />
          <Line icon="info">
            <Trans>Each series says which vertical axis it uses.</Trans>
          </Line>
        </>
      )}
      {!waiting && (
        <>
          {canLie(chart.kind) && (
            <label className="fx-remember">
              <input
                type="checkbox"
                checked={lies(chart)}
                onChange={({ target }) => change(withLying(chart, target.checked))}
              />{" "}
              {chart.kind === "boxes"
                ? t`The boxes lie on their side`
                : t`The bars lie on their side`}
            </label>
          )}
          {!["boxes", "stacked", "polar", "ternary", "map"].includes(chart.kind) && (
            <label className="fx-remember">
              <input
                type="checkbox"
                checked={chart.errorBars === true}
                onChange={({ target }) => change({ ...chart, errorBars: target.checked })}
              />{" "}
              {hasBars(chart.kind) ? t`The bars have error bars` : t`The points have error bars`}
            </label>
          )}
          {chart.kind !== "map" && !polar && !ternary && (
            <div className="cd-actions">
              {!lies(chart) && (
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  onClick={() =>
                    change(
                      chart.y2 ? withoutSecondAxis(chart) : changeAxis(chart, "y2", EMPTY_AXIS),
                    )
                  }
                >
                  {chart.y2 ? t`Without the second axis` : t`Second vertical axis`}
                </button>
              )}
              <button className="btn btn-sm btn-ghost" type="button" onClick={props.straighten}>
                <Trans>Straighten the picture</Trans>
              </button>
            </div>
          )}
          {nothing && props.ask}
        </>
      )}
    </>
  );
}

function Axis({
  chart,
  read,
  placing,
  change,
  place,
  name,
  title,
}: AxesProps & { name: AxisName; title: string }) {
  const { t } = useLingui();
  const id = useId();
  const axis = chart[name] ?? EMPTY_AXIS;
  const ternary = chart.kind === "ternary";
  const rows = knownRows(chart.kind, axis);
  const state = read[name];
  const worst = typeof state === "object" ? state.worst : 0;
  const far = typeof state === "object" ? Math.round(state.off[worst] ?? 0) : 0;
  const least = leastKnown(chart.kind, axis);
  const problem =
    state === "value"
      ? axis.scale === "date"
        ? t`Write dates as 2019, 2019-03 or 2019-03-21.`
        : axis.scale === "linear"
          ? t`One of the values is not a number.`
          : t`A logarithmic axis has numbers above zero.`
      : state === "same"
        ? ternary
          ? t`The three corners are on one line.`
          : t`Two known values are the same, or on the same place.`
        : state === "colours"
          ? t`There are no colours there: its values are not on the bar.`
          : state === "turn"
            ? t`These values are not angles of one turn, in degrees or in radians.`
            : state === "opposite"
              ? t`These angles are opposite, so which way they turn is not known. Add another one.`
              : state === "whole"
                ? t`The three components have to say the same amount at their corners.`
                : undefined;
  const complete = rows.every((known) => known.at !== undefined && known.value.trim() !== "");
  return (
    <section className="cd-group" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div className={ternary ? undefined : "cd-two"}>
        <div>
          <label className="field-label" htmlFor={`${id}-label`}>
            <Trans>Name and unit</Trans>
          </label>
          <input
            className="input"
            id={`${id}-label`}
            value={axis.label}
            onChange={({ target }) => change(changeAxis(chart, name, { label: target.value }))}
          />
        </div>
        {!ternary && (
          <Pick<ChartScale>
            label={t`Scale`}
            value={axis.scale}
            options={scales().filter(([scale]) =>
              lies(chart)
                ? name === "y" || scale !== "category"
                : name === "x"
                  ? chart.kind !== "polar" || scale === "linear" || scale === "category"
                  : scale !== "category",
            )}
            onPick={(scale) => change(changeAxis(chart, name, { scale }))}
          />
        )}
      </div>
      {rows.map((known, index) => {
        const tag = knownName(name, axis.scale, index);
        const here = placing?.axis === name && placing.index === index;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a known value has no name but its order (x1, x2)
          <div className="cd-known" key={index}>
            <span className="cd-tag">{tag}</span>
            <input
              className="input num"
              aria-label={t`Value at ${tag}`}
              value={known.value}
              aria-invalid={(far > OFF && index === worst) || undefined}
              onChange={({ target }) =>
                change(changeKnown(chart, name, index, { value: target.value }))
              }
            />
            <button
              className="btn btn-sm btn-ghost btn-icon"
              type="button"
              aria-pressed={here}
              aria-label={known.at ? t`Place ${tag} again` : t`Place ${tag}`}
              title={known.at ? t`Place it again on the picture` : t`Place it on the picture`}
              onClick={() => place(here ? undefined : { axis: name, index })}
            >
              <Icon name="target" />
            </button>
            {index >= least && (
              <button
                className="btn btn-sm btn-ghost btn-icon"
                type="button"
                aria-label={t`Remove ${tag}`}
                title={t`Remove`}
                onClick={() => {
                  place(undefined);
                  change(removeKnown(chart, name, index));
                }}
              >
                <Icon name="x" />
              </button>
            )}
          </div>
        );
      })}
      {complete && problem !== undefined && (
        <Line icon="alert" look="warn">
          {problem}
        </Line>
      )}
      {far > OFF && (
        <Line icon="alert" look="warn">
          <Trans>
            {{ tag: knownName(name, axis.scale, worst) }} is {{ far }} pixels away from where the
            others put {{ value: rows[worst]?.value ?? "" }}. Correct the value, place it again, or
            change the scale.
          </Trans>
        </Line>
      )}
      {!ternary && (
        <div className="cd-actions">
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onClick={() => place({ axis: name, index: rows.length })}
          >
            <Icon name="plus" />
            <Trans>Add a known value</Trans>
          </button>
        </div>
      )}
    </section>
  );
}
