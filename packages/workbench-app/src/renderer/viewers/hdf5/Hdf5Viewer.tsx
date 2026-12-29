import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Icon, type IconName } from "../../ui/Icon";
import { Opening } from "../../ui/Opening";
import { formatBytes } from "../../ui/paths";
import { lookMenu } from "../shared/fileMenu";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";

type Tree = Methods["hdf5.tree"]["result"];
type Table = Methods["hdf5.window"]["result"];
type Attributes = Methods["hdf5.attributes"]["result"];
/** What was asked of the server and what it said: the answer, or why there is none, in words. */
type Asked<T> = { readonly of: string; readonly answer?: T; readonly problem?: string };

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
export function aligned(rows: readonly (readonly string[])[]): readonly (readonly string[])[] {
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

/**
 * A place typed as a number, from 1. The page moves when the person is done with it (Enter, an arrow, leaving the
 * field) and not at every figure: that is the `change` event of the browser, which React does not give.
 */
function PlaceField(props: {
  id: string;
  value: number;
  max?: number;
  width: number;
  onGo(value: number): void;
}) {
  const { id, value, max, width } = props;
  const [written, setWritten] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const input = field.current;
    const done = () => {
      const { max: most = Number.MAX_SAFE_INTEGER, onGo } = latest.current;
      const asked = Math.trunc(Number(input?.value));
      setWritten(undefined);
      if (input?.value) onGo(Math.min(most, Math.max(1, asked)));
    };
    input?.addEventListener("change", done);
    return () => input?.removeEventListener("change", done);
  }, []);
  return (
    <input
      ref={field}
      className="input tnum"
      id={id}
      type="number"
      min={1}
      max={max}
      value={written ?? value}
      style={{ width }}
      onChange={(event) => setWritten(event.currentTarget.value)}
      onBlur={() => setWritten(undefined)}
    />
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

/**
 * An HDF5 file (files-media.html #dataset, #dataset-axes): the tables it holds, and the one that is chosen, a page of
 * rows and columns at a time. The server reads the file where it is; only what is on screen comes here.
 */
export default function Hdf5Viewer({ document, host }: ViewerProps) {
  const { t, i18n } = useLingui();
  const { path, revision } = document;
  const id = useId();
  const stage = useRef<HTMLDivElement>(null);
  // The file as it is now: a change on disk is another file to ask about.
  const file = JSON.stringify([path, revision]);
  const [tree, setTree] = useState<Asked<Tree>>();
  const [chosen, setChosen] = useState<string>();
  const [place, setPlace] = useState<Place>();
  // `last` is the page before, of the same table: it stays on screen until the next one is here.
  const [table, setTable] = useState<Asked<Table> & { readonly table: string; last?: Table }>();
  const [about, setAbout] = useState<Asked<Attributes>>();

  useEffect(() => {
    let current = true;
    host.request("hdf5.tree", { path }).then(
      (answer) => current && setTree({ of: file, answer }),
      (error: unknown) => current && setTree({ of: file, problem: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, file]);

  const datasets =
    tree?.of === file
      ? (tree.answer?.entries.filter((entry) => entry.kind === "dataset") ?? [])
      : [];
  const entry = datasets.find(({ path: name }) => name === chosen) ?? datasets[0];
  const dataset = entry?.path;
  const inFile = JSON.stringify([file, dataset]);
  // A table begins at its first row, at the first place of the other axes; so does one of a file that changed.
  const { row, column, at } =
    place?.of === inFile ? place : { row: 0, column: 0, at: [] as readonly number[] };
  const asked = JSON.stringify([inFile, row, column, at]);

  useEffect(() => {
    if (dataset === undefined) return;
    let current = true;
    const [, fromRow, fromColumn, places] = JSON.parse(asked) as [string, number, number, number[]];
    const page = { path, dataset, rows: ROWS, columns: COLUMNS, fromRow, fromColumn };
    host.request("hdf5.window", places.length === 0 ? page : { ...page, at: places }).then(
      (answer) => current && setTable({ of: asked, table: inFile, answer, last: answer }),
      (error: unknown) =>
        current &&
        setTable((before) => ({
          of: asked,
          table: inFile,
          problem: messageOf(error),
          ...(before?.table === inFile && before.last !== undefined && { last: before.last }),
        })),
    );
    // Another page was asked: what is said of this one comes too late.
    return () => {
      current = false;
    };
  }, [host, path, dataset, inFile, asked]);

  useEffect(() => {
    if (dataset === undefined) return;
    let current = true;
    host.request("hdf5.attributes", { path, dataset }).then(
      (answer) => current && setAbout({ of: inFile, answer }),
      (error: unknown) => current && setAbout({ of: inFile, problem: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [host, path, dataset, inFile]);

  const shown = table?.table === inFile ? table : undefined;
  const known = shown?.last;
  const problem = shown?.problem;

  // A new page is read from its beginning.
  const top = known === undefined ? "" : JSON.stringify([inFile, known.fromRow, known.at]);
  const side = known === undefined ? "" : JSON.stringify([inFile, known.fromColumn]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `top` says which rows are on screen.
  useEffect(() => {
    if (stage.current !== null) stage.current.scrollTop = 0;
  }, [top]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `side` says which columns are on screen.
  useEffect(() => {
    if (stage.current !== null) stage.current.scrollLeft = 0;
  }, [side]);

  const bytes = formatBytes(document.read.bytes);
  const count = datasets.length;
  const size =
    tree?.of === file && tree.answer !== undefined
      ? `${t`${plural(count, { one: "# table", other: "# tables" })}`}, ${bytes}`
      : bytes;

  const notShown = ({ notShown: why, type = "" }: Attributes["attributes"][number]): string => {
    switch (why) {
      case "empty":
        return t`Holds no value`;
      case "large":
        return t`Too large to be shown`;
      case "kind":
        return t`Of a kind that cannot be shown (${type})`;
      default:
        return t`Could not be read`;
    }
  };
  const facts: (readonly [string, string])[] = [];
  if (entry !== undefined) {
    facts.push([t`Table`, entry.path]);
    if (entry.type !== undefined && /^(?:u?int|float)\d+$/.test(entry.type))
      facts.push([t`Numbers`, entry.type]);
    if (about?.of === inFile) {
      for (const attribute of about.answer?.attributes ?? [])
        facts.push([attribute.name, attribute.value ?? notShown(attribute)]);
      const more = about.answer?.more ?? 0;
      if (more > 0)
        facts.push([t`Attributes`, t`${plural(more, { one: "# more", other: "# more" })}`]);
      if (about.problem !== undefined) facts.push([t`Attributes`, about.problem]);
    }
  }
  useContribution(host, { size, facts, menu: lookMenu(host) }, JSON.stringify([size, facts]));

  if (tree?.of === file && tree.problem !== undefined)
    return (
      <div className="fx-empty">
        <h2>{t`This file cannot be shown`}</h2>
        <p>{tree.problem}</p>
      </div>
    );

  if (tree?.of !== file) return <Opening path={path} />;

  const written = (amount: number) => amount.toLocaleString(i18n.locale);
  const said = (answer: Table): string => {
    const name = answer.dataset;
    const shape = answer.shape.map(written).join(" × ");
    const one = answer.shape.length === 0;
    if (answer.values === "number")
      return one ? t`${name}: one number.` : t`${name}: ${shape} numbers.`;
    if (answer.values === "text") return one ? t`${name}: one text.` : t`${name}: ${shape} texts.`;
    return one ? t`${name}: one record.` : t`${name}: ${shape} records.`;
  };
  // Numbers are set to the right, in the figures of a table; texts read from the left.
  const right = known?.values !== "text";

  const go = (change: Partial<Place>) => setPlace({ of: inFile, row, column, at, ...change });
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
        ...(known.at.length > 1 && { flexWrap: "wrap" }),
      }}
    >
      <span className="meta grow">{said(known)}</span>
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
        style={{ padding: "var(--s-1) var(--s-3)", borderTop: "1px solid var(--border)" }}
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

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the list of tables on the div */}
      <div className="data-tree" aria-label={t`What is in the file`}>
        {datasets.map(({ path: name }) => (
          <button
            key={name}
            className="btn btn-sm btn-ghost"
            type="button"
            aria-pressed={name === dataset}
            onClick={() => setChosen(name)}
          >
            <Icon name="table" />
            {name}
          </button>
        ))}
        {tree?.of === file && tree.answer?.truncated === true && (
          <p className="meta">{t`The file holds more than is named here.`}</p>
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {head}
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the scroll area on the div */}
        <div
          ref={stage}
          className="stage-doc"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
          tabIndex={0}
          aria-label={dataset ?? t`What is in the file`}
        >
          {tree?.of === file && tree.answer !== undefined && dataset === undefined && (
            <p className="meta" style={{ padding: "var(--s-3)" }}>
              {t`This file holds no tables.`}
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
                  {known.columns.map((name, place) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a column has no identity but its place
                    <th key={place} scope="col" className={right ? "r" : undefined}>
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(right ? aligned(known.rows) : known.rows).map((cells, line) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a row has no identity but its place
                  <tr key={line}>
                    <td>{written(known.fromRow + line + 1)}</td>
                    {cells.map((value, place) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: a cell has no identity but its place
                      <td key={place} className={right ? "r num" : undefined}>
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
    </div>
  );
}
