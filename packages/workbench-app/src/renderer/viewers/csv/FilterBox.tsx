import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type Filter, type Rows, valuesOf } from "./sheet";

/** How many values are listed to choose from; the rest are counted. */
const LISTED = 12;

/** Which rows are shown, by one column (files.html #filter). It hangs from the column's name. */
export function FilterBox({
  name,
  col,
  rows,
  filter,
  anchor,
  onFilter,
  onClose,
}: {
  name: string;
  col: number;
  rows: Rows;
  filter: Filter | undefined;
  anchor: DOMRect;
  /** `undefined` takes the filter away. */
  onFilter(filter: Filter | undefined): void;
  onClose(refocus: boolean): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const values = useMemo(() => valuesOf(rows, col), [rows, col]);
  const listed = values.slice(0, LISTED);
  const [how, setHow] = useState<Filter["how"]>(filter?.how ?? "oneOf");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(filter?.how === "oneOf" ? filter.values : listed.map(([value]) => value)),
  );
  const [value, setValue] = useState(filter && "value" in filter ? filter.value : "");
  const [from, setFrom] = useState(filter?.how === "between" ? filter.from : "");
  const [to, setTo] = useState(filter?.how === "between" ? filter.to : "");
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    element.style.left = `${Math.max(6, Math.min(anchor.left, window.innerWidth - 260))}px`;
    element.style.top = `${Math.min(anchor.bottom + 2, window.innerHeight - element.offsetHeight - 6)}px`;
    element.querySelector("select")?.focus();
  }, [anchor]);
  useEffect(() => {
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) close.current(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, []);
  const submit = () => {
    if (how === "empty" || how === "filled") return onFilter({ how });
    if (how === "between")
      return onFilter(from.trim() === "" && to.trim() === "" ? undefined : { how, from, to });
    if (how === "oneOf")
      return onFilter(chosen.size === values.length ? undefined : { how, values: [...chosen] });
    onFilter(value.trim() === "" ? undefined : { how, value });
  };
  const more = values.length - listed.length;
  return createPortal(
    <div
      ref={box}
      className="menu fx-filter"
      role="dialog"
      aria-label={t`Filter ${name}`}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose(true);
        else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) {
          event.preventDefault();
          submit();
        }
      }}
    >
      <label className="field-label" htmlFor={id}>
        <Trans>Show rows where {name}</Trans>
      </label>
      <select
        className="select"
        id={id}
        value={how}
        onChange={(event) => setHow(event.target.value as Filter["how"])}
      >
        <option value="oneOf">{t`is one of`}</option>
        <option value="contains">{t`contains`}</option>
        <option value="equal">{t`is equal to`}</option>
        <option value="between">{t`is between`}</option>
        <option value="empty">{t`is empty`}</option>
        <option value="filled">{t`is not empty`}</option>
      </select>
      {how === "oneOf" && (
        <ul>
          {listed.map(([one, count]) => (
            <li key={one}>
              <label className="v">
                <input
                  type="checkbox"
                  value={one}
                  checked={chosen.has(one)}
                  onChange={(event) => {
                    const next = new Set(chosen);
                    if (event.target.checked) next.add(one);
                    else next.delete(one);
                    setChosen(next);
                  }}
                />
                {one === "" ? "NA" : one}
                <span className="hint">{count}</span>
              </label>
            </li>
          ))}
          {more > 0 && (
            <li className="meta">
              <Trans>and {more} more values</Trans>
            </li>
          )}
        </ul>
      )}
      {(how === "contains" || how === "equal") && (
        <div className="field">
          <input
            className="input"
            type="text"
            aria-label={t`Value`}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </div>
      )}
      {how === "between" && (
        <div className="field menu-range">
          <input
            className="input"
            type="text"
            aria-label={t`From`}
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
          <input
            className="input"
            type="text"
            aria-label={t`To`}
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </div>
      )}
      <div className="card-actions">
        <button className="btn btn-sm btn-primary" type="button" onClick={submit}>
          <Trans>Filter</Trans>
        </button>
        <button className="btn btn-sm" type="button" onClick={() => onFilter(undefined)}>
          <Trans>Clear</Trans>
        </button>
      </div>
    </div>,
    document.body,
  );
}
