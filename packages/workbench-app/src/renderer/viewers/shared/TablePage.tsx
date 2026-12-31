import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useLingui } from "@lingui/react/macro";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Icon, type IconName } from "../../ui/Icon";
import { PlaceField } from "./PlaceField";

/** A page of a table, as the server says it: of an HDF5 file, or of a FITS one. */
export type TableSaid = Methods["fits.window"]["result"];
export type TableAsked = Omit<Methods["fits.window"]["params"], "path" | "part">;

/** A page of a table: the rows and the columns files-media.html #dataset draws. */
const ROWS = 100;
const COLUMNS = 12;

/** Where the page of a table begins: its first row and column, and the place on each other axis. All count from 0. */
interface Place {
  readonly of: string;
  readonly row: number;
  readonly column: number;
  readonly at: readonly number[];
}

const DECIMAL = /^-?\d+(?:\.(\d+))?$/;
/**
 * The numbers of a table with their points one under the other: every number of a column is written with as many
 * decimals as the one that has the most (0.0012 beside 0.00127 is 0.00120). What is not a plain number stays as it is.
 */
function aligned(rows: readonly (readonly string[])[]): readonly (readonly string[])[] {
  const most: number[] = [];
  for (const row of rows)
    row.forEach((value, column) => {
      const decimals = DECIMAL.exec(value)?.[1]?.length ?? 0;
      most[column] = Math.max(most[column] ?? 0, decimals);
    });
  return rows.map((row) =>
    row.map((value, column) => {
      const found = DECIMAL.exec(value);
      const want = most[column] ?? 0;
      if (found === null || want === 0) return value;
      const have = found[1]?.length ?? 0;
      return `${value}${have === 0 ? "." : ""}${"0".repeat(want - have)}`;
    }),
  );
}

/** One of the two ways out of a page. Where there is no more it stays in place, so the keyboard does not lose it. */
function Turn({
  label,
  icon,
  onTurn,
}: {
  label: string;
  icon: IconName;
  onTurn: (() => void) | undefined;
}) {
  return (
    <button
      className="btn btn-ghost btn-icon btn-sm"
      type="button"
      aria-label={label}
      title={label}
      aria-disabled={onTurn === undefined ? true : undefined}
      onClick={onTurn}
    >
      <Icon name={icon} />
    </button>
  );
}

/** Whether each column is read from the left: what is not a number is. */
const isWord = (value: string): boolean =>
  value !== "" && value !== "NaN" && !value.startsWith("[") && Number.isNaN(Number(value));

/**
 * A table of a file of data (files-media.html #dataset, #dataset-axes, #fits-table), a page of rows and columns at a time: only
 * what is on screen comes here. `of` says which table of which file it is; another one begins at its first row.
 */
