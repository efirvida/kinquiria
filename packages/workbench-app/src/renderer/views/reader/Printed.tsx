import { isFormula, joinedTable, type PrintedSource, type TableFile } from "@kinquiria/formats";
import type { Rect } from "@kinquiria/library/annotations";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useId, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { drawFigure } from "../../pdf/figure-picture";
import { URGENCY } from "../../pdf/page-work";
import type { Printed } from "../../pdf/types";
import { goFile } from "../../route";
import { AskDialog } from "../../ui/AskDialog";
import { AskPicture, pngOf } from "../../ui/AskPicture";
import { copyText } from "../../ui/clipboard";
import { Icon, type IconName } from "../../ui/Icon";
import { Equation } from "../../ui/Math";

/** What is read: a box of a page of the PDF that is open. */
export interface PrintedBox {
  readonly doc: PDFDocumentProxy;
  readonly handle: string;
  readonly page: number;
  readonly rect: Rect;
}
type As = "table" | "equation";

/** How much larger than on the page the picture that is sent is. */
const SENT_AT = 3;

function useRead() {
  const bridge = useBridge();
  return ({ handle, page, rect: [x, y, width, height] }: PrintedBox, as: As): Promise<Printed> =>
    bridge.request("reader.extract", { handle, page, x, y, width, height, as });
}

function Said({
  icon,
  doubt = false,
  children,
}: {
  icon: IconName;
  doubt?: boolean;
  children: ReactNode;
}) {
  return (
    <p className={`rd-x-note${doubt ? " is-doubt" : ""}`}>
      <Icon name={icon} />
      <span>{children}</span>
    </p>
  );
}

/** Why an equation was not read. */
function useUnread(): (printed: Printed) => string {
  const { t } = useLingui();
  return ({ unread }) => {
    if (unread === "lines")
      return t`Its LaTeX could not be read here: its lines cannot be told apart.`;
    if (unread === "cut")
      return t`Its LaTeX could not be read here: a part of it seems to be outside the box.`;
    if (unread === "empty")
      return t`Its LaTeX could not be read here: this part of the page has no text.`;
    return t`Its LaTeX could not be read here: it has a sign that the PDF does not name.`;
  };
}

