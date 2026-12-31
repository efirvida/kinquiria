import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { noteHref, useAddressValue } from "../../route";
import { useLooking } from "../../shell/looking";
import { Empty } from "../../ui/Empty";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { useDockDefault } from "../../ui/panels";
import type { MapSession } from "../map/useMapSession";
import { ClaimDetails } from "./ClaimDetails";
import { NoteDetails } from "./NoteDetails";
import { NotePage } from "./NotePage";
import { NotesDock } from "./NotesDock";
import { NotesFilters } from "./NotesFilters";
import { NotesGraph, type NotesGraphHandle } from "./NotesGraph";
import { NotesSide } from "./NotesSide";
import { COLUMNS, type Column, NotesTable, useColumnNames } from "./NotesTable";
import { KIND } from "./note-kind";
import {
  filtersOn,
  kindOfNote,
  NO_FILTER,
  type NoteFilter,
  type SortKey,
  shownNotes,
} from "./note-list";
import { useNoteGraph } from "./useNoteGraph";
import type { NoteSession } from "./useNotes";
import { useFollow, useNotesDesk } from "./useNotesDesk";

const START: ReadonlySet<Column> = new Set(["tags", "used", "when"]);

/**
 * Notes (docs/design/mockups/notes.html): the project's notes as a table or as a graph, with one search and one Filters for
 * both, and one note open as a page. The address names the note that is open.
 */
