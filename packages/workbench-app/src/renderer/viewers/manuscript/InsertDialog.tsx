import type { LabelUse } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Ask } from "../../ui/Ask";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { RetractionMark } from "../../ui/RetractionMark";
import type { HostApi } from "../types";
import { type Cell, CellPicker, useLook } from "./CellPicker";
import { authorOf } from "./citations";
import { Preview, type Shown, type SourceRow } from "./Preview";
import {
  besideOwn,
  canChoose,
  choicesOf,
  filtered,
  grouped,
  ownRow,
  type PickerKind,
  PUT_ALL,
  quotation,
  type RowView,
  step,
  valueRows,
} from "./references";
import type { Structure } from "./useManuscript";
import { useReferenceList } from "./useReferenceList";

export type InsertKind = "citation" | "label" | PickerKind;

const keyOf = ({ file, name }: { file: string; name: string }): string => `${file}:${name}`;

/** The labels of the manuscript: those of the open file as it is on screen, and those of its other files as they are saved. */
const labelsOf = (labels: readonly LabelUse[], structure: Structure, path: string) => [
  ...labels.map((label) => ({ ...label, file: path })),
  ...structure.labels.filter(({ file }) => file !== path),
];

function labelRows(
  labels: readonly LabelUse[],
  structure: Structure,
  path: string,
  words: Readonly<Record<LabelUse["kind"], (place: string, line: number) => string>>,
): RowView[] {
  return labelsOf(labels, structure, path).map(({ name, kind, file, line }) => ({
    key: keyOf({ name, file }),
    name,
    icon: "hash",
    title: name,
    meta: words[kind](file === path ? "" : `${baseName(file)} `, line),
    insertion: kind === "equation" ? `\\eqref{${name}}` : `\\ref{${name}}`,
  }));
}

/** How many sources of the library the list asks for at a time: the rest is found by typing. */
const SOURCES = 50;

