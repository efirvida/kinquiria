import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { passageHref, readerHref } from "../../pdf/target";
import { Failure } from "../../ui/Failure";
import { Icon, type IconName } from "../../ui/Icon";
import { useLeft } from "../../ui/useLeft";
import { useSay } from "../library/vocabulary-ui";
import {
  CELL_FILTERS,
  type Cell,
  type CellShown,
  cellCounts,
  type Field,
  movedCell,
  type Review,
  type ValueRow,
} from "./systematic-model";

const ICON: Record<CellShown, IconName> = {
  proposed: "sparkle",
  confirmed: "check",
  changed: "pencil",
  none: "minus-circle",
  invalid: "alert",
};
const LOOK: Record<CellShown, string> = {
  proposed: " is-suggested",
  invalid: " is-conflict",
  none: "",
  confirmed: " is-include",
  changed: " is-include",
};

function useStates(): Record<CellShown, string> {
  const { t } = useLingui();
  return {
    proposed: t({ message: "Suggested", context: "a value" }),
    confirmed: t({ message: "Confirmed", context: "a value" }),
    changed: t({ message: "Written by you", context: "a value" }),
    none: t`Not reported`,
    invalid: t`Quote not found`,
  };
}

/** The value selected, in the dock: where it comes from, and what the person does with it. */
function CellPanel({
  review,
  row,
  field,
  cell,
}: {
  review: Review;
  row: ValueRow;
  field: Field;
  /** Nothing yet: nobody read this value. */
  cell: Cell | undefined;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { fail } = useSay();
  const states = useStates();
  const shown = cell?.shown;
  const value = shown === "none" ? t`Not reported` : cell?.value;
  const [changing, setChanging] = useState(false);
  const [next, setNext] = useState(shown === "none" ? "" : (cell?.value ?? ""));
  const [quote, setQuote] = useState("");
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const sentence = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (changing) input.current?.focus();
  }, [changing]);
  const on = { id: review.id, key: row.key, field: field.id };
  const set = (act: "confirm" | "none") =>
    void bridge.request("systematic.value.set", { ...on, act }).catch(fail);
  const save = async () => {
    if (quote.trim() === "") return sentence.current?.focus();
    setBusy(true);
    setFailure(undefined);
    try {
      await bridge.request("systematic.value.set", {
        ...on,
        act: "change",
        value: next,
        quote: quote.trim(),
      });
      setChanging(false);
      setQuote("");
    } catch (error) {
      setFailure(messageOf(error));
    }
    setBusy(false);
  };
  const choices = field.choices?.length ?? 0;
  const kind =
    field.kind === "text" ? t`text` : field.kind === "number" ? t`number` : t`one of ${choices}`;
  return (
    <section className="ref-sec">
      <p className="ref-line">{row.name}</p>
      <h2 className="ref-title">{value === undefined ? field.name : `${field.name}: ${value}`}</h2>
      {shown !== undefined && (
        <p className={`rv-verdict${LOOK[shown]}`}>
          <Icon name={ICON[shown]} />
          {states[shown]}
        </p>
      )}
      {cell?.quote !== undefined && cell.quote !== "" ? (
        <>
          <blockquote className="rv-quote">{cell.quote}</blockquote>
          <p className="meta">
            {cell.page !== undefined && t`Page ${cell.page}`}
            {shown === "invalid" &&
              `${cell.page === undefined ? "" : ". "}${t`This sentence is not on the page: check it before you use the value.`}`}
          </p>
        </>
      ) : (
        shown === "none" && <p className="meta">{t`Read in full: the text does not say.`}</p>
      )}
      <div className="ref-actions">
        {shown === "proposed" && (
          <button className="btn btn-primary" type="button" onClick={() => set("confirm")}>
            {t`Confirm`}
          </button>
        )}
        {shown === "invalid" ? (
          <button className="btn" type="button" onClick={() => setChanging(true)}>
            {t`Correct…`}
          </button>
        ) : (
          <button className="btn" type="button" onClick={() => setChanging(true)}>
            {shown === undefined ? t`Write it…` : t`Change…`}
          </button>
        )}
        {shown !== "none" && (
          <button className="btn" type="button" onClick={() => set("none")}>
            {t`Not reported`}
          </button>
        )}
        {row.ref !== undefined && (
          <a
            className="btn btn-ghost"
            href={
              cell?.page === undefined
                ? readerHref({ ref: row.ref })
                : passageHref(row.ref, cell.page, cell.quote ?? "")
            }
          >
            <Icon name="book-open" />
            {t`Open the page`}
          </a>
        )}
      </div>
      <form
        className="rv-form"
        id="rv-change"
        hidden={!changing}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="field-label" htmlFor="rv-new">{t`Value (${kind})`}</label>
        <input
          className="input"
          id="rv-new"
          ref={input}
          value={next}
          onChange={(event) => setNext(event.target.value)}
        />
        <label className="field-label" htmlFor="rv-new-quote">{t`Sentence that shows it`}</label>
        <textarea
          className="textarea"
          id="rv-new-quote"
          rows={2}
          ref={sentence}
          placeholder={t`Select it in the text, or paste it`}
          value={quote}
          onChange={(event) => setQuote(event.target.value)}
        />
        {failure !== undefined && <Failure>{failure}</Failure>}
        <div className="card-actions">
          <button className="btn btn-sm btn-primary" type="submit" disabled={busy}>
            {t`Save`}
          </button>
        </div>
      </form>
    </section>
  );
}

