import {
  type ChartFile,
  type ChartFit,
  type ChartTrace,
  type FitForm,
  fitLatex,
  fitPython,
  fitTrace,
  type Measured,
  type ReadChart,
  tightenedBy,
} from "@kinquiria/formats";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useId, useMemo } from "react";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { Line, Pick } from "../shared/parts";
import { formOf, withTrace } from "./chart-edit";
import { shownAmount, shownValue, unitOf } from "./words";

/** What was drawn over a series, and what it becomes (chart-data.html #draw-line, #draw-snap, #function). */
export function DrawnLine({
  chart,
  selected,
  trace,
  read,
  missed,
  change,
  onTighten,
}: {
  chart: ChartFile;
  selected: number;
  trace: ChartTrace;
  read: ReadChart | undefined;
  /** Nothing was told apart beside it. */
  missed: boolean;
  change(chart: ChartFile): void;
  onTighten(): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const put = (next: Partial<ChartTrace>) =>
    change(withTrace(chart, selected, { ...trace, ...next }));
  const y = chart.series[selected]?.axis === "y2" && chart.y2 ? chart.y2 : chart.y;
  const by = tightenedBy(trace);
  const along = (place: readonly [number, number]) =>
    read ? shownValue(read.x.value(read.straight(place)[0]), undefined, chart.x.scale) : "";
  return (
    <section className="cd-group" aria-labelledby={id}>
      <h2 id={id}>{trace.smooth ? t`The curve you drew` : t`The line you drew`}</h2>
      <div className="cd-two">
        <Pick<ChartTrace["as"]>
          label={t`Turn it into`}
          value={trace.as}
          options={[
            ["along", t`Points along it`],
            ["corners", t`Its corners only`],
            ["function", t`A function`],
          ]}
          onPick={(as) =>
            put({
              as,
              ...(as === "function" && !trace.form && { form: formOf(chart.x.scale, y.scale) }),
            })
          }
        />
        {trace.as === "function" ? (
          <Pick<FitForm>
            label={t`Function`}
            value={trace.form ?? "linear"}
            options={[
              ["power", t`Power law`],
              ["linear", t`Straight line`],
              ["exponential", t`Exponential`],
              ["logarithmic", t`Logarithmic`],
              ["polynomial", t`Polynomial`],
            ]}
            onPick={(form) => put({ form })}
          />
        ) : (
          trace.as === "along" && (
            <div>
              <label className="field-label" htmlFor={`${id}-count`}>
                <Trans>How many points</Trans>
              </label>
              <input
                className="input num"
                id={`${id}-count`}
                inputMode="numeric"
                key={trace.count}
                defaultValue={trace.count}
                onBlur={({ target }) => {
                  const count = Math.round(Number(target.value));
                  if (count === trace.count) return;
                  if (count >= 2 && count <= 400) put({ count });
                  else target.value = String(trace.count);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
            </div>
          )
        )}
      </div>
      {trace.as === "function" ? (
        <Described
          chart={chart}
          name={chart.series[selected]?.name ?? ""}
          axis={chart.series[selected]?.axis ?? "y"}
          trace={trace}
          read={read}
        />
      ) : by === undefined ? (
        <>
          {missed ? (
            <Line icon="alert" look="warn">
              <Trans>
                No line could be told apart beside your drawing, so it stays as you drew it. Draw it
                nearer, or pick the colour of the series.
              </Trans>
            </Line>
          ) : (
            <Line icon="info">
              <Trans>
                Drawn by hand. It can stay as it is, or be tightened to the line under it.
              </Trans>
            </Line>
          )}
          <div className="cd-actions">
            <button className="btn btn-sm" type="button" onClick={onTighten}>
              <Icon name="target" />
              <Trans>Tighten to the drawing</Trans>
            </button>
          </div>
        </>
      ) : (
        <>
          <Line icon="check" look="ok">
            {by.moved < 0.5
              ? t`Tightened to the line under it. It was on it already.`
              : plural(Math.round(by.moved), {
                  one: "Tightened to the line under it. It moved by # pixel on average.",
                  other: "Tightened to the line under it. It moved by # pixels on average.",
                })}
          </Line>
          {by.kept.map(([from, to]) => (
            <Line key={from.join()} icon="alert" look="warn">
              <Trans>
                Between {{ from: along(from) }} and {{ to: along(to) }} no line could be told apart.
                Your drawing was kept there.
              </Trans>
            </Line>
          ))}
          <div className="cd-actions">
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              onClick={() => {
                const { tight: _, unseen: __, ...drawn } = trace;
                change(withTrace(chart, selected, drawn));
              }}
            >
              <Trans>Back to my drawing</Trans>
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** The function that describes the line: what it is, where it holds, and how far it is from it. */
function Described({
  chart,
  name,
  axis,
  trace,
  read,
}: {
  chart: ChartFile;
  name: string;
  axis: "y" | "y2";
  trace: ChartTrace;
  read: ReadChart | undefined;
}) {
  const { t } = useLingui();
  const y = axis === "y2" && chart.y2 ? chart.y2 : chart.y;
  const fit = useMemo(
    () =>
      read &&
      fitTrace(read, { name, axis }, trace, trace.form ?? "linear", {
        x: chart.x.scale,
        y: y.scale,
      }),
    [read, name, axis, trace, chart.x.scale, y.scale],
  );
  if (fit === undefined) return null;
  if (typeof fit === "string")
    return (
      <Line icon="alert" look="warn">
        {fit === "axis"
          ? t`An axis of dates or of names has no function.`
          : fit === "turns"
            ? t`The line goes back on itself, so it is not a function: it has two heights at one place.`
            : t`This function needs values above zero, and the line has others. Choose another one.`}
      </Line>
    );
  const unit = unitOf(y.label);
  return (
    <>
      <p className="cd-formula">
        <Formula fit={fit} />
      </p>
      <dl className="fx-facts">
        <dt>
          <Trans>From</Trans>
        </dt>
        <dd>
          {t`${shownAmount(fit.from)} to ${shownAmount(fit.to)}`} {unitOf(chart.x.label)}
        </dd>
        <dt>
          <Trans>Farthest</Trans>
        </dt>
        <dd>{t`${[shownAmount(fit.farthest, 2), unit].filter(Boolean).join(" ")} from what you drew`}</dd>
      </dl>
      <Line icon="info">
        <Trans>
          It describes the line of the picture, between those two values only. It is not the fit of
          the authors.
        </Trans>
      </Line>
      <div className="cd-actions">
        <button className="btn btn-sm" type="button" onClick={() => void copyText(fitLatex(fit))}>
          <Trans>Copy as LaTeX</Trans>
        </button>
        <button className="btn btn-sm" type="button" onClick={() => void copyText(fitPython(fit))}>
          <Trans>Copy as Python</Trans>
        </button>
      </div>
    </>
  );
}

function Formula({ fit: { form, terms } }: { fit: ChartFit }) {
  const [a = 0, b = 0, ...rest] = terms;
  const number = (value: number) => shownAmount(value, 6);
  const signed = (value: number) => `${value < 0 ? " − " : " + "}${number(Math.abs(value))}`;
  const [x, y] = [<i key="x">x</i>, <i key="y">y</i>];
  if (form === "power")
    return (
      <>
        {y} = {number(a)} {x}
        <sup>{number(b)}</sup>
      </>
    );
  if (form === "exponential")
    return (
      <>
        {y} = {number(a)} <i>e</i>
        <sup>
          {number(b)} {x}
        </sup>
      </>
    );
  if (form === "logarithmic")
    return (
      <>
        {y} = {number(a)}
        {signed(b)} ln {x}
      </>
    );
  return (
    <>
      {y} = {number(a)}
      {signed(b)} {x}
      {rest.map((term, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a term is told by its power
        <span key={i}>
          {signed(term)} {x}
          <sup>{i + 2}</sup>
        </span>
      ))}
    </>
  );
}

/** What there is between two places, a name and its words for each fact. */
export function useMeasured(
  chart: ChartFile,
  axis: "y" | "y2",
  measured: Measured | undefined,
): readonly (readonly [string, string])[] {
  const { t } = useLingui();
  if (measured === undefined) return [];
  const y = axis === "y2" && chart.y2 ? chart.y2 : chart.y;
  const [xUnit, yUnit] = [unitOf(chart.x.label), unitOf(y.label)];
  const joined = (...parts: string[]) => parts.filter(Boolean).join(" ");
  const place = (at: Measured["from"]) =>
    `${joined(shownValue(at.x, at.xUncertainty, chart.x.scale), xUnit)}, ${joined(shownValue(at.y, at.yUncertainty, y.scale), yUnit)}`;
  const apart = (of: NonNullable<Measured["x"]>, scale: string, unit: string) => {
    const times = of.times === undefined ? "" : `× ${shownAmount(of.times)}`;
    if (scale !== "linear" && of.times !== undefined) {
      const decades = Math.abs(Math.log10(of.times));
      return `${times}, ${plural(Number(decades.toPrecision(3)), { one: "# decade", other: "# decades" })}`;
    }
    const by = joined(
      `${shownValue(of.by, of.unsure, "linear")} ± ${shownAmount(of.unsure, 2)}`,
      unit,
    );
    return times === "" ? by : `${by}, ${times}`;
  };
  const { slope } = measured;
  const steep = slope && shownAmount(slope.value);
  return [
    [t`From`, place(measured.from)],
    [t`To`, place(measured.to)],
    ...(measured.x ? [[t`Across`, apart(measured.x, chart.x.scale, xUnit)] as const] : []),
    ...(measured.y ? [[t`Up`, apart(measured.y, y.scale, yUnit)] as const] : []),
    ...(slope
      ? [
          [
            t`Slope`,
            slope.of === "power"
              ? t`${steep}, as a power`
              : slope.of === "decade"
                ? t`${joined(steep ?? "", yUnit)} for each decade`
                : t`${joined(steep ?? "", yUnit)} for each ${xUnit || t`unit`}`,
          ] as const,
        ]
      : []),
  ];
}

/** Two places and what there is between them (chart-data.html #measure). */
export function MeasureGroup({
  facts,
  made,
  onClear,
  onNote,
}: {
  facts: readonly (readonly [string, string])[];
  /** The title of the note that was made of it. */
  made: ReactNode;
  onClear(): void;
  onNote(): void;
}) {
  const id = useId();
  if (facts.length === 0)
    return (
      <Line icon="ruler">
        <Trans>
          Drag from one place to another. It says how far apart they are in the values of the axes,
          and adds nothing to the data.
        </Trans>
      </Line>
    );
  return (
    <section className="cd-group" aria-labelledby={id}>
      <h2 id={id}>
        <Trans>Measure</Trans>
        <button className="btn btn-sm btn-ghost" type="button" onClick={onClear}>
          <Trans>Clear</Trans>
        </button>
      </h2>
      <dl className="fx-facts">
        {facts.map(([name, value]) => (
          <div key={name} style={{ display: "contents" }}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="cd-actions">
        <button className="btn btn-sm" type="button" onClick={onNote}>
          <Icon name="pencil" />
          <Trans>Make a note</Trans>
        </button>
        <button
          className="btn btn-sm"
          type="button"
          onClick={() =>
            void copyText(facts.map(([name, value]) => `${name}: ${value}`).join("\n"))
          }
        >
          <Trans>Copy</Trans>
        </button>
      </div>
      {made}
    </section>
  );
}