/** One window to put something of the project into the text, whatever its kind (files-manuscript.html #insert-citation and the others). */
export function InsertDialog({
  kind,
  host,
  labels,
  structure,
  path,
  text,
  cited,
  query: typed = "",
  chosen: asked,
  nameOnly = false,
  withWords = false,
  onInsert,
  onClose,
}: {
  kind: InsertKind;
  host: HostApi;
  labels: readonly LabelUse[];
  structure: Structure;
  path: string;
  text: string;
  /** How many times the manuscript cites a key. */
  cited(key: string): number;
  /** What was typed before the window was opened. */
  query?: string | undefined;
  /** The row that is chosen as it opens. */
  chosen?: string | undefined;
  /** It goes inside a command that is already there: only the name is written. */
  nameOnly?: boolean;
  /** A passage is quoted unless the person says otherwise. */
  withWords?: boolean;
  onInsert(row: RowView): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const beside = useRef<HTMLElement>(null);
  const [query, setQuery] = useState(typed);
  const [picked, setPicked] = useState(asked);
  /** A passage goes in with its words, not only as a citation. */
  const [quoted, setQuoted] = useState(withWords);
  const kept = useReferenceList(
    host,
    kind === "citation" || kind === "label" ? "value" : kind,
    kind !== "citation" && kind !== "label",
  );
  /** A number can be taken from the tables too. */
  const tables = useReferenceList(host, "table", kind === "value").result;
  const [cell, setCell] = useState<Cell>();
  const [put, setPut] = useState(PUT_ALL);
  const [keeping, setKeeping] = useState<{ busy?: boolean; error?: string }>({});
  const [sources, setSources] = useState<{
    rows?: readonly RowView[];
    found?: readonly SourceRow[];
    error?: string;
  }>({});
  useEffect(() => {
    if (kind !== "citation") return;
    let live = true;
    const timer = setTimeout(
      () =>
        host.request("library.sources", { filter: query, limit: SOURCES }).then(
          ({ rows }) =>
            live &&
            setSources({
              found: rows,
              rows: rows.map((row) => ({
                key: row.citeKey,
                name: row.citeKey,
                icon: "quote",
                title: row.title,
                meta: [authorOf(row), row.year].filter(Boolean).join(", "),
                insertion: `\\cite{${row.citeKey}}`,
                retraction: row.retraction,
              })),
            }),
          (error: unknown) => live && setSources({ error: messageOf(error) }),
        ),
      query === "" ? 0 : 150,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [host, kind, query]);
  const all = useMemo<readonly RowView[] | undefined>(
    () =>
      kind === "citation"
        ? sources.rows
        : kind === "label"
          ? labelRows(labels, structure, path, {
              equation: (place, line) => t`Equation, ${place}line ${line}`,
              figure: (place, line) => t`Figure, ${place}line ${line}`,
              table: (place, line) => t`Table, ${place}line ${line}`,
              section: (place, line) => t`Section, ${place}line ${line}`,
            })
          : kept.result?.type === "value"
            ? tables && valueRows(kept.result, tables, structure.language)
            : kept.result && choicesOf(kept.result),
    [kind, sources.rows, labels, structure, path, kept.result, tables, t],
  );
  const rows = all === undefined ? undefined : kind === "citation" ? all : filtered(all, query);
  const first = step(rows ?? [], -1, 1);
  const found = rows?.findIndex((row) => row.key === picked && canChoose(row)) ?? -1;
  const at = found >= 0 ? found : first;
  const chosen = rows?.[at];
  const from = chosen?.cells;
  const taken = from !== undefined && cell?.result === from.id ? cell : undefined;
  const { look, error: unread } = useLook(host, taken);
  const error = kind === "citation" ? sources.error : kept.error;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the row that is chosen is brought into view.
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [chosen?.key]);

  const shown = ((): Shown | undefined => {
    const key = chosen?.key;
    if (key === undefined) return undefined;
    if (kind === "citation") {
      const source = sources.found?.find(({ citeKey }) => citeKey === key);
      return source && { kind, source };
    }
    if (kind === "label") {
      const label = labelsOf(labels, structure, path).find((one) => keyOf(one) === key);
      return label && { kind, label };
    }
    switch (kept.result?.type) {
      case "passage": {
        const passage = kept.result.passages.find(({ id }) => id === key);
        return passage && { kind: "passage", passage };
      }
      case "value": {
        const value = kept.result.values.find(({ name }) => name === key);
        return value && { kind: "value", value };
      }
      case "note": {
        const note = kept.result.notes.find(({ id }) => id === key);
        return note && { kind: "note", note };
      }
      case "figure": {
        const figure = kept.result.figures.find(({ id }) => id === key);
        return figure && { kind: "figure", kept: figure };
      }
      case "table": {
        const table = kept.result.tables.find(({ id }) => id === key);
        return table && { kind: "table", kept: table };
      }
      default:
        return undefined;
    }
  })();

  const quote = shown?.kind === "passage" && !nameOnly ? shown.passage.quote : undefined;
  /** What goes into the text: a table has nothing until one of its numbers is chosen. */
  const written = ((): RowView | undefined => {
    if (from !== undefined) return look && ownRow(look, besideOwn(look, put, structure.language));
    return quoted && quote !== undefined && chosen?.insertion !== undefined
      ? { ...chosen, insertion: quotation(quote, chosen.insertion) }
      : chosen;
  })();

  const words = {
    citation: {
      title: t`Insert a citation`,
      search: t`Search in your library`,
      none: t`Your library has no source yet.`,
    },
    passage: {
      title: t`Insert a passage from a source`,
      search: t`Search in the passages you noted`,
      none: t`You have not noted a passage yet. Select one in the reader.`,
    },
    label: {
      title: t`Insert a reference to a label`,
      search: t`Search in the labels of this manuscript`,
      none: t`This manuscript has no label yet.`,
    },
    value: {
      title: t`Insert a value`,
      search: t`Search in your claims and tables`,
      none: t`There is no value yet. Accept a claim that has one, or keep a table in a notebook.`,
    },
    figure: {
      title: t`Insert a figure`,
      search: t`Search in the figures you kept`,
      none: t`You have not kept a figure yet. Keep one in a notebook.`,
    },
    table: {
      title: t`Insert a table`,
      search: t`Search in the tables you kept`,
      none: t`You have not kept a table yet. Keep one in a notebook.`,
    },
    note: {
      title: t`Insert a note`,
      search: t`Search in your notes`,
      none: t`You have no note yet. Write one in Maps and notes.`,
    },
  }[kind];
  const closed = kept.result?.type === "value" ? kept.result.closed : undefined;
  const insert = () => {
    if (written === undefined || keeping.busy) {
      // Enter in the search box, on a table: the next thing to do is to choose a number of it.
      if (from !== undefined)
        beside.current?.querySelector<HTMLElement>(".pick-cell[tabindex='0']")?.focus();
      return;
    }
    const done = (row: RowView) => {
      onClose();
      onInsert(row);
    };
    if (taken === undefined) return done(written);
    setKeeping({ busy: true });
    host.request("manuscript.value.keep", taken).then(
      (own) => done(ownRow(own, besideOwn(own, put, structure.language))),
      (reason: unknown) => setKeeping({ error: messageOf(reason) }),
    );
  };
  return (
    <Ask
      title={words.title}
      wide
      look
      onCancel={onClose}
      error={
        keeping.error === undefined ? undefined : [t`The number was not put in`, keeping.error]
      }
      actions={[
        { label: t`Cancel`, run: onClose },
        {
          label: t`Insert`,
          look: "primary",
          busy: written === undefined || keeping.busy === true,
          run: insert,
        },
      ]}
    >
      <input
        className="input"
        type="search"
        style={{ width: "100%", marginTop: "var(--s-3)" }}
        role="combobox"
        aria-expanded="true"
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={chosen === undefined ? undefined : `${id}-${at}`}
        aria-label={words.search}
        placeholder={words.search}
        data-autofocus=""
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          const way = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (way !== 0) {
            event.preventDefault();
            setPicked(rows?.[step(rows, at, way)]?.key);
          } else if (event.key === "Enter") {
            event.preventDefault();
            insert();
          }
        }}
      />
      <div className="pick-two">
        <div
          className="pick-list"
          id={`${id}-list`}
          role="listbox"
          aria-label={words.title}
          ref={list}
        >
          {rows?.map((row, index) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the arrows and Enter are the search box's, which keeps the focus.
            // biome-ignore lint/a11y/useFocusableInteractive: the same: `aria-activedescendant` says which one is chosen.
            <div
              className="pick"
              role="option"
              key={row.key}
              id={`${id}-${index}`}
              aria-selected={index === at}
              {...(canChoose(row) ? {} : { "aria-disabled": true })}
              onClick={() => canChoose(row) && setPicked(row.key)}
            >
              <Icon name={canChoose(row) ? row.icon : "alert"} />
              <span>
                <b>{row.title}</b>
                <span className="meta">{row.reason ?? row.meta}</span>
              </span>
              <RetractionMark mark={row.retraction} />
              {row.value !== undefined && (
                <span className="val" title={row.value}>
                  {grouped(row.value)}
                </span>
              )}
            </div>
          ))}
          {error !== undefined ? (
            <p className="empty" role="alert">
              {error}
            </p>
          ) : (
            <>
              {rows?.length === 0 && (query !== "" || closed === undefined) && (
                <p className="empty">{query === "" ? words.none : <Trans>Nothing found.</Trans>}</p>
              )}
              {closed !== undefined && (
                <p className="empty">
                  {closed === "no_library" ? (
                    <Trans>
                      A number is kept in a library with the result it comes from, and this project
                      has no library. Add or create one in Libraries.
                    </Trans>
                  ) : (
                    <Trans>
                      A number of a table is kept in a library with the result it comes from, and
                      every library of this project is read-only.
                    </Trans>
                  )}
                </p>
              )}
            </>
          )}
        </div>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard reaches it. */}
        <section className="pick-look" aria-label={t`Preview`} tabIndex={0} ref={beside}>
          {chosen !== undefined && (
            <>
              {from !== undefined && (
                <div className="pick-what" key={chosen.key}>
                  <CellPicker
                    table={from}
                    host={host}
                    cell={taken}
                    look={look}
                    onCell={(next) => {
                      setKeeping({});
                      // Another number has other things beside it.
                      if (next.row !== taken?.row || next.column !== taken.column) setPut(PUT_ALL);
                      setCell(next);
                    }}
                    put={put}
                    language={structure.language}
                    onPut={setPut}
                  />
                  {unread !== undefined && <p role="alert">{unread}</p>}
                </div>
              )}
              {shown && (
                <div className="pick-what" key={chosen.key}>
                  <Preview
                    shown={shown}
                    host={host}
                    path={path}
                    text={text}
                    cited={cited}
                    onLeave={onClose}
                  />
                </div>
              )}
              {quote !== undefined && (
                <label className="pick-quote">
                  <input
                    type="checkbox"
                    checked={quoted}
                    onChange={(event) => setQuoted(event.target.checked)}
                  />
                  <Trans>With its words, between quotation marks</Trans>
                </label>
              )}
              {written !== undefined && (
                <details className="pick-out">
                  <summary>
                    <Trans>What goes into the text</Trans>
                  </summary>
                  <pre>{nameOnly ? written.name : written.insertion}</pre>
                </details>
              )}
            </>
          )}
        </section>
      </div>
    </Ask>
  );
}
