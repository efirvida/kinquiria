import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import type { HostApi } from "../types";
import { Parts } from "./BuildPanel";
import { filtered, type PickerKind, pickerOf, type RowView, step } from "./references";
import { useReferenceList } from "./useReferenceList";

const PREFIX: Record<PickerKind, string> = {
  figure: "pf",
  table: "pt",
  value: "pv",
  passage: "pp",
};

/** The kept figure's image when the server can read it as one; the mockup's icon or sketch otherwise. */
function Thumb({ host, row }: { host: HostApi; row: RowView }) {
  const [url, setUrl] = useState<string>();
  const path = row.thumb.kind === "image" ? row.thumb.path : undefined;
  useEffect(() => {
    if (path === undefined) return;
    let live = true;
    host.request("files.read", { path }).then(
      (read) => live && read.kind === "image" && setUrl(read.dataUrl),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [host, path]);
  if (url !== undefined) return <img src={url} alt="" />;
  if (row.thumb.kind === "icon") return <Icon name={row.thumb.icon} />;
  if (row.thumb.kind === "table")
    return (
      <svg
        viewBox="0 0 48 32"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="5" y="4" width="38" height="24" rx="2" />
        <path d="M5 12h38M5 20h38M19 4v24" />
      </svg>
    );
  return <Icon name="image" />;
}

/**
 * One Insert picker (files-manuscript-references.html #picker-figure, #picker-table, #picker-value, #picker-passage): a filter,
 * the project's references of one type with their states, the exact text choosing one writes, and the keys. The focus stays
 * in the filter; the arrows move over the rows that can be inserted, Enter inserts, Escape closes.
 */
export function ReferencePicker({
  host,
  kind,
  onInsert,
  onClose,
}: {
  host: HostApi;
  kind: PickerKind;
  onInsert(text: string, block: boolean): void;
  onClose(): void;
}) {
  const { result, error } = useReferenceList(host, kind);
  const view = useMemo(() => (result === undefined ? undefined : pickerOf(result)), [result]);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const prefix = PREFIX[kind];
  const rows = useMemo(() => (view === undefined ? [] : filtered(view.rows, query)), [view, query]);
  // The first row that can be inserted is the one the keyboard is on until it moves.
  const selected = rows[at]?.insertable ? at : rows.findIndex((row) => row.insertable);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the filter takes the focus when the list has been read
  useEffect(() => input.current?.focus(), [view === undefined]);

  if (view === undefined)
    return (
      // biome-ignore lint/a11y/useSemanticElements: the mockup's picker is a div with role="group"
      <div className="menu ref-pick" role="group" aria-label="References">
        <p className="ref-count" role="status">
          {error ?? "Reading the project's references…"}
        </p>
      </div>
    );
  const chosen = rows[selected];
  const choose = (row: RowView | undefined) => {
    if (row?.insertion === undefined) return;
    onInsert(row.insertion, kind === "figure" || kind === "table");
  };
  const onKeyDown = (pressed: React.KeyboardEvent) => {
    if (pressed.key === "ArrowDown" || pressed.key === "ArrowUp") {
      pressed.preventDefault();
      setAt(step(rows, selected, pressed.key === "ArrowDown" ? 1 : -1));
    } else if (pressed.key === "Enter") {
      pressed.preventDefault();
      choose(chosen);
    } else if (pressed.key === "Escape") {
      pressed.preventDefault();
      onClose();
    }
  };
  const listId = `${prefix}-list${id}`;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup's picker is a div with role="group"
    <div className="menu ref-pick" role="group" aria-label={view.title}>
      <div className="ref-head">
        <Icon name={view.icon} />
        <b>{view.title}</b>
      </div>
      <label className="sr-only" htmlFor={`${prefix}-filter`}>
        {view.filterLabel}
      </label>
      <input
        className="input"
        id={`${prefix}-filter`}
        ref={input}
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-autocomplete="list"
        {...(chosen === undefined
          ? {}
          : { "aria-activedescendant": `${prefix}-${rows.indexOf(chosen) + 1}` })}
        autoComplete="off"
        placeholder={view.placeholder}
        value={query}
        onChange={(typed) => {
          setQuery(typed.target.value);
          setAt(-1);
        }}
        onKeyDown={onKeyDown}
      />
      <p className="ref-count" role="status">
        {view.count}
      </p>
      <div className="ref-list" id={listId} role="listbox" aria-label={view.listLabel}>
        {rows.map((row, index) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the filter field above takes the keys of the list (aria-activedescendant)
          // biome-ignore lint/a11y/useFocusableInteractive: the options are reached by aria-activedescendant, as the mockup draws them
          <div
            className="menu-item"
            role="option"
            id={`${prefix}-${index + 1}`}
            key={row.key}
            aria-selected={index === selected}
            {...(row.insertable ? {} : { "aria-disabled": true })}
            onMouseDown={(down) => down.preventDefault()}
            onClick={(click) => {
              click.stopPropagation();
              choose(row);
            }}
          >
            <span className="ref-row">
              <span className="ref-thumb" aria-hidden="true">
                <Thumb host={host} row={row} />
              </span>
              <span className="ref-body">
                {row.title.kind === "quote" ? (
                  <span className="ref-quote">{row.title.text}</span>
                ) : (
                  <span className="ref-title">
                    {row.title.kind === "code" ? <code>{row.title.text}</code> : row.title.text}
                  </span>
                )}
                <span className="ref-meta">
                  <Parts parts={row.meta} />
                </span>
                {row.note !== undefined && <span className="ref-meta">{row.note}</span>}
                {row.reason !== undefined && (
                  <span className="ref-meta ref-reason">
                    In the PDF: <code>{row.reason}</code>
                  </span>
                )}
              </span>
              {row.value !== undefined && <span className="ref-value">{row.value}</span>}
              <span className={row.chip.className}>
                <Icon name={row.chip.icon} />
                {row.chip.text}
              </span>
            </span>
          </div>
        ))}
      </div>
      {chosen?.insertion !== undefined && (
        <div className="ref-foot">
          <div className="menu-note">Inserts, at the cursor:</div>
          {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the text with aria-label on the pre */}
          <pre className="build-log" aria-label="What is inserted">
            <code>{chosen.insertion}</code>
          </pre>
        </div>
      )}
      <p className="ref-keys">
        <kbd>↑</kbd>
        <kbd>↓</kbd> move <kbd>Enter</kbd> insert <kbd>Esc</kbd> close
      </p>
    </div>
  );
}