export function NotesShell({
  session,
  maps,
  projectName,
}: {
  /** The notes and the open one, kept above this view: leaving the view does not drop it. */
  session: NoteSession;
  maps: MapSession["maps"];
  projectName: string;
}) {
  const { t, i18n } = useLingui();
  const desk = useNotesDesk({ session, maps });
  const { notes, suggestions, claims } = desk;
  const wanted = useAddressValue("note");
  const leaving = useFollow({
    kind: "note",
    wanted,
    path: session.path,
    dirty: session.dirty,
    open: session.open,
    href: noteHref,
    asking: session.asking,
  });
  useDockDefault(380);
  const [filter, setFilter] = useState<NoteFilter>(NO_FILTER);
  const [sort, setSort] = useState<SortKey>("when");
  const [columns, setColumns] = useState(START);
  const [view, setView] = useState<"list" | "graph">("list");
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [anchor, setAnchor] = useState<string>();
  const [claim, setClaim] = useState<string>();
  const names = useColumnNames();
  const picture = useRef<NotesGraphHandle>(null);
  const shown = useMemo(() => shownNotes(notes, filter, sort), [notes, filter, sort]);
  const graph = useNoteGraph(shown, suggestions);
  const page = wanted !== undefined;
  const isGraph = view === "graph" && !page;

  // The first note of the list is chosen when the page opens, so Details says something from the start.
  const first = shown[0]?.path;
  useEffect(() => {
    if (anchor === undefined && first !== undefined) {
      setSelected([first]);
      setAnchor(first);
    }
  }, [anchor, first]);
  // Going back from a note, its row is the one chosen.
  useEffect(() => {
    setClaim(undefined);
    if (wanted === undefined) return;
    setSelected([wanted]);
    setAnchor(wanted);
  }, [wanted]);
  const select = useCallback((paths: readonly string[], from?: string) => {
    setSelected(paths);
    setClaim(undefined);
    if (from !== undefined) setAnchor(from);
  }, []);

  const { dirty, save } = session;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s" || !page) return;
      event.preventDefault();
      if (dirty) void save();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, save, page]);

  const chosen = shownNotes(notes, NO_FILTER, sort).filter(({ path }) =>
    page ? path === wanted : selected.includes(path),
  );
  const one = chosen.length === 1 ? chosen[0] : undefined;
  const more = (): readonly MenuRow[] =>
    isGraph
      ? [
          {
            label: t`Make a map from these notes…`,
            icon: "network",
            ...(graph.shown.length === 0
              ? { reason: t`No note is shown` }
              : { run: () => desk.newMap(graph.shown) }),
          },
          {
            label: t`Save the graph as a picture`,
            icon: "download",
            run: () => picture.current?.save(),
          },
        ]
      : [
          {
            label: t`Columns`,
            icon: "columns",
            sub: COLUMNS.map((column) => ({
              label: names[column],
              checked: columns.has(column),
              stays: true,
              run: () => {
                const next = new Set(columns);
                if (!next.delete(column)) next.add(column);
                setColumns(next);
              },
            })),
          },
          {
            label: t`Make a map from the selected notes…`,
            icon: "network",
            ...(chosen.length === 0
              ? { reason: t`Select the notes first` }
              : { run: () => desk.newMap(chosen) }),
          },
        ];
  const total = notes.length;
  const empty = total === 0 && !page && !session.loading && session.listFailure === undefined;

  useLooking(one === undefined ? {} : { file: { path: one.path } });
  const reasons = one === undefined ? [] : graph.reasons(one.path);
  const details =
    claim !== undefined ? (
      <ClaimDetails
        id={claim}
        back={{ label: t`Back to the note`, go: () => setClaim(undefined) }}
      />
    ) : one !== undefined ? (
      <NoteDetails
        key={one.path}
        note={one}
        suggestions={suggestions}
        claims={claims}
        rows={desk.rows(one)}
        withText={!page}
        foldUsed={!page}
        before={desk.before}
        onAsk={desk.askAgent}
        onMake={desk.newNote}
        onClaim={setClaim}
        extra={
          isGraph && (
            <Fold
              label={<Trans>Connected because it</Trans>}
              opened
              end={<span className="meta">{reasons.length}</span>}
            >
              {reasons.length === 0 ? (
                <p className="note-caption">
                  <Trans>Nothing connects it to another note.</Trans>
                </p>
              ) : (
                <ul className="notes-reasons">
                  {reasons.map(({ key, words }) => (
                    <li key={key}>{words}</li>
                  ))}
                </ul>
              )}
            </Fold>
          )
        }
      />
    ) : chosen.length > 1 ? (
      <section className="ref-sec">
        <h2 className="ref-title">{t`${chosen.length} notes selected`}</h2>
        <ul className="np-used notes-chosen">
          {chosen.map((note) => (
            <li key={note.path}>
              <Icon name={KIND[kindOfNote(note)].icon} />
              <span className="trunc">{note.title}</span>
            </li>
          ))}
        </ul>
        <div className="ref-actions">
          <button className="btn btn-primary" type="button" onClick={() => desk.newMap(chosen)}>
            <Trans>Make a map</Trans>
          </button>
          <button className="btn" type="button" onClick={() => desk.tagAll(chosen)}>
            <Trans>Add a tag…</Trans>
          </button>
        </div>
      </section>
    ) : (
      <p className="muted">
        <Trans>Select a note to see its text, its tags and where it is used.</Trans>
      </p>
    );

  // The key of the menu works from anywhere on the page of the list, and not only on a row of it.
  const makeOne = useRef(desk.newNote);
  makeOne.current = desk.newNote;
  useEffect(() => {
    if (page) return;
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "n" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.defaultPrevented || event.target !== window.document.body) return;
      event.preventDefault();
      makeOne.current();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [page]);

  return (
    <>
      <NotesSide
        notes={notes}
        maps={desk.maps}
        failure={desk.failure}
        page={page ? "note" : "list"}
        note={wanted}
        making={desk.making}
        rowsOf={desk.rows}
      />
      <main className="main" aria-label={t`Notes`}>
        <h1 className="sr-only">
          <Trans>Notes</Trans>
        </h1>
        {page && (
          <NotePage
            session={session}
            claims={claims}
            onMake={desk.newNote}
            onClaim={(id) => {
              setClaim(id);
              desk.setTab("details");
            }}
          />
        )}
        {!page && !empty && (
          <div className="notes-list" id="notes-list">
            <div className="toolbar notes-bar" role="toolbar" aria-label={t`Notes`}>
              <div className="field">
                <Icon name="search" />
                <input
                  className="input"
                  type="search"
                  placeholder={t`Search your notes`}
                  aria-label={t`Search your notes`}
                  value={filter.text}
                  onChange={(event) => setFilter({ ...filter, text: event.target.value })}
                />
              </div>
              <NotesFilters
                notes={notes}
                suggestions={desk.suggestions}
                filter={filter}
                onFilter={setFilter}
              />
              <span className="grow" />
              <span className="meta tnum" role="status">
                {filter.text === "" && filtersOn(filter) === 0
                  ? t`${plural(total, { one: "# note", other: "# notes" })}`
                  : t`${shown.length} of ${plural(total, { one: "# note", other: "# notes" })}`}
              </span>
              {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group (docs/design/mockups/notes.html) */}
              <div className="seg" role="group" aria-label={t`Notes view`}>
                <button type="button" aria-pressed={!isGraph} onClick={() => setView("list")}>
                  <Trans>List</Trans>
                </button>
                <button type="button" aria-pressed={isGraph} onClick={() => setView("graph")}>
                  <Trans>Graph</Trans>
                </button>
              </div>
              <button
                className="btn btn-sm btn-primary"
                type="button"
                onClick={() => desk.newNote()}
              >
                <Icon name="plus" />
                <Trans>New note</Trans>
              </button>
              <MenuButton
                commands={t`Notes`}
                align="start"
                className="btn btn-sm btn-ghost btn-icon"
                label={t`More`}
                name={t`More`}
                title={t`More`}
                rows={more}
              >
                <Icon name="more" />
              </MenuButton>
            </div>
            {isGraph ? (
              <NotesGraph
                ref={picture}
                graph={graph}
                total={total}
                suggestions={suggestions}
                selected={one?.path}
                projectName={projectName}
                onSelect={(path) => select(path === undefined ? [] : [path], path)}
              />
            ) : (
              <section className="notes-view" aria-label={t`Notes list`}>
                <NotesTable
                  notes={shown}
                  columns={columns}
                  sort={sort}
                  onSort={setSort}
                  selected={selected}
                  anchor={anchor}
                  onSelect={select}
                  suggestions={suggestions}
                  rowsOf={desk.rows}
                  onNew={() => desk.newNote()}
                  onRename={desk.rename}
                  onRemove={desk.remove}
                  onClear={() => setFilter(NO_FILTER)}
                />
              </section>
            )}
          </div>
        )}
        {empty && (
          <Empty
            title={t`No notes yet`}
            acts={
              <button className="btn btn-primary" type="button" onClick={() => desk.newNote()}>
                <Icon name="plus" />
                <Trans>New note</Trans>
              </button>
            }
          >
            <Trans>
              A note can stand alone, or belong to a passage of a PDF, a claim or a notebook cell.
              Write one here, or select text in a PDF and choose <b>Note</b>.
            </Trans>
          </Empty>
        )}
      </main>
      <NotesDock
        tab={desk.tab}
        onTab={desk.setTab}
        about={chosen.map((note) => ({
          icon: KIND[kindOfNote(note)].icon,
          shown: note.title,
          told: `The question is about the note "${note.title}" of this project (${i18n._(KIND.free.name)}: ${note.path}):\n${note.text}`,
        }))}
        offers={[
          t`Summarise this note`,
          t`Find related notes and sources`,
          t`What contradicts it?`,
        ]}
        ask={desk.ask}
      >
        {details}
      </NotesDock>
      {desk.dialog}
      {leaving}
    </>
  );
}
