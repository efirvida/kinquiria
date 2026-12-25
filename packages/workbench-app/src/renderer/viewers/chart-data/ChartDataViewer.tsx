import "../../styles/chart-data.css";
import {
  type Area,
  type ChartFile,
  type ChartPoint,
  type ChartTrace,
  type Colour,
  chartTablePath,
  figureOf,
  findBars,
  findErrorBar,
  findLine,
  findMarks,
  mainColours,
  measure,
  type Place,
  parseChart,
  pointValue,
  readAxis,
  readChart,
  serializeChart,
  straightener,
  tighten,
  valuesOf,
} from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { mainManuscript } from "../../route";
import { copyText } from "../../ui/clipboard";
import { Icon, type IconName } from "../../ui/Icon";
import { Menu, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { baseName } from "../../ui/paths";
import { readerHref } from "../../views/reader/target";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";
import { AskReading } from "./AgentReading";
import { AxesStep } from "./AxesStep";
import {
  type AxisName,
  addBar,
  addPoint,
  asFound,
  changeKnown,
  changeSeries,
  colourIn,
  countPoints,
  likeBars,
  markHard,
  moveKnots,
  movePoint,
  nextToPlace,
  type PointAt,
  plotArea,
  removePoint,
  toSeries,
  withDrawnAxis,
  withErrorBar,
  withFound,
  withTrace,
} from "./chart-edit";
import { chartOfPart } from "./chart-of-part";
import { DataStep } from "./DataStep";
import { DrawnLine, MeasureGroup, useMeasured } from "./Drawn";
import { MeasureNote } from "./MeasureNote";
import { isPart, PartStep } from "./PartStep";
import { Line } from "./parts";
import { type Outcome, SeriesStep, type Tool } from "./SeriesStep";
import { type Held, Stage, type StageMode, type Stroke } from "./Stage";
import { type ChartPicture, useChartPicture } from "./useChartPicture";
import { shownValue } from "./words";

type Step = "axes" | "series" | "data";
type Corners = NonNullable<ChartFile["corners"]>;

/** How many times larger each step of the zoom is. */
const ZOOM = 1.25;
/** A line gives a point for this part of the width of the chart. */
const LINE_POINTS = 60;
const DARK: Colour = [35, 35, 35];
/** What a line without a colour is printed in. */
const INKS: readonly Colour[] = [DARK, [0, 0, 0], [110, 110, 110]];
/** How many points a line gives until the person says another number. */
const ALONG = 20;
/** A second press this near, in pixels of the screen, ends a line. */
const SAME_PLACE = 8;

const TOOL_KEYS: Readonly<Record<string, Tool>> = {
  v: "move",
  p: "add",
  l: "line",
  c: "curve",
  b: "bar",
  m: "measure",
  d: "delete",
};

const isAsDrawn = ({ series }: ChartFile) =>
  series.every(({ points }) => points.every(({ made }) => made === "drawn"));

const scalesOf = (chart: ChartFile, axis: "y" | "y2") => ({
  x: chart.x.scale,
  y: (axis === "y2" && chart.y2 ? chart.y2 : chart.y).scale,
});

function axesOf(chart: ChartFile) {
  const straight = chart.corners ? straightener(chart.corners) : undefined;
  return {
    x: readAxis(chart.x, 0, straight),
    y: readAxis(chart.y, 1, straight),
    ...(chart.y2 ? { y2: readAxis(chart.y2, 1, straight) } : {}),
  };
}

/** The data behind a chart (chart-data.html, ADR-0082): the picture with what is read on it, and three steps in the dock. */
export default function ChartDataViewer({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const text = document.text;
  const parsed = useMemo(() => (text === undefined ? undefined : parseChart(text)), [text]);
  const problem = parsed === undefined || "problem" in parsed ? parsed : undefined;
  if (parsed === undefined || "problem" in parsed)
    return (
      <div className="fx-empty">
        <Icon name="scatter" />
        <h2>{t`This chart cannot be shown`}</h2>
        <p>{problem?.problem ?? document.read.limit?.reason}</p>
      </div>
    );
  return <Chart key={document.path} chart={parsed} document={document} host={host} />;
}

function Chart({ chart, document, host }: ViewerProps & { chart: ChartFile }) {
  const { t } = useLingui();
  const { picture, failed } = useChartPicture(host, chart.picture);
  const figure = figureOf(chart);
  /** A figure with several charts, one of which is being chosen: for this file, or for another one. */
  const [choosing, setChoosing] = useState<{ part?: Area; another?: true } | undefined>(() =>
    chart.figure?.panels !== undefined &&
    chart.figure.part === undefined &&
    chart.table === undefined
      ? {}
      : undefined,
  );
  const whole = useChartPicture(host, choosing && figure.picture).picture;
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
  const svg = useRef<SVGSVGElement>(null);
  const read = useMemo(() => readChart(chart), [chart]);
  const axes = "straight" in read ? read : undefined;
  const count = countPoints(chart);

  const [step, setStep] = useState<Step>(() =>
    // What was taken from the drawing is not looked at yet, until there is a table of it.
    axes !== undefined && count > 0 && (chart.table !== undefined || !isAsDrawn(chart))
      ? "data"
      : "axes",
  );
  const [tool, setTool] = useState<Tool>(() => (count > 0 && isAsDrawn(chart) ? "move" : "add"));
  const [selected, setSelected] = useState(0);
  const [current, setCurrent] = useState<PointAt>();
  const [placing, setPlacing] = useState<{ axis: AxisName; index: number } | undefined>(() =>
    axes === undefined ? nextToPlace(chart) : undefined,
  );
  const [picking, setPicking] = useState(false);
  const [look, setLook] = useState<"marks" | "line">(chart.kind === "lines" ? "line" : "marks");
  const [outcome, setOutcome] = useState<Outcome>();
  const [unsure, setUnsure] = useState<readonly Place[]>([]);
  const [corners, setCorners] = useState<Corners>();
  const [zoom, setZoom] = useState<number>();
  const [marks, setMarks] = useState(true);
  const [hover, setHover] = useState<Place>();
  const [menu, setMenu] = useState<{ at: MenuPoint; rows: readonly MenuRow[] }>();
  const [saved, setSaved] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [changedByHand, setChangedByHand] = useState(false);
  /** The line that is being drawn: its first place, until it has another; and then whether it goes on. */
  const [first, setFirst] = useState<Place>();
  const [drawing, setDrawing] = useState(false);
  const [missed, setMissed] = useState(false);
  const [measured, setMeasured] = useState<readonly [Place, Place]>();
  const [noting, setNoting] = useState(false);
  const [noted, setNoted] = useState<string>();
  const [traced, setTraced] = useState<ReadonlySet<AxisName>>(new Set());

  // ---- changes, and back ----
  const past = useRef<string[]>([]);
  const ahead = useRef<string[]>([]);
  const latest = useRef({ chart, document });
  latest.current = { chart, document };
  /** `joined`: it goes on with the change before (a drag), and is undone with it. */
  const change = useCallback((next: ChartFile, joined = false) => {
    const { chart: before, document: open } = latest.current;
    if (!joined) {
      past.current.push(serializeChart(before));
      if (past.current.length > 200) past.current.shift();
      ahead.current = [];
    }
    setSaved(undefined);
    open.setText(serializeChart(next));
  }, []);
  const back = (from: typeof past, to: typeof past) => {
    const one = from.current.pop();
    if (one === undefined) return;
    to.current.push(serializeChart(chart));
    setCurrent(undefined);
    setSaved(undefined);
    document.setText(one);
  };
  const undo = () => (first ? setFirst(undefined) : back(past, ahead));
  const redo = () => back(ahead, past);

  // ---- the table follows each save ----
  const writeTable = useCallback(
    async (replace: boolean) => {
      const { document: open } = latest.current;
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
  const toManuscript = async () => {
    setFailure(undefined);
    try {
      const manuscript = mainManuscript(await host.request("manuscript.list", {}));
      if (manuscript === undefined) return setFailure(t`This project has no manuscript yet.`);
      const [x, y] = [chart.x.label || "x", chart.y.label || "y"];
      const { reference } = await host.request("charts.keep", {
        path: document.path,
        title: t`${y} against ${x}`,
      });
      host.insertInto(manuscript, reference);
    } catch (error) {
      setFailure(messageOf(error));
    }
  };
  const wasDirty = useRef(document.dirty);
  const ready = axes !== undefined && count > 0;
  useEffect(() => {
    const before = wasDirty.current;
    wasDirty.current = document.dirty;
    if (before && !document.dirty && !document.conflict && document.failure === undefined && ready)
      void writeTable(false);
  }, [document.dirty, document.conflict, document.failure, ready, writeTable]);
  const save = () => (document.dirty ? void document.save() : void writeTable(false));

  // ---- what is done on the picture ----
  const series = Math.min(selected, chart.series.length - 1);
  const mode: StageMode =
    choosing !== undefined
      ? "part"
      : corners !== undefined
        ? "corners"
        : step === "axes"
          ? "axes"
          : step === "data"
            ? "look"
            : picking
              ? "pick"
              : tool;
  const area = plotArea(chart);
  const parts = figure.panels ?? readParts;
  const colours = useMemo(
    () => (picture === undefined ? [] : mainColours(picture.pixels, plotArea(chart))),
    [picture, chart],
  );
  const trace = chart.series[series]?.trace;
  const open = drawing && trace !== undefined;
  const endLine = () => {
    setFirst(undefined);
    setDrawing(false);
  };
  const pickTool = (next: Tool) => {
    setPicking(false);
    endLine();
    setTool(next);
  };
  const newLine = (knots: readonly Place[]): ChartTrace => ({
    knots,
    smooth: tool === "curve",
    as: "along",
    count: ALONG,
  });
  /** One more place of the line; the same place twice ends it. */
  const drawTo = (at: Place) => {
    if (series < 0) return;
    const last = first ?? (open ? trace.knots.at(-1) : undefined);
    const pixel = chart.picture.width / (svg.current?.clientWidth || chart.picture.width);
    if (last && Math.hypot(last[0] - at[0], last[1] - at[1]) < SAME_PLACE * pixel)
      return open ? endLine() : undefined;
    setMissed(false);
    if (open) return change(withTrace(chart, series, moveKnots(trace, [...trace.knots, at])));
    if (first === undefined) return setFirst(at);
    change(withTrace(chart, series, newLine([first, at])));
    setFirst(undefined);
    setDrawing(true);
  };
  /** The chart with the line of a series on the ink beside it, or nothing when none is there. */
  const tightened = (on: ChartFile, index: number): ChartFile | undefined => {
    const own = on.series[index];
    if (picture === undefined || own?.trace === undefined) return undefined;
    const look = (among: readonly Colour[]) =>
      tighten(picture.pixels, plotArea(on), own.trace as ChartTrace, among);
    const found = (own.colour && look([own.colour])) ?? look([...colours, ...INKS]);
    if (found === undefined) return undefined;
    const next = withTrace(on, index, {
      ...own.trace,
      tight: found.line,
      ...(found.unseen.length > 0 && { unseen: found.unseen }),
    });
    return own.colour ? next : changeSeries(next, index, { colour: found.colour });
  };
  const tightenLine = () => {
    endLine();
    const next = tightened(chart, series);
    setMissed(next === undefined);
    if (next) change(next);
  };
  const stroke = ({ from, to, point }: Stroke) => {
    if (mode === "axes") {
      const { chart: next, axis } = withDrawnAxis(chart, from, to, placing?.axis === "y2");
      change(next);
      setTraced(new Set([...traced, axis]));
      setPlacing(nextToPlace(next));
    } else if (mode === "measure") {
      setMeasured([from, to]);
      setNoted(undefined);
    } else if (series < 0) return;
    else if (mode === "bar")
      change(point ? withErrorBar(chart, point, to[1]) : addBar(chart, series, from, to));
    else if (open || first) drawTo(to);
    else {
      setMissed(false);
      change(withTrace(chart, series, newLine([from, to])));
    }
  };
  const likeThese = () => {
    const own = chart.series[series]?.points.filter(({ bar }) => bar) ?? [];
    const [one] = own;
    if (picture === undefined || one?.bar === undefined) return;
    const colour = colourIn(picture.pixels, one.at, one.bar);
    const found = colour && findBars(picture.pixels, area, colour);
    const points = withErrorBars(likeBars(own, found ? asFound(found) : []), colour);
    if (colour) change(withFound(chart, series, points, colour));
    setUnsure(found?.unsure ?? []);
    setOutcome({
      series,
      count: points.length,
      marks: false,
      unsure: found?.unsure.length ?? 0,
    });
  };
  const press = (at: Place) => {
    if (choosing !== undefined) {
      const part = parts.find((one) =>
        isPart(one, { left: at[0], right: at[0], top: at[1], bottom: at[1] }),
      );
      if (part) setChoosing({ ...choosing, part });
      return;
    }
    if (mode === "axes") {
      const place = placing;
      if (place === undefined) return;
      const next = changeKnown(chart, place.axis, place.index, { at });
      change(next);
      const following = nextToPlace(next);
      setPlacing(following);
    } else if (mode === "add" && series >= 0) {
      change(addPoint(chart, series, at));
      setCurrent({ series, point: chart.series[series]?.points.length ?? 0 });
    } else if (mode === "line" || mode === "curve") drawTo(at);
    else if (mode === "pick" && picture !== undefined) {
      const { pixels } = picture;
      const i =
        (Math.min(pixels.height - 1, Math.floor(at[1])) * pixels.width +
          Math.min(pixels.width - 1, Math.floor(at[0]))) *
        4;
      const colour: Colour = [
        pixels.data[i] ?? 0,
        pixels.data[i + 1] ?? 0,
        pixels.data[i + 2] ?? 0,
      ];
      change(changeSeries(chart, series, { colour }));
      setPicking(false);
    } else setCurrent(undefined);
  };
  /** One drag is one change, however many places it goes through. */
  const dragging = useRef(false);
  /** The line that is dragged was on the ink: it goes there again when it is let go. */
  const wasTight = useRef(false);
  const drag = (held: Held, at: Place, done: boolean) => {
    if (held.kind === "corner") {
      setCorners(
        (all) => all && (all.map((one, i) => (i === held.index ? at : one)) as unknown as Corners),
      );
    } else if (held.kind !== "line") {
      const line = chart.series[held.kind === "knot" ? held.series : -1]?.trace;
      const before =
        held.kind === "known"
          ? chart[held.axis]?.known[held.index]?.at
          : held.kind === "knot"
            ? line?.knots[held.index]
            : chart.series[held.series]?.points[held.point]?.at;
      // A press that does not move leaves the point where it was found.
      const still =
        before &&
        Math.hypot(before[0] - at[0], before[1] - at[1]) <
          2.5 * (chart.picture.width / (svg.current?.clientWidth || chart.picture.width));
      if (dragging.current || !still) {
        if (!dragging.current) wasTight.current = line?.tight !== undefined;
        const moved =
          held.kind === "known"
            ? changeKnown(chart, held.axis, held.index, { at })
            : held.kind === "point"
              ? movePoint(chart, held, at)
              : line
                ? withTrace(
                    chart,
                    held.series,
                    moveKnots(
                      line,
                      line.knots.map((one, i) => (i === held.index ? at : one)),
                    ),
                  )
                : chart;
        const again =
          held.kind === "knot" && done && wasTight.current
            ? tightened(moved, held.series)
            : undefined;
        if (held.kind === "knot" && done) setMissed(wasTight.current && again === undefined);
        change(again ?? moved, dragging.current);
        dragging.current = true;
      }
    }
    if (done) dragging.current = false;
  };
  const choose = (point: PointAt) => {
    setSelected(point.series);
    setCurrent(point);
  };
  const remove = (held: Held) => {
    setCurrent(undefined);
    if (held.kind === "point") return change(removePoint(chart, held));
    if (held.kind !== "knot" && held.kind !== "line") return;
    const line = chart.series[held.series]?.trace;
    // A line of two places is not a line without one of them.
    change(
      withTrace(
        chart,
        held.series,
        line && held.kind === "knot" && line.knots.length > 2
          ? moveKnots(
              line,
              line.knots.filter((_, i) => i !== held.index),
            )
          : undefined,
      ),
    );
  };
  const withErrorBars = (points: readonly ChartPoint[], colour?: Colour): ChartPoint[] =>
    points.map((point) => {
      if (chart.errorBars !== true || picture === undefined || colour === undefined) return point;
      const bar =
        chart.kind === "bars" || point.bar
          ? findErrorBar(picture.pixels, area, DARK, point.at, 1)
          : findErrorBar(picture.pixels, area, colour, point.at, chart.picture.width / 130);
      return bar === undefined ? point : { ...point, ...bar };
    });
  const find = () => {
    const colour = chart.series[series]?.colour;
    if (picture === undefined || colour === undefined) return;
    const { pixels } = picture;
    const found =
      chart.kind === "bars"
        ? findBars(pixels, area, colour)
        : look === "line"
          ? findLine(pixels, area, colour, (area.right - area.left) / LINE_POINTS)
          : findMarks(pixels, area, colour);
    const points = withErrorBars(asFound(found), colour);
    change(withFound(chart, series, points, colour));
    setCurrent(undefined);
    setUnsure(found.unsure);
    setOutcome({
      series,
      count: points.length,
      marks: chart.kind !== "bars" && look === "marks",
      unsure: found.unsure.length,
    });
    setTool("move");
  };
  const pointRows = (point: PointAt): readonly MenuRow[] => {
    const one = chart.series[point.series]?.points[point.point];
    return [
      ...(chart.series.length < 2
        ? []
        : [
            {
              label: t`Move to series`,
              sub: chart.series.flatMap((other, i) =>
                i === point.series
                  ? []
                  : [{ label: other.name, run: () => change(toSeries(chart, point, i)) }],
              ),
            },
          ]),
      {
        label: t`Hard to read`,
        icon: "alert" as const,
        checked: one?.hard === true,
        run: () => change(markHard(chart, point)),
      },
      "-" as const,
      {
        label: t`Delete`,
        icon: "trash" as const,
        keys: t`Del`,
        run: () => {
          change(removePoint(chart, point));
          setCurrent(undefined);
        },
      },
    ];
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const key = event.key.toLowerCase();
    const done = () => event.preventDefault();
    if ((event.ctrlKey || event.metaKey) && (key === "z" || key === "y")) {
      done();
      return key === "y" || event.shiftKey ? redo() : undo();
    }
    if ((event.ctrlKey || event.metaKey) && key === "c" && values.length > 0) {
      done();
      return copyValues();
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (key === "+" || key === "=") {
      done();
      return larger(ZOOM);
    }
    if (key === "-") {
      done();
      return larger(1 / ZOOM);
    }
    if (key === "0") {
      done();
      return setZoom(undefined);
    }
    if (step !== "series") return;
    if ((key === "enter" || key === "escape") && (first || open)) {
      done();
      return endLine();
    }
    const chosen = TOOL_KEYS[key];
    if (chosen) {
      done();
      return pickTool(chosen);
    }
    const at = current && chart.series[current.series]?.points[current.point]?.at;
    if (current === undefined || at === undefined) return;
    const by = event.shiftKey ? 10 : 1;
    const move = {
      arrowleft: [-by, 0],
      arrowright: [by, 0],
      arrowup: [0, -by],
      arrowdown: [0, by],
    }[key];
    if (move) {
      done();
      change(movePoint(chart, current, [at[0] + (move[0] ?? 0), at[1] + (move[1] ?? 0)]));
    } else if (key === "delete" || key === "backspace") {
      done();
      change(removePoint(chart, current));
      setCurrent(undefined);
    }
  };
  const larger = (by: number) => {
    const now = zoom ?? (svg.current?.clientWidth ?? chart.picture.width) / chart.picture.width;
    setZoom(Math.min(8, Math.max(0.1, now * by)));
  };

  /** The chart that was chosen is read by itself: in this file, or in one of its own. */
  const [taking, setTaking] = useState(false);
  const take = async () => {
    if (choosing?.part === undefined || whole === undefined) return;
    setTaking(true);
    setFailure(undefined);
    try {
      const made = await chartOfPart(
        host,
        chart,
        whole,
        choosing.part,
        (number) => t`Series ${number}`,
      );
      if (choosing.another) {
        const { path } = await host.request("charts.create", {
          name: baseName(document.path).replace(/\.chart\.json$/, ""),
          ...made,
        });
        setChoosing(undefined);
        host.openAt(path, 1);
      } else {
        const { path } = await host.request("charts.picture", {
          path: document.path,
          picture: made.picture,
        });
        const next = { ...made.chart, picture: { ...made.chart.picture, path } };
        change(next);
        setSelected(0);
        setPlacing("straight" in readChart(next) ? undefined : nextToPlace(next));
        go("axes");
      }
    } catch (error) {
      setFailure(messageOf(error));
    }
    setTaking(false);
  };

  // ---- the dock ----
  const values = useMemo(() => (axes === undefined ? [] : valuesOf(chart, axes)), [chart, axes]);
  const measuring = chart.series[series] ?? { name: "", axis: "y" as const, points: [] };
  const facts = useMeasured(
    chart,
    measuring.axis,
    axes && measured && measure(axes, measuring, ...measured, scalesOf(chart, measuring.axis)),
  );
  const steps: readonly (readonly [Step, string])[] = [
    ["axes", t`Axes`],
    ["series", t`Series`],
    ["data", t`Data`],
  ];
  const go = (to: Step) => {
    setStep(to);
    setPicking(false);
    setCorners(undefined);
    setChoosing(undefined);
    setCurrent(undefined);
    setTraced(new Set());
    endLine();
  };
  const all: Corners = [
    [area.left, area.top],
    [area.right, area.top],
    [area.right, area.bottom],
    [area.left, area.bottom],
  ];
  const foot =
    choosing !== undefined ? (
      <button
        className="btn btn-primary"
        type="button"
        disabled={choosing.part === undefined || whole === undefined || taking}
        onClick={() => void take()}
      >
        <Trans>Next: axes</Trans>
      </button>
    ) : corners !== undefined ? (
      <>
        <button className="btn" type="button" onClick={() => setCorners(undefined)}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={straightener(corners) === undefined}
          onClick={() => {
            change({ ...chart, corners });
            setCorners(undefined);
          }}
        >
          <Trans>Straighten</Trans>
        </button>
      </>
    ) : step === "axes" ? (
      <button
        className="btn btn-primary"
        type="button"
        disabled={axes === undefined}
        onClick={() => go("series")}
      >
        <Trans>Next: series</Trans>
      </button>
    ) : step === "series" ? (
      <button
        className="btn btn-primary"
        type="button"
        disabled={!ready}
        onClick={() => go("data")}
      >
        <Trans>Next: data</Trans>
      </button>
    ) : changedByHand ? (
      <button className="btn btn-primary" type="button" onClick={() => void writeTable(true)}>
        <Trans>Write it over the changed table</Trans>
      </button>
    ) : (
      <button
        className="btn btn-primary"
        type="button"
        disabled={!ready || document.saving || (saved !== undefined && !document.dirty)}
        onClick={save}
      >
        <Trans>Save as CSV</Trans>
      </button>
    );
  const table = chartTablePath(document.path);
  const ask = picture && (
    <AskReading
      chart={chart}
      host={host}
      picture={picture}
      change={(next) => {
        change(next);
        // What it says waits at the head of the first step.
        go("axes");
      }}
    />
  );
  const panel = (
    <>
      <div className="cd-steps">
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the steps as the other groups of buttons */}
        <div className="seg" role="group" aria-label={t`Steps`}>
          {steps.map(([id, name]) => (
            <button key={id} type="button" aria-pressed={step === id} onClick={() => go(id)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="dock-scroll">
        {choosing !== undefined ? (
          <PartStep
            parts={parts}
            read={readParts}
            chosen={choosing.part}
            failure={failure}
            onChoose={(part) => setChoosing({ ...choosing, part })}
          />
        ) : corners !== undefined ? (
          <section className="cd-group" aria-label={t`Straighten the picture`}>
            <h2>
              <Trans>Straighten the picture</Trans>
            </h2>
            <p className="cd-line-note">
              <Icon name="info" />
              <span>
                <Trans>
                  Put the four corners on the corners of the chart. Use it for a scan that is turned
                  or seen at an angle.
                </Trans>
              </span>
            </p>
          </section>
        ) : step === "axes" ? (
          <AxesStep
            chart={chart}
            read={axesOf(chart)}
            placing={placing}
            proposed={[...chart.x.known, ...chart.y.known].some(
              ({ spread }) => spread !== undefined,
            )}
            change={(next) => {
              change(next);
              if (next.reading?.state === "used" && chart.reading?.state === "waiting")
                setPlacing(nextToPlace(next));
            }}
            place={setPlacing}
            drawing={traced.size > 0}
            straighten={() => setCorners(chart.corners ?? all)}
            ask={ask}
          />
        ) : step === "series" ? (
          <SeriesStep
            chart={chart}
            selected={series}
            look={look}
            colours={colours}
            picking={picking}
            outcome={outcome}
            tool={picking ? "move" : tool}
            drawn={
              trace && {
                open,
                group: (
                  <DrawnLine
                    chart={chart}
                    selected={series}
                    trace={trace}
                    read={axes}
                    missed={missed}
                    change={change}
                    onTighten={tightenLine}
                  />
                ),
              }
            }
            measured={
              <MeasureGroup
                facts={facts}
                made={
                  noted && (
                    <Line icon="check" look="ok">
                      <Trans>The note “{{ title: noted }}” was made.</Trans>
                    </Line>
                  )
                }
                onClear={() => setMeasured(undefined)}
                onNote={() => setNoting(true)}
              />
            }
            onLike={likeThese}
            change={change}
            onSelect={(next) => {
              setSelected(next);
              setCurrent(undefined);
              setUnsure([]);
              setMissed(false);
              endLine();
            }}
            onLook={setLook}
            onPick={() => {
              endLine();
              setPicking(!picking);
            }}
            onColour={(colour) => change(changeSeries(chart, series, { colour }))}
            onFind={find}
            ask={ask}
          />
        ) : axes === undefined ? (
          <p className="cd-line-note is-warn">
            <Icon name="alert" />
            <span>
              <Trans>The axes cannot be read yet. Go back to the first step.</Trans>
            </span>
          </p>
        ) : (
          <DataStep
            chart={chart}
            values={values}
            saved={saved}
            failure={
              changedByHand
                ? t`${table} was changed by somebody after it was written, so it was left as it is.`
                : (failure ?? document.failure)
            }
            onOpen={(path) => host.openAt(path, 1)}
            onNotebook={(path) => host.leaveTo("analysis", path, "notebook")}
            onManuscript={() => void toManuscript()}
          />
        )}
      </div>
      <div className="cd-foot">{foot}</div>
    </>
  );
  const copyValues = () =>
    void copyText(values.map((value) => [value.series, value.x, value.y].join("\t")).join("\n"));
  const { source } = chart;
  const target =
    source.ref !== undefined
      ? { ref: source.ref }
      : source.path !== undefined && source.page !== undefined
        ? { path: source.path }
        : undefined;
  const href = target && `${readerHref(target)}&page=${source.page ?? 1}`;
  useContribution(
    host,
    {
      savesItself: true,
      work: { label: t`Chart data`, icon: "scatter", panel },
      kind: {
        text: count === 0 ? t`Estimated from a picture` : t`${count} points, estimated`,
      },
      ...(href === undefined
        ? {}
        : {
            toolbar: (
              <button
                className="btn btn-sm"
                type="button"
                title={t`Open the PDF at this figure`}
                onClick={() => {
                  window.location.hash = href;
                }}
              >
                <Icon name="book-open" />
                {[source.work, source.page && t`p. ${source.page}`].filter(Boolean).join(", ")}
              </button>
            ),
          }),
      menu: {
        name: t`More for this chart`,
        rows: () => [
          {
            label: t`Another chart of this figure`,
            run: () => {
              go("axes");
              setChoosing({ another: true });
            },
          },
          {
            label: t`Copy the values`,
            keys: "Ctrl+C",
            ...(values.length === 0
              ? { reason: t`There are no values yet.` }
              : { run: copyValues }),
          },
          {
            label: marks ? t`Hide the picture’s marks` : t`Show the picture’s marks`,
            run: () => setMarks(!marks),
          },
          "-",
          {
            label: t`Start again`,
            run: () => {
              change({
                ...chart,
                series: chart.series.map(({ trace: _, ...one }) => ({ ...one, points: [] })),
              });
              go("axes");
            },
          },
        ],
      },
    },
    `${count} ${t`Chart data`} ${href}`,
    // The panel is drawn again with all that it shows.
    [
      chart,
      picture,
      step,
      placing,
      picking,
      look,
      outcome,
      tool,
      open,
      missed,
      measured,
      noted,
      traced,
      corners,
      choosing,
      whole,
      readParts,
      taking,
      series,
      saved,
      failure,
      changedByHand,
      colours,
      document.dirty,
      document.saving,
      document.failure,
    ],
  );

  // ---- the page ----
  if (failed)
    return (
      <div className="fx-empty">
        <Icon name="scatter" />
        <h2>{t`The picture of this chart is not there`}</h2>
        <p>{chart.picture.path}</p>
      </div>
    );
  const where = (): string => {
    if (choosing !== undefined) return t`Drag over one chart`;
    if (corners !== undefined) return t`Drag the corners`;
    if (picking) return t`Click a colour, or drag over the part to look in`;
    if (step === "axes" && placing !== undefined)
      return placing.axis === "x"
        ? traced.size > 0
          ? t`Drag along the horizontal axis`
          : t`Click a known value of the horizontal axis`
        : traced.size > 0
          ? t`Drag along the vertical axis`
          : t`Click a known value of the vertical axis`;
    if (first || open) return tool === "curve" ? t`Enter ends the curve` : t`Enter ends the line`;
    const own = chart.series[series];
    const at = (current && chart.series[current.series]?.points[current.point]?.at) ?? hover;
    if (axes === undefined || at === undefined || own === undefined) return "";
    const value = pointValue(axes, own, { at, made: "hand" });
    const y = own.axis === "y2" && chart.y2 ? chart.y2 : chart.y;
    return `${shownValue(value.x, value.xUncertainty, chart.x.scale)}, ${shownValue(value.y, value.yUncertainty, y.scale)}`;
  };
  const tools: readonly (readonly [Tool, string, IconName, string, string])[] = [
    ["move", t`Move`, "cursor", "V", t`Move points and lines`],
    ["add", t`Point`, "target", "P", t`Add points`],
    ["line", t`Line`, "line", "L", t`Draw a straight line`],
    ["curve", t`Curve`, "curve", "C", t`Draw a curve`],
    ["bar", t`Bar`, "bar-chart", "B", t`Draw a bar`],
    ["measure", t`Measure`, "ruler", "M", t`Measure`],
    ["delete", t`Delete`, "trash", "D", t`Delete points and lines`],
  ];
  const name = [source.name, source.work].filter((one) => one !== "").join(", ");
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the page, whichever of its buttons has the focus
    <div className="cd-page" onKeyDown={onKeyDown}>
      <div className="cd-bar" role="toolbar" aria-label={t`Tools for the picture`}>
        {step === "series" && (
          // biome-ignore lint/a11y/useSemanticElements: the mockup draws the tools as a div with role="group"
          <div className="seg" role="group" aria-label={t`Tool`}>
            {tools.map(([id, label, icon, key, what]) => (
              <button
                key={id}
                type="button"
                aria-pressed={!picking && tool === id}
                aria-label={what}
                title={`${what} (${key})`}
                onClick={() => pickTool(id)}
              >
                <Icon name={icon} />
                {!picking && tool === id && label}
              </button>
            ))}
          </div>
        )}
        <button
          className="btn btn-sm btn-ghost btn-icon"
          type="button"
          aria-label={t`Undo`}
          title={t`Undo (Ctrl+Z)`}
          onClick={undo}
        >
          <Icon name="undo" />
        </button>
        <button
          className="btn btn-sm btn-ghost btn-icon"
          type="button"
          aria-label={t`Smaller`}
          title={t`Smaller (-)`}
          onClick={() => larger(1 / ZOOM)}
        >
          <Icon name="minus-circle" />
        </button>
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          title={t`Fit the picture (0)`}
          onClick={() => setZoom(undefined)}
        >
          <Trans>Fit</Trans>
        </button>
        <button
          className="btn btn-sm btn-ghost btn-icon"
          type="button"
          aria-label={t`Larger`}
          title={t`Larger (+)`}
          onClick={() => larger(ZOOM)}
        >
          <Icon name="plus" />
        </button>
        <span className="cd-where">{where()}</span>
      </div>
      <div className="cd-stage">
        {(choosing ? whole : picture) && (
          <Stage
            key={choosing ? "figure" : "chart"}
            chart={choosing ? { ...chart, picture: figure.picture } : chart}
            picture={(choosing ? whole : picture) as ChartPicture}
            label={t`Picture of ${name}`}
            mode={mode}
            placing={placing !== undefined && step === "axes"}
            zoom={zoom}
            marks={marks}
            current={current}
            unsure={unsure}
            area={choosing ? choosing.part : picking ? area : undefined}
            corners={corners}
            svg={svg}
            selected={series}
            first={first}
            open={open}
            measured={measured}
            traced={traced}
            valueOf={({ series: at, point }) => {
              const [own, one] = [chart.series[at], chart.series[at]?.points[point]];
              if (axes === undefined || !own || !one) return "";
              const value = pointValue(axes, own, one);
              return shownValue(value.y, value.yUncertainty, scalesOf(chart, own.axis).y);
            }}
            onStroke={stroke}
            onDelete={remove}
            onPress={press}
            onMove={drag}
            onArea={(part: Area) =>
              choosing ? setChoosing({ ...choosing, part }) : change({ ...chart, area: part })
            }
            onPoint={choose}
            onMenu={(point, at) => setMenu({ at, rows: pointRows(point) })}
            onHover={setHover}
          />
        )}
      </div>
      {noting && (
        <MeasureNote
          chart={chart}
          facts={facts}
          host={host}
          onCancel={() => setNoting(false)}
          onMade={(title) => {
            setNoting(false);
            setNoted(title);
          }}
        />
      )}
      {menu && (
        <Menu
          label={t`Point`}
          at={menu.at}
          rows={menu.rows}
          onClose={() => {
            setMenu(undefined);
            svg.current?.focus();
          }}
        />
      )}
    </div>
  );
}
