import type { LabelUse } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { Ask } from "../../views/files/Ask";
import type { HostApi } from "../types";
import { authorOf } from "./citations";
import { choicesOf, filtered, grouped, type PickerKind, type RowView, step } from "./references";
import type { Structure } from "./useManuscript";
import { useReferenceList } from "./useReferenceList";

export type InsertKind = "citation" | "label" | PickerKind;

/** The labels of the manuscript: those of the open file as it is on screen, and those of its other files as they are saved. */
function labelRows(
  labels: readonly LabelUse[],
  structure: Structure,
  path: string,
  words: Readonly<Record<LabelUse["kind"], (place: string, line: number) => string>>,
): RowView[] {
  return [
    ...labels.map((label) => ({ ...label, file: path })),
    ...structure.labels.filter(({ file }) => file !== path),
  ].map(({ name, kind, file, line }) => ({
    key: `${file}:${name}`,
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
  onInsert,
  onClose,
}: {
  kind: InsertKind;
  host: HostApi;
  labels: readonly LabelUse[];
  structure: Structure;
  path: string;
  onInsert(row: RowView): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string>();
  const kept = useReferenceList(
    host,
    kind === "citation" || kind === "label" ? "value" : kind,
    kind !== "citation" && kind !== "label",
  );
  const [sources, setSources] = useState<{ rows?: readonly RowView[]; error?: string }>({});
  useEffect(() => {
    if (kind !== "citation") return;
    let live = true;
    const timer = setTimeout(
      () =>
        host.request("library.sources", { filter: query, limit: SOURCES }).then(
          ({ rows }) =>
            live &&
            setSources({
              rows: rows.map((row) => ({
                key: row.citeKey,
                name: row.citeKey,
                icon: "quote",
                title: row.title,
                meta: [authorOf(row), row.year].filter(Boolean).join(", "),
                insertion: `\\cite{${row.citeKey}}`,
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
          : kept.result && choicesOf(kept.result),
    [kind, sources.rows, labels, structure, path, kept.result, t],
  );
  const rows = all === undefined ? undefined : kind === "citation" ? all : filtered(all, query);
  const first = step(rows ?? [], -1, 1);
  const found = rows?.findIndex((row) => row.key === picked && row.insertion !== undefined) ?? -1;
  const at = found >= 0 ? found : first;
  const chosen = rows?.[at];
  const error = kind === "citation" ? sources.error : kept.error;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the row that is chosen is brought into view.
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [chosen?.key]);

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
      search: t`Search in your accepted claims`,
      none: t`Your accepted claims have no value yet.`,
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
  }[kind];
  const insert = () => {
    if (chosen === undefined) return;
    onClose();
    onInsert(chosen);
  };
  return (
    <Ask
      title={words.title}
      wide
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        { label: t`Insert`, look: "primary", busy: chosen === undefined, run: insert },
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
            {...(row.insertion === undefined ? { "aria-disabled": true } : {})}
            onClick={() => row.insertion !== undefined && setPicked(row.key)}
          >
            <Icon name={row.insertion === undefined ? "alert" : row.icon} />
            <span>
              <b>{row.title}</b>
              <span className="meta">{row.reason ?? row.meta}</span>
            </span>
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
          rows?.length === 0 && (
            <p className="empty">{query === "" ? words.none : <Trans>Nothing found.</Trans>}</p>
          )
        )}
      </div>
      {chosen !== undefined && (
        <details className="pick-out">
          <summary>
            <Trans>What goes into the text</Trans>
          </summary>
          <pre>{chosen.insertion}</pre>
        </details>
      )}
    </Ask>
  );
}
