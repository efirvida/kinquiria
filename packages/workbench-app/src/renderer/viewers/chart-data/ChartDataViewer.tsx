import "../../styles/chart-data.css";
import {
  type Area,
  type AxisProblem,
  type ChartFile,
  type ChartPoint,
  type ChartTrace,
  type Colour,
  type ColourScale,
  cellsOf,
  chartTablePath,
  chartValue,
  colourAt,
  type Found,
  figureOf,
  findBand,
  findBars,
  findBox,
  findErrorBar,
  findIntervals,
  findLine,
  findMap,
  findMarks,
  findPieces,
  footOf,
  hasBars,
  mainColours,
  mapColours,
  measure,
  type Pixels,
  type Place,
  parseChart,
  pointValue,
  readAxes,
  readChart,
  serializeChart,
  straightener,
  thirdOf,
  tighten,
  unrolled,
  valuesOf,
} from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { readerHref } from "../../pdf/target";
import { copyText } from "../../ui/clipboard";
import { Icon, type IconName } from "../../ui/Icon";
import { putInManuscript } from "../../ui/into-manuscript";
import { Menu, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { baseName } from "../../ui/paths";
import { Line, LookTools, lookKey } from "../shared/parts";
import { useContribution } from "../shared/useContribution";
import { usePast } from "../shared/usePast";
import type { ViewerProps } from "../types";
import { AskReading } from "./AgentReading";
import { AxesStep } from "./AxesStep";
import {
  type AxisName,
  addBar,
  addBox,
  addPoint,
  asFound,
  changeKnown,
  changeSeries,
  colourIn,
  countPoints,
  EMPTY_AXIS,
  likeBars,
  markHard,
  moveKnots,
  movePoint,
  nextToPlace,
  type Placing,
  type PointAt,
  plotArea,
  putAt,
  removePoint,
  toSeries,
  withColours,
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
import { ReadMap } from "./ReadMap";
import { type Look, type Outcome, SeriesStep, type Tool } from "./SeriesStep";
import { type Held, Stage, type StageMode, type Stroke } from "./Stage";
import { type ChartPicture, useChartPicture } from "./useChartPicture";
import { shownValue } from "./words";

type Step = "axes" | "series" | "data";
type Corners = NonNullable<ChartFile["corners"]>;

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

/** What there is to do with a map of colour, which is read, and around a centre or in a triangle, where a line is not a function of what is across. */
const PLACE_TOOLS: readonly Tool[] = ["move", "add", "delete"];

const isAsDrawn = ({ series }: ChartFile) =>
  series.every(({ points }) => points.every(({ made }) => made === "drawn"));

const scalesOf = (chart: ChartFile, axis: "y" | "y2") => ({
  x: chart.x.scale,
  y: (axis === "y2" && chart.y2 ? chart.y2 : chart.y).scale,
});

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
  const [placing, setPlacing] = useState<Placing | undefined>(() =>
    axes === undefined ? nextToPlace(chart) : undefined,
  );
  const [picking, setPicking] = useState(false);
  const [look, setLook] = useState<Look>(chart.kind === "lines" ? "line" : "marks");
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
  const latest = useRef({ chart, document });
  latest.current = { chart, document };
  const past = usePast(
    () => serializeChart(latest.current.chart),
    (text) => {
      setSaved(undefined);
      latest.current.document.setText(text);
    },
  );
  const { change: write } = past;
  const pixels = picture?.pixels;
  /** `joined`: it goes on with the change before (a drag), and is undone with it. */
  const change = useCallback(
    (next: ChartFile, joined = false) =>
      write(serializeChart(pixels ? withColours(next, pixels) : next), joined),
    [write, pixels],
  );
  const undo = () => {
    if (first) setFirst(undefined);
    else if (past.undo()) setCurrent(undefined);
  };
  const redo = () => {
    if (past.redo()) setCurrent(undefined);
  };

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
      const [x, y] = [chart.x.label || "x", chart.y.label || "y"];
      const table = { path: document.path, title: t`${y} against ${x}` };
      await putInManuscript(
        host.request,
        async () => ({
          kind: "table",
          chosen: (await host.request("charts.keep", table)).reference,
        }),
        host.insertInto,
      );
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
    // Around a centre and in a triangle there is no axis to go along: it was a click that slipped.
    if (mode === "axes" && (polar || ternary)) {
      if (placing === undefined) return;
      const next = putAt(chart, placing, to);
      change(next);
      setPlacing(nextToPlace(next));
    } else if (mode === "axes") {
      const { chart: next, axis } = withDrawnAxis(chart, from, to, placing?.axis);
      change(next);
      setTraced(new Set([...traced, axis]));
      setPlacing(nextToPlace(next));
    } else if (mode === "measure") {
      setMeasured([from, to]);
      setNoted(undefined);
    } else if (series < 0) return;
    else if (mode === "bar")
      change(
        point
          ? withErrorBar(chart, point, to[1])
          : boxes
            ? addBox(chart, series, from, to, picture && findBox(picture.pixels, area, from, to))
            : addBar(chart, series, from, to),
      );
    else if (open || first) drawTo(to);
    else {
      setMissed(false);
      change(withTrace(chart, series, newLine([from, to])));
    }
  };
  const boxes = chart.kind === "boxes";
  const map = chart.kind === "map";
  const seenMap = useMemo(
    () =>
      map && pixels && chart.c?.seen && chart.c.seen.length > 1
        ? chart.area
          ? { area: chart.area, ...cellsOf(pixels, chart.area) }
          : findMap(pixels, chart.c.seen)
        : undefined,
    [map, pixels, chart.c?.seen, chart.area],
  );
  const mapArea = seenMap?.area ?? area;
  const polar = chart.kind === "polar";
  const ternary = chart.kind === "ternary";
  const few = map || polar || ternary;
  /** The line around the centre, followed on the chart unrolled. */
  const aroundCentre = (pixels: Pixels, centre: Place, colour: Colour): Found => {
    const flat = unrolled(pixels, centre, (area.right - area.left) / 2);
    const { width, height } = flat.pixels;
    const found = findLine(
      flat.pixels,
      { left: 0, top: 0, right: width, bottom: height },
      colour,
      width / LINE_POINTS,
    );
    return {
      points: found.points.map(({ at, spread }) => ({
        at: flat.back(at),
        ...(spread && { spread }),
      })),
      unsure: found.unsure.map(flat.back),
    };
  };
  const readMap = (columns: number, rows: number) => {
    if (pixels === undefined) return;
    const points = mapColours(pixels, mapArea, columns, rows).map((one) => ({
      ...one,
      made: "found" as const,
    }));
    change(changeSeries({ ...chart, area: mapArea }, series, { points }));
    setCurrent(undefined);
    setPicking(false);
    setOutcome({ series, count: points.length, marks: false, unsure: 0 });
    setTool("move");
  };
  const stacked = chart.kind === "stacked";
  const lookForBars = chart.kind === "histogram" ? findIntervals : stacked ? findPieces : findBars;
  const likeThese = () => {
    const own = chart.series[series]?.points.filter(({ bar }) => bar) ?? [];
    const [one] = own;
    if (picture === undefined || one?.bar === undefined) return;
    const colour = colourIn(picture.pixels, one.at, one.bar);
    const found = colour && lookForBars(picture.pixels, area, colour);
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
      const next = putAt(chart, place, at);
      change(next);
      const following = nextToPlace(next);
      setPlacing(following);
    } else if (mode === "add" && series >= 0) {
      change(addPoint(chart, series, at));
      setCurrent({ series, point: chart.series[series]?.points.length ?? 0 });
    } else if (mode === "line" || mode === "curve") drawTo(at);
    else if (mode === "pick" && picture !== undefined && !map) {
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
          ? held.axis === "centre"
            ? chart.centre
            : chart[held.axis]?.known[held.index]?.at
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
            ? putAt(chart, held, at)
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
      if (chart.errorBars !== true || stacked || picture === undefined || colour === undefined)
        return point;
      const bar =
        hasBars(chart.kind) || point.bar
          ? findErrorBar(picture.pixels, area, DARK, point.at, 1)
          : findErrorBar(picture.pixels, area, colour, point.at, chart.picture.width / 130);
      return bar === undefined ? point : { ...point, ...bar };
    });
  const find = () => {
    const colour = chart.series[series]?.colour;
    if (picture === undefined || colour === undefined) return;
    const { pixels } = picture;
    const found = hasBars(chart.kind)
      ? lookForBars(pixels, area, colour)
      : look === "marks"
        ? findMarks(pixels, area, colour)
        : polar
          ? aroundCentre(pixels, chart.centre ?? [0, 0], colour)
          : (look === "band" ? findBand : findLine)(
              pixels,
              area,
              colour,
              (area.right - area.left) / LINE_POINTS,
            );
    // A band has its two edges already.
    const points = look === "band" ? asFound(found) : withErrorBars(asFound(found), colour);
    change(withFound(chart, series, points, colour));
    setCurrent(undefined);
    setUnsure(found.unsure);
    setOutcome({
      series,
      count: points.length,
      marks: !hasBars(chart.kind) && look === "marks",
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
    if (lookKey(event, { undo, redo, zoom: larger })) return;
    if ((event.ctrlKey || event.metaKey) && key === "c" && values.length > 0) {
      done();
      return copyValues();
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (step !== "series") return;
    if ((key === "enter" || key === "escape") && (first || open)) {
      done();
      return endLine();
    }
    const chosen = TOOL_KEYS[key];
    if (chosen && (!few || PLACE_TOOLS.includes(chosen))) {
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
  const larger = (by: number | undefined) => {
    if (by === undefined) return setZoom(undefined);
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
    // What there is to do first with a box plot is to draw over its boxes.
    if (to === "series" && few && !PLACE_TOOLS.includes(tool)) setTool("move");
    if (to === "series" && boxes && tool === "add" && count === 0) setTool("bar");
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
            read={readAxes(chart)}
            placing={placing}
            proposed={[...chart.x.known, ...chart.y.known].some(
              ({ spread }) => spread !== undefined,
            )}
            change={(next) => {
              change(next);
              // A map of colour asks for one more axis, a polar chart for its centre, and a ternary one for its corners.
              if (
                (next.kind !== chart.kind && ["map", "polar", "ternary"].includes(next.kind)) ||
                (next.reading?.state === "used" && chart.reading?.state === "waiting")
              )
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
            map={
              map ? (
                <ReadMap
                  key={[mapArea.left, mapArea.top, mapArea.right, mapArea.bottom].join()}
                  found={seenMap}
                  marking={picking}
                  outcome={outcome?.series === series ? outcome : undefined}
                  empty={values.filter((one) => one.z === "").length}
                  onRead={readMap}
                  onMark={() => setPicking(!picking)}
                />
              ) : undefined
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
    void copyText(
      values
        .map((value) =>
          [value.series, value.x, value.y, ...(thirdOf(chart) ? [value.z ?? ""] : [])].join("\t"),
        )
        .join("\n"),
    );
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
    if (first || open) return tool === "curve" ? t`Enter ends the curve` : t`Enter ends the line`;
    const own = chart.series[series];
    const at = (current && chart.series[current.series]?.points[current.point]?.at) ?? hover;
    if (axes === undefined || at === undefined || own === undefined) return "";
    const value = pointValue(axes, own, { at, made: "hand" });
    const y = own.axis === "y2" && chart.y2 ? chart.y2 : chart.y;
    const place = `${shownValue(value.x, value.xUncertainty, chart.x.scale)}, ${shownValue(value.y, value.yUncertainty, y.scale)}`;
    const colour = map && pixels ? { colour: colourAt(pixels, at) } : {};
    const { z, zUncertainty } = chartValue(chart.kind, axes, own, { at, made: "hand", ...colour });
    if (typeof z !== "number") return place;
    return `${place}${map ? ":" : ","} ${shownValue(z, zUncertainty, chart.c?.scale ?? "linear")}`;
  };
  const tools: readonly (readonly [Tool, string, IconName, string, string])[] = [
    ["move", t`Move`, "cursor", "V", t`Move points and lines`],
    ["add", t`Point`, "target", "P", t`Add points`],
    ["line", t`Line`, "line", "L", t`Draw a straight line`],
    ["curve", t`Curve`, "curve", "C", t`Draw a curve`],
    boxes
      ? ["bar", t`Box`, "bar-chart", "B", t`Draw a box`]
      : ["bar", t`Bar`, "bar-chart", "B", t`Draw a bar`],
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
            {tools
              .filter(([id]) => !few || PLACE_TOOLS.includes(id))
              .map(([id, label, icon, key, what]) => (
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
        <LookTools onUndo={undo} onZoom={larger} />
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
            unsure={[
              ...unsure,
              ...chart.series.flatMap(({ points }) =>
                points.flatMap((one) =>
                  one.unseen ||
                  (stacked && footOf(one) === undefined) ||
                  (map && axes && one.colour && axes.c?.value(one.colour) === undefined)
                    ? [one.at]
                    : [],
                ),
              ),
            ]}
            area={choosing ? choosing.part : picking ? (map ? mapArea : area) : undefined}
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
              const value = chartValue(chart.kind, axes, own, one);
              return shownValue(value.y, value.yUncertainty, scalesOf(chart, own.axis).y);
            }}
            onStroke={stroke}
            onDelete={remove}
            onPress={press}
            onMove={drag}
            onArea={(part: Area) =>
              choosing
                ? setChoosing({ ...choosing, part })
                : (change({ ...chart, area: part }), map && setPicking(false))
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