/** The agent copies what is printed in the box, when the person sends it (reader.html #extract-permission). */
function AskToRead({
  box,
  as,
  onRead,
}: {
  box: PrintedBox;
  as: As;
  onRead(printed: Printed, by: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  return (
    <AskPicture
      className="rd-x-ask"
      label={t`Ask the agent to read it`}
      note={t`The agent copies what is printed in it. Only this picture is sent, once. Compare what it reads with the page.`}
      refused={t`The agent did not read it`}
      draw={async () =>
        pngOf(
          await drawFigure(box.doc, box.page, box.rect, {
            scale: SENT_AT,
            colours: undefined,
            urgency: URGENCY.inView,
          }),
        )
      }
      send={async (picture) => {
        const { by, ...printed } = await bridge.request("reader.transcribe", { picture, as });
        onRead(printed, by);
      }}
    >
      {(why) => <Said icon="info">{why}</Said>}
    </AskPicture>
  );
}

/** The box as it is on the page, beside what was read from it. */
function Beside({
  page,
  picture,
  more = [],
  children,
}: {
  page: number;
  picture: ReactNode;
  /** The pages it goes on in. */
  more?: readonly { readonly page: number; readonly picture: ReactNode }[];
  children: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <div className="rd-x">
      <section aria-label={t`On the page`}>
        <h3>
          <Trans>On the page · p. {page}</Trans>
        </h3>
        {picture}
        {more.map(({ page, picture }) => (
          <Fragment key={page}>
            <h3>
              <Trans>On the page · p. {page}</Trans>
            </h3>
            {picture}
          </Fragment>
        ))}
      </section>
      <section aria-label={t`What was read`}>
        <h3>
          <Trans>What was read</Trans>
        </h3>
        {children}
      </section>
    </div>
  );
}

/** The equation of a box as LaTeX (reader.html #extract-equation). */
export function EquationDialog({
  box,
  name,
  picture,
  onClose,
}: {
  box: PrintedBox;
  name: string;
  picture: ReactNode;
  onClose(): void;
}) {
  const { t } = useLingui();
  const read = useRead();
  const unread = useUnread();
  const id = useId();
  const [printed, setPrinted] = useState<Printed>();
  const [asked, setAsked] = useState(false);
  const [text, setText] = useState("");
  const [failure, setFailure] = useState<string>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the box does not change while the dialog is open.
  useEffect(() => {
    read(box, "equation").then(
      (answer) => {
        setPrinted(answer);
        setText((typed) => typed || (answer.latex ?? ""));
      },
      (error) => setFailure(messageOf(error)),
    );
  }, []);
  const latex = text.trim();
  return (
    <AskDialog
      title={name}
      wide
      action={t`Copy LaTeX`}
      ready={latex !== ""}
      act={async () => {
        if (!(await copyText(latex))) throw new Error(t`It could not be copied.`);
      }}
      onClose={onClose}
    >
      <Beside page={box.page} picture={picture}>
        {latex !== "" && (
          <div className="rd-math">
            <Equation src={latex} display />
          </div>
        )}
        <div className="dialog-field">
          <label className="field-label" htmlFor={id}>
            LaTeX
          </label>
          <textarea
            className="textarea mono"
            id={id}
            rows={3}
            spellCheck={false}
            data-autofocus
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        {failure !== undefined && (
          <Said icon="alert" doubt>
            {failure}
          </Said>
        )}
        {asked ? (
          <Said icon="sparkle" doubt>
            <Trans>Read by the agent. Compare each sign with the page.</Trans>
          </Said>
        ) : printed?.unread !== undefined ? (
          <Said icon="alert" doubt>
            {unread(printed)}
          </Said>
        ) : printed !== undefined ? (
          <Said icon="info">
            <Trans>
              Read from the signs of the PDF. Compare it with the page, and type over it to correct
              it.
            </Trans>
          </Said>
        ) : null}
        {printed?.unread !== undefined && !asked && (
          <AskToRead
            box={box}
            as="equation"
            onRead={(answer) => {
              setText(answer.latex ?? "");
              setAsked(true);
            }}
          />
        )}
      </Beside>
    </AskDialog>
  );
}

const DISPLAYED = /\$\$([\s\S]+?)\$\$/;

/**
 * The LaTeX of the equation a note is on (reader.html #equation-note): it is written in the note, between `$$`, and drawn here to be
 * compared with the page. `known` says that the box is an equation; another box gets it only when what it has is a formula.
 */
export function EquationOfNote({
  box,
  known,
  text,
  onText,
}: {
  box: PrintedBox;
  known: boolean;
  text: string;
  onText(change: (text: string) => string): void;
}) {
  const read = useRead();
  const unread = useUnread();
  const [printed, setPrinted] = useState<Printed>();
  const put = (latex: string) =>
    onText((typed) => (DISPLAYED.test(typed) ? typed : `$$${latex}$$\n${typed}`));
  // biome-ignore lint/correctness/useExhaustiveDependencies: it is read once, when the form opens on a note without words.
  useEffect(() => {
    if (text.trim() !== "") return;
    let live = true;
    read(box, "equation").then(
      (answer) => {
        if (!live) return;
        setPrinted(answer);
        if (answer.latex !== undefined && (known || isFormula(answer.latex))) put(answer.latex);
      },
      // The note can be written without it.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  const latex = DISPLAYED.exec(text)?.[1]?.trim();
  if (latex !== undefined && latex !== "")
    return (
      <div className="rd-math">
        <Equation src={latex} display />
      </div>
    );
  if (!known || printed?.unread === undefined) return null;
  return (
    <>
      <Said icon="alert" doubt>
        {unread(printed)}
      </Said>
      <AskToRead
        box={box}
        as="equation"
        onRead={(answer) => answer.latex !== undefined && put(answer.latex)}
      />
    </>
  );
}

const NUMBERS = /^[<>≤≥~≈±+\-−–]?\s*[\d.,]*\d/;

/** The table of a box, to correct and to keep as a CSV (reader.html #extract). */
export function TableDialog({
  box,
  name,
  work,
  source,
  picture,
  nextOf,
  pictureOf,
  onClose,
}: {
  box: PrintedBox;
  name: string;
  /** The work it is in, for the name of the file. */
  work: string;
  source: PrintedSource;
  picture: ReactNode;
  /** Where it goes on, on the page after the one it is on. */
  nextOf(page: number): Rect | undefined;
  pictureOf(page: number, rect: Rect): ReactNode;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const read = useRead();
  const [printed, setPrinted] = useState<Printed>();
  const [by, setBy] = useState<string>();
  const [changed, setChanged] = useState<TableFile["changed"]>([]);
  const [failure, setFailure] = useState<string>();
  const [more, setMore] = useState<readonly { page: number; box: Rect }[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the box does not change while the dialog is open.
  useEffect(() => {
    read(box, "table").then(setPrinted, (error) => setFailure(messageOf(error)));
  }, []);
  const table = printed?.table;
  const nextPage = (more.at(-1)?.page ?? box.page) + 1;
  const next = by === undefined ? nextOf(nextPage - 1) : undefined;
  const [adding, setAdding] = useState(false);
  const goOn = async (rect: Rect) => {
    if (adding) return;
    setAdding(true);
    setFailure(undefined);
    try {
      const { table: rest } = await read({ ...box, page: nextPage, rect }, "table");
      const joined =
        table === undefined || rest === undefined ? undefined : joinedTable(table, rest);
      if (joined === undefined)
        setFailure(t`The table on page ${nextPage} has other columns, so its rows were not added.`);
      else {
        setPrinted({ table: joined });
        // The line that said that it goes on is no row any more, and what was written on it is of no other.
        const kept = joined.rows.findIndex((row, at) => row !== table?.rows[at]);
        setChanged((known) => known.filter(({ row }) => kept < 0 || row < kept));
        setMore((known) => [...known, { page: nextPage, box: rect }]);
      }
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setAdding(false);
    }
  };
  const spanAt = (row: number, column: number) =>
    table?.spans?.find(
      (one) =>
        row >= one.row &&
        row < one.row + one.rows &&
        column >= one.column &&
        column < one.column + one.columns,
    );
  const change = (row: number, column: number, value: string) =>
    setChanged((known) => {
      const others = known.filter((one) => one.row !== row || one.column !== column);
      return table?.rows[row]?.[column] === value ? others : [...others, { row, column, value }];
    });
  /** Enter goes to the cell under it, as in a sheet: it does not save the table. */
  const down = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const cell = event.currentTarget.closest("td, th") as HTMLTableCellElement | null;
    const rows = [...(cell?.closest("table")?.rows ?? [])];
    const at = rows.indexOf(cell?.parentElement as HTMLTableRowElement);
    // A cell can cover others: the one under it is the next of its column.
    const column = cell?.dataset.column ?? "0";
    rows
      .slice(at + 1)
      .flatMap((row) => [...row.cells].filter((one) => one.dataset.column === column))[0]
      ?.querySelector("input")
      ?.focus();
  };
  const body = table?.rows.slice(table.headRows) ?? [];
  const isRight = (column: number) => {
    const filled = body.map((row) => row[column] ?? "").filter((value) => value !== "");
    return column > 0 && filled.filter((value) => NUMBERS.test(value)).length > filled.length / 2;
  };
  const line = (cells: readonly string[], row: number, isHead: boolean) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the rows and the columns of a printed table do not move.
    <tr key={row}>
      {cells.map((value, column) => {
        const span = spanAt(row, column);
        if (span !== undefined && (span.row !== row || span.column !== column)) return null;
        const last = column + (span?.columns ?? 1);
        const own = changed.find((one) => one.row === row && one.column === column);
        const Cell = isHead ? "th" : "td";
        const look = [isRight(column) && "r", own && "is-doubt"].filter(Boolean).join(" ");
        return (
          <Cell
            // biome-ignore lint/suspicious/noArrayIndexKey: as above.
            key={column}
            data-column={column}
            {...(span !== undefined && span.columns > 1 ? { colSpan: span.columns } : {})}
            {...(span !== undefined && span.rows > 1 ? { rowSpan: span.rows } : {})}
            {...(isHead ? { scope: "col" } : {})}
            {...(look === "" ? {} : { className: look })}
          >
            <input
              value={own?.value ?? value}
              title={own === undefined ? undefined : t`Printed: ${value}`}
              aria-label={
                isHead
                  ? last > column + 1
                    ? t`Head, columns ${column + 1} to ${last}`
                    : t`Head, column ${column + 1}`
                  : column === 0
                    ? t`Row name`
                    : t`${cells[0]}, column ${column + 1}`
              }
              onChange={(event) => change(row, column, event.target.value)}
              onKeyDown={down}
            />
          </Cell>
        );
      })}
    </tr>
  );
  const save = async () => {
    if (table === undefined) return;
    const file: TableFile = {
      version: 1,
      source,
      ...(table.caption === undefined ? {} : { caption: table.caption }),
      headRows: table.headRows,
      printed: table.rows,
      changed,
      ...(table.spans === undefined ? {} : { spans: table.spans }),
      ...(more.length === 0 ? {} : { more }),
      ...(by === undefined ? {} : { by }),
    };
    const { path } = await bridge.request("tables.create", {
      name: `${work} ${name}`,
      table: file,
    });
    goFile(path);
  };
  return (
    <AskDialog
      title={name}
      wide
      {...(table === undefined ? {} : { action: t`Save as CSV`, act: save })}
      onClose={onClose}
    >
      <Beside
        page={box.page}
        picture={picture}
        more={more.map((one) => ({ page: one.page, picture: pictureOf(one.page, one.box) }))}
      >
        {table !== undefined && (
          <div className="rd-x-table">
            <table className="table">
              <thead>
                {table.rows.slice(0, table.headRows).map((cells, row) => line(cells, row, true))}
              </thead>
              <tbody>{body.map((cells, row) => line(cells, row + table.headRows, false))}</tbody>
            </table>
          </div>
        )}
        {table !== undefined && next !== undefined && (
          <div className="rd-x-ask">
            <button
              className="btn btn-sm"
              type="button"
              aria-busy={adding}
              disabled={adding}
              onClick={() => void goOn(next)}
            >
              <Icon name="plus" />
              <Trans>Add the rows of page {nextPage}</Trans>
            </button>
          </div>
        )}
        {failure !== undefined && (
          <Said icon="alert" doubt>
            {failure}
          </Said>
        )}
        {by !== undefined && (
          <Said icon="sparkle" doubt>
            <Trans>Read by the agent. Compare each value with the page.</Trans>
          </Said>
        )}
        {changed.length > 0 ? (
          <Said icon="pencil">
            {t`${plural(changed.length, { one: "You changed # value.", other: "You changed # values." })} The printed values are kept beside yours.`}
          </Said>
        ) : (
          table !== undefined &&
          by === undefined && (
            <Said icon="info">
              <Trans>
                Read from the text of the PDF. Type over a cell to correct it; the value as printed
                is kept beside it. The CSV writes numbers as programs read them. A cell that is
                empty on the page stays empty.
              </Trans>
            </Said>
          )
        )}
        {printed?.unread !== undefined && (
          <>
            <Said icon="alert" doubt>
              {printed.unread === "empty"
                ? t`No table could be read here: this part of the page has no text.`
                : t`No table could be read here: its columns could not be told apart.`}
            </Said>
            <AskToRead
              box={box}
              as="table"
              onRead={(answer, model) => {
                setPrinted(answer);
                setBy(model);
              }}
            />
          </>
        )}
      </Beside>
    </AskDialog>
  );
}
