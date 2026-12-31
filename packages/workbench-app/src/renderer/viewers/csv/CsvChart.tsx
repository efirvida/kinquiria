import { useLingui } from "@lingui/react/macro";
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { NumbersTable, useChartExport } from "../../ui/ChartExport";
import { Icon } from "../../ui/Icon";
import type { MenuAction, MenuRow } from "../../ui/Menu";
import { useContribution } from "../shared/useContribution";
import { useSaidOfColumns } from "../shared/useSaidOfColumns";
import type { DocumentHandle, HostApi, LiveContributions } from "../types";
import { ChartSide, useChartNames } from "./ChartSide";
import {
  type Choice,
  choiceOf,
  columnsOf,
  drawnOf,
  firstChoice,
  numbersOf,
  ROLES,
  rolesOf,
  titleOf,
} from "./chart";
import { HEIGHT, useDrawing, WIDTH } from "./chartDrawing";
import { useSheetMenus } from "./sheetMenus";
import { useTableLive } from "./tableLive";
import { useCommands } from "./useCommands";
import type { Sheet } from "./useSheet";

const nothing = () => undefined;
/** How many rows of its numbers are written under a chart; the file has them all. */
const MOST_NUMBERS = 200;

/** A chart of the rows the table shows, from columns chosen in the dock (files.html #chart, ADR-0072 decisions 11 to 18). */
export function CsvChart({
  kind,
  document,
  host,
  sheet,
  facts,
  modes,
  put,
}: {
  kind: string;
  document: DocumentHandle;
  host: HostApi;
  sheet: Sheet;
  facts: Pick<LiveContributions, "size" | "facts" | "columns">;
  modes: LiveContributions["modes"];
  /** "Put in the manuscript…". */
  put: MenuAction;
}) {
  const { t, i18n } = useLingui();
  const names = useChartNames();
  const draw = useDrawing();
  const { rows, order, view, setView } = sheet;
  const columns = useMemo(() => columnsOf(sheet.columns, rows), [sheet.columns, rows]);
  const saidOf = useSaidOfColumns(document.path).data?.columns;
  /** The columns as a chart calls them: `x` says nothing on an axis when it was said what it is. */
  const titled = useMemo(
    () =>
      columns.map((column) => ({
        ...column,
        name: titleOf(
          column.name,
          saidOf?.find(({ name }) => name === column.name.trim()),
        ),
      })),
    [columns, saidOf],
  );
  const choice = choiceOf(view, columns);
  const said = JSON.stringify(choice);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `said` is the choice; the object is new at every draw
  const drawn = useMemo(() => drawnOf(choice, columns, rows, order), [said, columns, rows, order]);
  const choose = (chart: Choice) => setView({ ...view, chart });

  const { kind: type } = choice;
  const needed = rolesOf(type).filter((role) => ROLES[type][role] && choice[role] === undefined);
  const drawing = useMemo(
    () => (needed.length > 0 || drawn.data.length === 0 ? undefined : draw(choice, titled, drawn)),
    [needed.length, drawn, titled, choice, draw],
  );

  const n = i18n.number(drawn.data.length);
  const shown = i18n.number(drawn.shown);
  const out = drawn.missing + drawn.notNumbers;
  const left = i18n.number(out);
  const hidden = rows.length - order.length;
  const facts_ = [
    ...(drawing?.notes ?? []),
    out === 0
      ? drawn.waiting === 0
        ? t`All ${shown} rows are drawn.`
        : ""
      : drawn.notNumbers === 0
        ? t`${left} of ${shown} rows are not drawn: a value is missing.`
        : drawn.missing === 0
          ? t`${left} of ${shown} rows are not drawn: a value is not a number.`
          : t`${left} of ${shown} rows are not drawn: a value is missing in ${i18n.number(drawn.missing)}, and is not a number in ${i18n.number(drawn.notNumbers)}.`,
    drawn.waiting === 0 ? "" : t`${i18n.number(drawn.waiting)} rows are still being read.`,
    hidden === 0 ? "" : t`The filter hides ${i18n.number(hidden)} more.`,
  ].filter((fact) => fact !== "");
  const caption = drawing?.caption ?? t`No row can be drawn`;
  const plot = useRef<HTMLDivElement>(null);
  const figure = useRef<HTMLElement>(null);
  const [showNumbers, setShowNumbers] = useState(false);
  const numbers = useMemo(
    () =>
      drawing &&
      numbersOf(choice, columns, drawn, {
        mean: t`mean`,
        rows: t`rows`,
        from: t`from`,
        to: t`up to`,
      }),
    [drawing, choice, columns, drawn, t],
  );
  const { row: exporting, failed } = useChartExport({
    title: caption,
    caption: [`${caption}. n = ${n}.`, ...facts_].join(" "),
    data: numbers ?? { head: [], rows: [] },
    drawing: () => plot.current?.querySelector("svg") ?? null,
    key: () => figure.current?.querySelector(".ch-key") ?? null,
    note: t`What the chart says and the number of rows are always written in the file.`,
  });
  const own: readonly MenuRow[] =
    numbers === undefined
      ? []
      : [
          exporting,
          {
            label: t`Show the numbers`,
            checked: showNumbers,
            stays: true,
            run: () => setShowNumbers(!showNumbers),
          },
          "-",
        ];

  const [note, setNote] = useState("");
  const menus = useSheetMenus({
    sheet,
    put,
    commands: useCommands(sheet, setNote),
    startEdit: nothing,
    openFilter: nothing,
    ask: (task) => host.ask(task),
  });
  const live: LiveContributions = {
    ...useTableLive({ document, sheet, facts, modes, kind, menus, note, own }),
    work: {
      label: t`Chart`,
      icon: "bar-chart",
      besideDetails: true,
      panel: (
        <ChartSide choice={choice} columns={columns} tooMany={drawn.tooMany} onChoose={choose} />
      ),
    },
  };
  useContribution(
    host,
    live,
    JSON.stringify([
      { ...live, work: undefined },
      said,
      columns,
      drawn.tooMany,
      view,
      caption,
      facts_,
      showNumbers,
    ]),
  );

  // The columns are chosen beside the chart: their tab opens with it.
  useEffect(() => {
    if (host.isCurrent()) host.showDock("work");
  }, [host]);

  const [tip, setTip] = useState<{ text: string; x: number; y: number }>();
  const point = (event: PointerEvent) => {
    const text = (event.target as Element).closest("[data-tip]")?.getAttribute("data-tip");
    const box = plot.current?.getBoundingClientRect();
    if (!text || !box) return setTip(undefined);
    setTip({ text, x: event.clientX - box.left, y: event.clientY - box.top });
  };

  if (needed.length > 0) {
    const missing = needed.map((role) => names.roles[role]);
    const what =
      missing.length === 1
        ? missing[0]
        : t`${missing.slice(0, -1).join(", ")} and ${missing.at(-1) ?? ""}`;
    return (
      <figure className="ch">
        <div className="fx-empty">
          <Icon name="bar-chart" />
          <h2>{t`Choose a column for ${what}`}</h2>
          <p>
            {type === "points" ? t`Points need it.` : t`${names.kinds[type]} needs it.`}{" "}
            {t`The columns are in Chart, on the right.`}
          </p>
        </div>
      </figure>
    );
  }
  if (drawing === undefined && drawn.data.length > 0) {
    const [x, y] = [columns[choice.x ?? -1]?.name ?? "", columns[choice.y ?? -1]?.name ?? ""];
    const different = (of: "x" | "y") => new Set(drawn.data.map((datum) => datum[of])).size;
    const [across, down] = [different("x"), different("y")];
    const { x: cx, y: cy, z: cz } = choice;
    const points = { kind: "points", x: cx, y: cy, z: cz } as Choice;
    const { colour } = firstChoice("points", columns);
    return (
      <figure className="ch">
        <div className="fx-empty">
          <Icon name="box" />
          <h2>{t`These columns do not make a surface`}</h2>
          <p>{t`A surface needs one row for each pair of ${x} and ${y}. This table has ${across} × ${down} pairs and only ${i18n.number(drawn.data.length)} rows. Nothing is filled in.`}</p>
          <div className="card-actions">
            <button
              className="btn"
              type="button"
              onClick={() => choose(colour === undefined ? points : { ...points, colour })}
            >
              {t`Show the rows as points in 3D`}
            </button>
          </div>
        </div>
      </figure>
    );
  }

  return (
    <figure className="ch" ref={figure}>
      <div className="ch-key">{drawing?.key}</div>
      <div
        className="ch-plot"
        ref={plot}
        onPointerMove={point}
        onPointerLeave={() => setTip(undefined)}
      >
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label={`${names.kinds[type]}: ${caption}, n = ${n}`}
        >
          {drawing?.body}
        </svg>
        {tip && (
          <div
            className="ch-tip"
            style={{
              // On the side of the pointer that has more room.
              ...(tip.x * 2 > (plot.current?.clientWidth ?? 0)
                ? { right: (plot.current?.clientWidth ?? 0) - tip.x + 14 }
                : { left: tip.x + 14 }),
              ...(tip.y > 90
                ? { bottom: (plot.current?.clientHeight ?? 0) - tip.y + 8 }
                : { top: tip.y + 14 }),
            }}
          >
            {tip.text}
          </div>
        )}
      </div>
      <figcaption>
        <b>
          {caption}. <i>n</i> = {n}.
        </b>{" "}
        {facts_.join(" ")}
      </figcaption>
      {failed}
      {numbers && showNumbers && (
        <div className="lb-numbers" id="chart-numbers">
          <NumbersTable head={numbers.head} rows={numbers.rows.slice(0, MOST_NUMBERS)} />
          {numbers.rows.length > MOST_NUMBERS && (
            <p className="meta">
              {t`The first ${MOST_NUMBERS} of ${i18n.number(numbers.rows.length)}. Data as CSV has them all.`}
            </p>
          )}
        </div>
      )}
    </figure>
  );
}
