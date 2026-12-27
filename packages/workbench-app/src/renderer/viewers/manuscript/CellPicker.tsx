import { decimalsOf, isTableNumber } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import type { HostApi } from "../types";
import { Facts, useAnswer } from "./Details";
import { PickTable } from "./PickTable";
import {
  besideOwn,
  type KeptChoice,
  type OwnValue,
  ownFacts,
  ownNumber,
  type Put,
  partsOf,
  placeOf,
} from "./references";

/** One number of a kept table: which cell, and how it is printed. What is in it is read by the server. */
export type Cell = Methods["manuscript.value.look"]["params"];

/** What a paper shows is a few rows; a longer table is looked at in Files. */
const ROWS = 500;

/** What would go into the text for a cell, as the server reads it; `undefined` until it answered for this very one. */
export function useLook(
  host: HostApi,
  cell: Cell | undefined,
): { readonly look?: OwnValue; readonly error?: string } {
  const [held, setHeld] = useState<{ cell: Cell; look?: OwnValue; error?: string }>();
  useEffect(() => {
    if (cell === undefined) return;
    let live = true;
    host.request("manuscript.value.look", cell).then(
      (look) => live && setHeld({ cell, look }),
      (error: unknown) => live && setHeld({ cell, error: messageOf(error) }),
    );
    return () => {
      live = false;
    };
  }, [host, cell]);
  return held !== undefined && held.cell === cell ? held : {};
}

/** The numbers of a table the person kept, to take one of them for the text (files-manuscript.html #insert-value-cell). */
export function CellPicker({
  table,
  host,
  cell,
  look,
  put,
  language,
  onCell,
  onPut,
}: {
  table: KeptChoice;
  host: HostApi;
  cell: Cell | undefined;
  look: OwnValue | undefined;
  /** What of the table goes beside the number, and the language it is written in. */
  put: Put;
  language: string | undefined;
  onCell(cell: Cell): void;
  onPut(put: Put): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const unit = useId();
  const node = useRef<HTMLDivElement>(null);
  const { artifact } = table;
  const read = useAnswer(artifact, () =>
    host.request("files.rows", { path: artifact, from: 0, count: ROWS }),
  );
  if (!read) return null;
  // What says how sure a value is goes with the value.
  const pressable = (text: string, column: number) =>
    isTableNumber(text) && read.columns[column] !== "±";
  const text = cell && read.rows[cell.row]?.[cell.column];
  const most = text === undefined ? 0 : decimalsOf(text);
  let reached = cell !== undefined;
  const move = (event: KeyboardEvent) => {
    const way = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[
      event.key
    ];
    const at = (event.target as HTMLElement).dataset.cell?.split(",").map(Number);
    if (way === undefined || at === undefined) return;
    event.preventDefault();
    let [row = 0, column = 0] = at;
    do {
      row += way[0] as number;
      column += way[1] as number;
      const next = node.current?.querySelector<HTMLElement>(`[data-cell="${row},${column}"]`);
      if (next) return next.focus();
    } while (read.rows[row]?.[column] !== undefined);
  };
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrows go from one button of the table to the next. */}
      <div ref={node} onKeyDown={move}>
        <PickTable
          table={read}
          cell={(value, row, column) => {
            if (!pressable(value, column)) return value;
            const pressed = cell?.row === row && cell.column === column;
            // One stop for the keyboard: the number that is chosen, or the first one.
            const stop = pressed || !reached;
            reached = true;
            return (
              <button
                className="pick-cell"
                type="button"
                data-cell={`${row},${column}`}
                tabIndex={stop ? 0 : -1}
                aria-pressed={pressed}
                onClick={() => onCell({ result: table.id, row, column })}
              >
                {value}
              </button>
            );
          }}
        />
      </div>
      {read.totalRows > read.rows.length && (
        <p className="meta">
          <Trans>
            The first {read.rows.length} of {read.totalRows} rows.
          </Trans>
        </p>
      )}
      {cell === undefined ? (
        <p className="meta">
          <Trans>Choose a number of the table.</Trans>
        </p>
      ) : (
        look && (
          <>
            <p className="fx-title tnum">{ownNumber(look, besideOwn(look, put, language))}</p>
            <p>
              {placeOf(look)}, {look.resultTitle}
            </p>
            {most > 0 && (
              <div className="pick-places">
                <label className="field-label" htmlFor={id}>
                  <Trans>Decimals</Trans>
                </label>
                <select
                  className="select"
                  id={id}
                  value={cell.decimals ?? most}
                  onChange={(event) => onCell({ ...cell, decimals: Number(event.target.value) })}
                >
                  {Array.from({ length: most + 1 }, (_, fewer) => most - fewer).map((many) => (
                    <option key={many} value={many}>
                      {many === most ? t`${many}, as in the table` : many}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="pick-places">
              <label className="field-label" htmlFor={unit}>
                <Trans>Unit</Trans>
              </label>
              <input
                className="input"
                id={unit}
                type="text"
                value={put.unit ?? look.unit ?? ""}
                onChange={(event) => onPut({ ...put, unit: event.target.value })}
              />
            </div>
            {partsOf(look, language).map(({ part, words }) => (
              <label className="pick-quote" key={part}>
                <input
                  type="checkbox"
                  checked={!put.without.includes(part)}
                  onChange={(event) => {
                    const others = put.without.filter((one) => one !== part);
                    onPut({ ...put, without: event.target.checked ? others : [...others, part] });
                  }}
                />
                {words}
              </label>
            ))}
            {look.low !== undefined && look.level === undefined && (
              <p className="meta">
                <Trans>The table does not say of what level the interval is.</Trans>
              </p>
            )}
            {look.uncertainty === undefined && look.low === undefined && (
              <p className="meta">
                <Trans>The table does not say how sure this number is.</Trans>
              </p>
            )}
            <Facts facts={ownFacts(look)} />
          </>
        )
      )}
    </>
  );
}