/** Extraction (reviews.html#extraction): the values of each included work, and the one selected in the dock. */
export function useExtraction({
  active,
  page,
  review,
  onDetails,
}: {
  active: boolean;
  /** The id of the review in the address, before the review is read. */
  page: string | undefined;
  review: Review | undefined;
  onDetails(): void;
}): { main: ReactNode; details: ReactNode } {
  const { t } = useLingui();
  const states = useStates();
  const [only, setOnly] = useState<CellShown | "">("");
  // The sentence of a value is copied in the reader: on the way back the value is still the one chosen.
  const [picked, setPicked] = useLeft<{ key: string; field: string } | undefined>(
    page === undefined ? undefined : `review:${page}:value`,
    undefined,
  );
  const [focus, setFocus] = useState(0);
  const table = useRef<HTMLTableElement>(null);
  const id = review?.id;
  const values = useRequest("systematic.values", active && id !== undefined ? { id } : null);
  useEvent("systematic.changed", (changed) => {
    if (changed.id === id) values.reload();
  });
  useEffect(() => {
    if (focus > 0) table.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }, [focus]);
  const fields = values.data?.fields ?? [];
  const rows = values.data?.rows ?? [];
  const row = rows.find(({ key }) => key === picked?.key);
  const field = fields.find((one) => one.id === picked?.field);
  const counts = cellCounts(rows);
  const pick = (to: readonly [number, number]) => {
    const key = rows[to[0]]?.key;
    const column = fields[to[1]]?.id;
    if (key === undefined || column === undefined) return;
    setPicked({ key, field: column });
    setFocus((count) => count + 1);
    onDetails();
  };
  const filters: Record<(typeof CELL_FILTERS)[number], string> = {
    proposed: t`To confirm`,
    invalid: t`Quote not found`,
    none: t`Not reported`,
  };
  const { proposed, invalid, none } = counts;
  const shown = rows.length;
  const included = review?.full.include ?? shown;
  const main = (
    <section className="rv-part" id="part-extraction" aria-label={t`Extraction`} hidden={!active}>
      <div className="toolbar" role="toolbar" aria-label={t`Values`}>
        <label className="sr-only" htmlFor="rv-cells-show">{t`Show`}</label>
        <select
          className="select"
          id="rv-cells-show"
          value={only}
          onChange={(event) => setOnly(event.target.value as CellShown | "")}
        >
          <option value="">{t`All values`}</option>
          {CELL_FILTERS.map((state) => (
            <option key={state} value={state}>
              {filters[state]}
            </option>
          ))}
        </select>
        <span className="grow" />
        <span className="meta tnum" id="rv-cells-count">
          {values.data !== undefined &&
            t`${proposed} to confirm, ${invalid} quote not found, ${none} not reported`}
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it */}
      <div
        className="table-scroll"
        role="region"
        aria-label={t`Values`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
        tabIndex={0}
      >
        <table
          className="table rv-cells"
          id="rv-cells"
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws the values as a table with role=grid (reviews.html)
          role="grid"
          aria-label={t`Values of each included work`}
          ref={table}
        >
          <colgroup>
            <col style={{ width: 130 }} />
            {fields.map((one) => (
              <col key={one.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{t`Work`}</th>
              {fields.map((one) => (
                <th key={one.id} scope="col">
                  {one.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((one, r) => (
              <tr key={one.key}>
                <td className="cell-title">{one.name}</td>
                {fields.map((column, c) => {
                  const cell = one.cells[column.id];
                  const on = picked?.key === one.key && picked.field === column.id;
                  // With nothing selected the first cell is where the keyboard enters the table.
                  const stop = picked === undefined || row === undefined ? r === 0 && c === 0 : on;
                  const state = cell?.shown;
                  return (
                    <td
                      key={column.id}
                      className={`rv-cell${state === undefined ? "" : ` is-${state}`}${only !== "" && only !== state ? " is-dim" : ""}`}
                      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a cell of the grid, as the mockup draws it
                      role="gridcell"
                      tabIndex={stop ? 0 : -1}
                      aria-selected={on}
                      title={state === undefined ? undefined : states[state]}
                      onClick={() => pick([r, c])}
                      onKeyDown={(event) => {
                        const to = movedCell([r, c], event.key, rows.length, fields.length);
                        if (to === undefined) return;
                        event.preventDefault();
                        pick(to);
                      }}
                    >
                      {state !== undefined && (
                        <>
                          <Icon name={ICON[state]} />
                          <span className="trunc">
                            {state === "none" ? t`Not reported` : cell?.value}
                          </span>
                          {state !== "none" && (
                            <span className="sr-only">, {states[state].toLowerCase()}</span>
                          )}
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="lb-pad meta">
          {values.data === undefined
            ? values.error
            : plural(included, {
                one: `${shown} of # included work.`,
                other: `${shown} of # included works.`,
              })}
        </p>
      </div>
    </section>
  );
  const details =
    review !== undefined && row !== undefined && field !== undefined ? (
      <CellPanel
        key={`${row.key} ${field.id} ${row.cells[field.id]?.shown} ${row.cells[field.id]?.value}`}
        review={review}
        row={row}
        field={field}
        cell={row.cells[field.id]}
      />
    ) : undefined;
  return { main, details };
}
