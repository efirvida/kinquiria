import type { MapGrid } from "@kinquiria/formats";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { Icon } from "../../ui/Icon";
import { Line } from "../shared/parts";
import { type Outcome, Said } from "./SeriesStep";

/** How many places are read each way of a map where no cells are seen, until the person says another number. */
const PLACES = 10;
const MOST = 200;
const isCount = (text: string) => /^\d+$/.test(text) && Number(text) > 0 && Number(text) <= MOST;

/** Reads a map of colour: how many cells it has, and where it is (chart-data.html #read-map). */
export function ReadMap({
  found,
  marking,
  outcome,
  empty,
  onRead,
  onMark,
}: {
  /** The cells that were seen. */
  found: Pick<MapGrid, "columns" | "rows"> | undefined;
  /** The place of the map is being marked on the picture. */
  marking: boolean;
  outcome: Outcome | undefined;
  /** How many points have a colour that is not on the scale. */
  empty: number;
  onRead(columns: number, rows: number): void;
  onMark(): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const [columns, setColumns] = useState(String(found?.columns ?? PLACES));
  const [rows, setRows] = useState(String(found?.rows ?? PLACES));
  const ready = isCount(columns) && isCount(rows);
  const input = (name: string, label: string, value: string, set: (value: string) => void) => (
    <div>
      <label className="field-label" htmlFor={`${id}-${name}`}>
        {label}
      </label>
      <input
        className="input num"
        id={`${id}-${name}`}
        inputMode="numeric"
        value={value}
        aria-invalid={!isCount(value) || undefined}
        onChange={({ target }) => set(target.value.trim())}
      />
    </div>
  );
  return (
    <section className="cd-group" aria-labelledby={id}>
      <h2 id={id}>
        <Trans>Read the map</Trans>
      </h2>
      <Line icon="info">
        <Trans>
          Each cell gives the value that its colour has on the scale. In a map without cells, say
          how many places to read.
        </Trans>
      </Line>
      <div className="cd-two">
        {input("columns", t`Columns`, columns, setColumns)}
        {input("rows", t`Rows`, rows, setRows)}
      </div>
      <div className="cd-actions">
        <button
          className="btn btn-sm"
          type="button"
          disabled={!ready}
          title={ready ? undefined : t`Write how many, from 1 to ${MOST}`}
          onClick={() => onRead(Number(columns), Number(rows))}
        >
          <Icon name="search" />
          <Trans>Read the cells</Trans>
        </button>
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          aria-pressed={marking}
          title={t`Drag over the map on the picture, without its axes`}
          onClick={onMark}
        >
          <Trans>Mark where the map is</Trans>
        </button>
      </div>
      {outcome && <Said outcome={outcome} />}
      {empty > 0 && (
        <Line icon="alert" look="warn">
          {plural(empty, {
            one: "One place has a colour that is not on the scale: the table leaves it empty.",
            other: "# places have a colour that is not on the scale: the table leaves them empty.",
          })}
        </Line>
      )}
    </section>
  );
}