export function TablePage({
  of,
  name,
  ask,
  nothing,
  onDetails,
}: {
  of: string;
  /** Without a table there is only `nothing`: why, in words. */
  name: string | undefined;
  ask(page: TableAsked): Promise<TableSaid>;
  nothing?: string | undefined;
  /** Opens Details, when what there is to say of it is there. */
  onDetails?: (() => void) | undefined;
}) {
  const { t, i18n } = useLingui();
  const id = useId();
  const stage = useRef<HTMLDivElement>(null);
  const latest = useRef(ask);
  latest.current = ask;
  const [place, setPlace] = useState<Place>();
  // `last` is the page before, of the same table: it stays on screen until the next one is here.
  const [table, setTable] = useState<{
    readonly of: string;
    readonly table: string;
    readonly answer?: TableSaid;
    readonly problem?: string;
    readonly last?: TableSaid;
  }>();
  // A table begins at its first row, at the first place of the other axes; so does one of a file that changed.
  const { row, column, at } =
    place?.of === of ? place : { row: 0, column: 0, at: [] as readonly number[] };
  const asked = JSON.stringify([of, row, column, at]);

  useEffect(() => {
    if (name === undefined) return;
    let current = true;
    const [, fromRow, fromColumn, places] = JSON.parse(asked) as [string, number, number, number[]];
    const page = { rows: ROWS, columns: COLUMNS, fromRow, fromColumn };
    latest.current(places.length === 0 ? page : { ...page, at: places }).then(
      (answer) => current && setTable({ of: asked, table: of, answer, last: answer }),
      (error: unknown) =>
        current &&
        setTable((before) => ({
          of: asked,
          table: of,
          problem: messageOf(error),
          ...(before?.table === of && before.last !== undefined && { last: before.last }),
        })),
    );
    // Another page was asked: what is said of this one comes too late.
    return () => {
      current = false;
    };
  }, [name, of, asked]);

  const shown = table?.table === of ? table : undefined;
  const known = shown?.last;
  const problem = shown?.problem;

  // A new page is read from its beginning.
  const top = known === undefined ? "" : JSON.stringify([of, known.fromRow, known.at]);
  const side = known === undefined ? "" : JSON.stringify([of, known.fromColumn]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `top` says which rows are on screen.
  useEffect(() => {
    if (stage.current !== null) stage.current.scrollTop = 0;
  }, [top]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `side` says which columns are on screen.
  useEffect(() => {
    if (stage.current !== null) stage.current.scrollLeft = 0;
  }, [side]);

  const written = (amount: number) => amount.toLocaleString(i18n.locale);
  const said = (answer: TableSaid): string => {
    const shape = answer.shape.map(written).join(" × ");
    const one = answer.shape.length === 0;
    if (answer.values === "number")
      return one ? t`${name}: one number.` : t`${name}: ${shape} numbers.`;
    if (answer.values === "text") return one ? t`${name}: one text.` : t`${name}: ${shape} texts.`;
    return one ? t`${name}: one record.` : t`${name}: ${shape} records.`;
  };

  const go = (change: Partial<Place>) => setPlace({ of, row, column, at, ...change });
  // One value, or a table with nothing in it, has no other page.
  const paged = known !== undefined && known.shape.length > 0 && known.rows.length > 0;
  // The page that is asked for, so that a second press goes on from the first; the server says where it really began.
  const settled = shown?.of === asked && shown.answer !== undefined;
  const firstRow = settled && known !== undefined ? known.fromRow : row;
  const firstColumn = settled && known !== undefined ? known.fromColumn : column;
  // Rows of very long texts come fewer to a page.
  const step =
    known !== undefined && known.fromRow + known.rows.length < known.totalRows
      ? known.rows.length
      : ROWS;

  const head = known !== undefined && (
    <div
      className="stage-foot"
      style={{
        padding: "var(--s-2) var(--s-3)",
        flexWrap: "wrap",
      }}
    >
      <span className="meta" style={{ flex: "1 0 auto", maxWidth: "100%" }}>
        {said(known)}
      </span>
      {paged &&
        known.at.map((_, axis) => {
          const number = axis + 1;
          const most = known.shape[axis] as number;
          const length = written(most);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: an axis has no identity but its place
            <Fragment key={axis}>
              <label
                className="meta"
                style={{ whiteSpace: "nowrap" }}
                htmlFor={`${id}-axis-${axis}`}
              >
                {t`Axis ${number}, of ${length}`}
              </label>
              <PlaceField
                id={`${id}-axis-${axis}`}
                value={(at[axis] ?? 0) + 1}
                max={most}
                width={72}
                onGo={(to) =>
                  go({
                    at: known.at.map((_, other) => (other === axis ? to - 1 : (at[other] ?? 0))),
                  })
                }
              />
            </Fragment>
          );
        })}
      {paged && (
        <>
          <label className="meta" style={{ whiteSpace: "nowrap" }} htmlFor={`${id}-row`}>
            {t`Go to row`}
          </label>
          <PlaceField
            id={`${id}-row`}
            value={firstRow + 1}
            width={88}
            onGo={(to) => go({ row: to - 1 })}
          />
        </>
      )}
    </div>
  );

  const foot = () => {
    if (!paged) return null;
    const fromRow = written(known.fromRow + 1);
    const toRow = written(known.fromRow + known.rows.length);
    const rows = written(known.totalRows);
    const fromColumn = written(known.fromColumn + 1);
    const toColumn = written(known.fromColumn + known.columns.length);
    const columns = written(known.totalColumns);
    return (
      <div
        className="stage-foot meta"
        style={{
          padding: "var(--s-1) var(--s-3)",
          borderTop: "1px solid var(--border)",
          flexWrap: "wrap",
        }}
      >
        <span className="tnum">{t`Rows ${fromRow} to ${toRow} of ${rows}`}</span>
        <Turn
          label={t`Earlier rows`}
          icon="chevron-left"
          onTurn={firstRow > 0 ? () => go({ row: Math.max(0, firstRow - step) }) : undefined}
        />
        <Turn
          label={t`More rows`}
          icon="chevron-right"
          onTurn={
            firstRow + step < known.totalRows ? () => go({ row: firstRow + step }) : undefined
          }
        />
        <span className="grow" />
        <span className="tnum">{t`Columns ${fromColumn} to ${toColumn} of ${columns}`}</span>
        <Turn
          label={t`Earlier columns`}
          icon="chevron-left"
          onTurn={
            firstColumn > 0 ? () => go({ column: Math.max(0, firstColumn - COLUMNS) }) : undefined
          }
        />
        <Turn
          label={t`More columns`}
          icon="chevron-right"
          onTurn={
            firstColumn + COLUMNS < known.totalColumns
              ? () => go({ column: firstColumn + COLUMNS })
              : undefined
          }
        />
      </div>
    );
  };

  const words =
    known?.values === "compound"
      ? known.columns.map((_, n) => known.rows.some((cells) => isWord(cells[n] ?? "")))
      : [];
  // Numbers are set to the right, in the figures of a table; texts read from the left.
  const left = (n: number) => known?.values === "text" || words[n] === true;

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
      {head}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the scroll area on the div */}
      <div
        ref={stage}
        className="stage-doc"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        tabIndex={0}
        aria-label={name ?? t`What is in the file`}
      >
        {nothing !== undefined && (
          <p className="meta" style={{ padding: "var(--s-3)" }}>
            {nothing}
          </p>
        )}
        {nothing !== undefined && onDetails !== undefined && (
          <p style={{ padding: "0 var(--s-3)" }}>
            <button className="btn btn-sm" type="button" onClick={onDetails}>
              {t`Show Details`}
            </button>
          </p>
        )}
        {problem !== undefined && (
          <p className="meta" style={{ padding: "var(--s-3)" }}>
            {problem}
          </p>
        )}
        {problem === undefined && known !== undefined && known.rows.length > 0 && (
          <table
            className="table"
            style={{ tableLayout: "auto", width: "max-content", minWidth: "100%" }}
          >
            <thead>
              <tr>
                <th scope="col">{t`Row`}</th>
                {known.columns.map((column, place) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a column has no identity but its place
                  <th key={place} scope="col" className={left(place) ? undefined : "r"}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(known.values === "text" ? known.rows : aligned(known.rows)).map((cells, line) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a row has no identity but its place
                <tr key={line}>
                  <td>{written(known.fromRow + line + 1)}</td>
                  {cells.map((value, place) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a cell has no identity but its place
                    <td key={place} className={left(place) ? undefined : "r num"}>
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {foot()}
    </div>
  );
}
