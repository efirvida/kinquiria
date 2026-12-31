import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { refusedAs } from "../../bridge/refusal";
import { readerHref } from "../../pdf/target";
import { goImport, goReference, HREF, onImportLink } from "../../route";
import { isoDay, isoMinute } from "../../ui/day";
import { Icon } from "../../ui/Icon";
import { Menu, MenuButton, type MenuRow } from "../../ui/Menu";
import { rowTo } from "../../ui/roving";
import { StatusLabel } from "../../ui/StatusLabel";
import { EMPTY_SELECTION, type Modifiers, pick, type Selection } from "../../ui/selection";
import { useShortPath } from "../../ui/useShortPath";
import {
  AddToLibrary,
  DiscardDialog,
  exclusionOf,
  libraryNameIn,
  type ResultLine,
  ResultText,
} from "./AddToLibrary";
import { DockScroll, LibraryDock, type LibraryDockTab } from "./LibraryDock";
import {
  addedTogether,
  authorsText,
  documentMeta,
  documentTitle,
  fileName,
  fromOf,
  inboxCounts,
  isEntry,
  joinedTogether,
  kindOf,
  type Readiness,
  readiness,
  readyAtOnce,
  stateOf,
  worksFound,
} from "./library-import";
import { inboxReaderTarget } from "./library-remove";
import { ReferenceEditor } from "./ReferenceEditor";
import { SelectedList } from "./SelectedList";
import { TitleMatch, WhichWork } from "./TitleMatch";
import { type InboxRow, isWritable, type Location } from "./types";
import type { BibImport, Program } from "./useBibImport";

/** The documents to review and the person's place in them: one state for the list, the dock and the dialogs. */
export interface InboxState {
  /** The documents that wait, and the ones added since the page was opened. */
  readonly documents: readonly InboxRow[];
  /** Every document the server holds, the ones added before included. */
  readonly known: readonly InboxRow[];
  /** The server's answer to imports.list; set while the list cannot be read. */
  readonly error: string | undefined;
  readonly loaded: boolean;
  reload(): void;
  readonly selected: InboxRow | undefined;
  select(id: string): void;
  /** Those selected, when they are several and still wait: what is asked of one of them is asked of all. */
  readonly many: readonly InboxRow[];
  /** The ids selected: one, unless Ctrl, Shift or Ctrl+A took more. */
  readonly picked: ReadonlySet<string>;
  /** A click or a key on a row, with what is held; `order` is the list as it is shown. */
  pick(id: string, order: readonly string[], held: Modifiers): void;
  pickAll(order: readonly string[]): void;
  /** Which dialog is open, for the documents it is about. */
  readonly dialog: { readonly kind: "add" | "edit" | "discard"; readonly ids: readonly string[] };
  open(kind: "add" | "edit" | "discard", ids: readonly string[]): void;
  close(): void;
  /** What the last Discard said. */
  readonly discarded: string | undefined;
  setDiscarded(title: string): void;
  readonly results: Readonly<Record<string, ResultLine>>;
  say(results: Readonly<Record<string, ResultLine | undefined>>): void;
  /** What the last addition of several said: those added leave the list. */
  readonly added: string | undefined;
  setAdded(text: string | undefined): void;
}

const NONE = { kind: "add", ids: [] } as const;
const NO_ROWS: readonly InboxRow[] = [];
const JOINED_AT_ONCE = 5;

export function useImportsInbox(): InboxState {
  const inbox = useRequest("imports.list", {});
  // An import changes the library with every file: a change that comes while the list is read is answered after it, so
  // that the list goes on arriving.
  const again = useRef(false);
  useEvent("library.changed", () => {
    if (inbox.loading) again.current = true;
    else inbox.reload();
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when a read ends
  useEffect(() => {
    if (inbox.loading || !again.current) return;
    again.current = false;
    inbox.reload();
  }, [inbox.loading]);
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const setSelectedId = (id: string) => setSelection(pick(EMPTY_SELECTION, [id], id));
  const [dialog, setDialog] = useState<InboxState["dialog"]>(NONE);
  const [discarded, setDiscarded] = useState<string>();
  const [added, setAdded] = useState<string>();
  const [results, setResults] = useState<Readonly<Record<string, ResultLine>>>({});
  const known = inbox.data?.documents ?? NO_ROWS;
  const documents = known.filter((row) => row.state === "waiting" || results[row.id] !== undefined);
  const selected = documents.find((row) => row.id === selection.primary) ?? documents[0];
  const several = documents.filter(
    (row) => row.state === "waiting" && selection.selected.includes(row.id),
  );
  const many = several.length > 1 ? several : NO_ROWS;
  return {
    documents,
    known,
    error: inbox.error,
    loaded: inbox.data !== undefined,
    reload: inbox.reload,
    selected,
    select: setSelectedId,
    many,
    picked: new Set(
      many.length > 0 ? many.map((row) => row.id) : selected === undefined ? [] : [selected.id],
    ),
    // The first row is the one shown before anything was picked: a range begins there.
    pick: (id, order, held) =>
      setSelection(
        pick(
          selection.primary === undefined && selected !== undefined
            ? pick(EMPTY_SELECTION, order, selected.id)
            : selection,
          order,
          id,
          held,
        ),
      ),
    pickAll: (order) =>
      setSelection((was) => ({
        selected: order,
        ...(order[0] === undefined
          ? {}
          : { primary: was.primary ?? order[0], anchor: was.anchor ?? order[0] }),
      })),
    dialog,
    open: (kind, ids) => {
      if (ids.length === 1 && ids[0] !== undefined) setSelectedId(ids[0]);
      setDialog({ kind, ids });
    },
    close: () => setDialog(NONE),
    discarded,
    setDiscarded,
    added,
    setAdded,
    results,
    // Nothing to say of a document takes away what was said of it before.
    say: (said) =>
      setResults((previous) =>
        Object.fromEntries(
          Object.entries({ ...previous, ...said }).flatMap(([id, line]) =>
            line === undefined ? [] : [[id, line] as const],
          ),
        ),
      ),
  };
}

/** What can be done with one document, the same rows for its "…", for a right-click and for the dock. */
function useDocumentRows(inbox: InboxState) {
  const { t } = useLingui();
  return (row: InboxRow, inDock = false): readonly MenuRow[] => {
    if (row.state === "promoted") return [];
    const target = inboxReaderTarget(row);
    const add: MenuRow = {
      label: t`Add to library…`,
      icon: "library",
      run: () => inbox.open("add", [row.id]),
    };
    const pdf: MenuRow[] =
      target === undefined
        ? []
        : [
            {
              label: t`Open PDF`,
              icon: "book-open",
              run: () => {
                window.location.hash = readerHref(target);
              },
            },
          ];
    return [
      ...(inDock ? [] : [add]),
      { label: t`Edit metadata…`, icon: "pencil", run: () => inbox.open("edit", [row.id]) },
      ...pdf,
      "-",
      {
        label: t`Discard…`,
        icon: "trash",
        hint: t`Del`,
        run: () => inbox.open("discard", [row.id]),
      },
    ];
  };
}

/** What can be done with the several documents selected: their right-click and the buttons of the dock. */
function useManyRows(inbox: InboxState) {
  const { t } = useLingui();
  return () => {
    const { many } = inbox;
    const add = addedTogether(many).map((row) => row.id);
    return [
      {
        label: t`${plural(add.length, { one: "Add # to a library…", other: "Add # to a library…" })}`,
        icon: "library" as const,
        ...(add.length === 0 ? { reason: t`These have to be confirmed one by one` } : {}),
        run: () => inbox.open("add", add),
      },
      {
        label: t`${plural(many.length, { one: "Discard #…", other: "Discard #…" })}`,
        icon: "trash" as const,
        run: () =>
          inbox.open(
            "discard",
            many.map((row) => row.id),
          ),
      },
    ];
  };
}

/** Documents to review (imports-inbox.html): what was imported and has no library yet. */
export function ImportsMain({
  inbox,
  path,
  bib,
  onImportFrom,
}: {
  inbox: InboxState;
  path: readonly Location[];
  bib: BibImport;
  onImportFrom(program: Program): void;
}) {
  const { t } = useLingui();
  const short = useShortPath();
  const [group, setGroup] = useState<Readiness | "">("");
  const [search, setSearch] = useState("");
  const [menuAt, setMenuAt] = useState<{
    row: InboxRow;
    x: number;
    y: number;
    from: HTMLElement;
  }>();
  const body = useRef<HTMLTableSectionElement>(null);
  const rowsOf = useDocumentRows(inbox);
  const manyRows = useManyRows(inbox);
  const nameIn = libraryNameIn(path);
  const counts = inboxCounts(inbox.documents);
  const ready = readyAtOnce(inbox.documents);
  const incomplete = addedTogether(inbox.documents).filter(
    (row) => readiness(row) === "incomplete",
  );
  const joinable = joinedTogether(inbox.documents);
  const bridge = useBridge();
  /** How many PDFs have gone to their references, while they go. */
  const [joined, setJoined] = useState<number>();
  const { selected } = inbox;
  const query = search.trim().toLowerCase();
  const shown = inbox.documents.filter(
    (row) =>
      (group === "" || (row.state === "waiting" && readiness(row) === group)) &&
      `${documentTitle(row)} ${documentMeta(row)} ${fromOf(row)}`.toLowerCase().includes(query),
  );
  const order = shown.map((row) => row.id);
  /** The row is one of several selected. */
  const several = (row: InboxRow) => inbox.many.some(({ id }) => id === row.id);
  const listed = inbox.error === undefined && inbox.documents.length > 0;

  /** The PDFs of references that have none: a few at a time, since each is read. */
  const join = async () => {
    const ids = joinable.map((row) => row.id);
    const lines: Record<string, ResultLine> = {};
    try {
      for (let at = 0; at < ids.length; at += JOINED_AT_ONCE) {
        setJoined(at);
        const { results } = await bridge.request("imports.joinMany", {
          ids: ids.slice(at, at + JOINED_AT_ONCE),
        });
        for (const { id, refused } of results)
          if (refused !== undefined)
            lines[id] = { tone: "refused", text: messageOf(refusedAs(refused)) };
      }
      const added = ids.length - Object.keys(lines).length;
      inbox.setAdded(
        t`${plural(added, { one: "# PDF added to its reference.", other: "# PDFs added to their references." })}`,
      );
    } catch (failure) {
      inbox.setAdded(messageOf(failure));
    } finally {
      setJoined(undefined);
    }
    inbox.say(lines);
  };
  const show = (next: Readiness | "") => {
    setGroup(next);
    const first = inbox.documents.find((row) => next === "" || readiness(row) === next);
    if (first !== undefined) inbox.select(first.id);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest("button, a") || selected === undefined) return;
    const index = shown.findIndex((row) => row.id === selected.id);
    const next = rowTo(event.key, index, shown.length);
    const row = next === undefined ? undefined : shown[next];
    if (row !== undefined && next !== undefined) {
      event.preventDefault();
      inbox.pick(row.id, order, { range: event.shiftKey });
      body.current?.rows[next]?.focus();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      inbox.pickAll(order);
    } else if (several(selected) && (event.key === "Enter" || event.key === "Delete")) {
      event.preventDefault();
      const [add, discard] = manyRows();
      const asked = event.key === "Enter" ? add : discard;
      if (asked !== undefined && !("reason" in asked)) asked.run();
    } else if (selected.state === "waiting" && event.key === "Enter") {
      event.preventDefault();
      inbox.open("add", [selected.id]);
    } else if (selected.state === "waiting" && event.key === "Delete") {
      event.preventDefault();
      inbox.open("discard", [selected.id]);
    }
  };
  const onContextMenu = (event: MouseEvent<HTMLElement>, row: InboxRow) => {
    event.preventDefault();
    if (!several(row)) inbox.select(row.id);
    if (row.state === "waiting")
      setMenuAt({ row, x: event.clientX, y: event.clientY, from: event.currentTarget });
  };
  const groups = [
    ["", t`All`, counts.waiting],
    ["ready", t`Ready`, counts.ready],
    ["confirm", t`To confirm`, counts.confirm],
    ["incomplete", t`Incomplete`, counts.incomplete],
  ] as const;

  return (
    <>
      <header className="lb-head">
        <h1>
          <Trans>Documents to review</Trans>
        </h1>
        <p className="muted">
          <Trans>What you import waits here until you choose its library.</Trans>
        </p>
      </header>
      {listed && (
        <div className="toolbar" role="toolbar" aria-label={t`Documents to review`}>
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div (imports-inbox.html) */}
          <div className="seg" role="group" aria-label={t`Show`}>
            {groups.map(([id, label, count]) => (
              <button key={id} type="button" aria-pressed={group === id} onClick={() => show(id)}>
                {label} <span className="tnum">{count}</span>
              </button>
            ))}
          </div>
          <span className="grow" />
          <div className="field">
            <Icon name="search" />
            <input
              className="input"
              id="inbox-search"
              type="search"
              placeholder={t`Search`}
              aria-label={t`Search these documents`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {group === "incomplete" && incomplete.length > 0 && (
            <button
              className="btn btn-sm"
              type="button"
              id="inbox-add-incomplete"
              onClick={() =>
                inbox.open(
                  "add",
                  incomplete.map((row) => row.id),
                )
              }
            >
              <Icon name="library" />
              <span>{t`${plural(incomplete.length, { one: "Add this one to a library…", other: "Add these # to a library…" })}`}</span>
            </button>
          )}
          {(group === "confirm" || (group === "" && ready.length === 0)) && joinable.length > 0 && (
            <button
              className="btn btn-sm btn-primary"
              type="button"
              id="inbox-join"
              disabled={joined !== undefined}
              onClick={() => void join()}
            >
              <Icon name="file-text" />
              <span>
                {joined !== undefined
                  ? t`Adding… ${joined} so far`
                  : joinable.some(({ heldBy }) => heldBy?.takesNotes)
                    ? t`${plural(joinable.length, { one: "Add what # document brings to its reference", other: "Add what # documents bring to their references" })}`
                    : t`${plural(joinable.length, { one: "Add # PDF to its reference", other: "Add # PDFs to their references" })}`}
              </span>
            </button>
          )}
          {(group === "" || group === "ready") && ready.length > 0 && (
            <button
              className="btn btn-sm btn-primary"
              type="button"
              id="inbox-add-ready"
              onClick={() =>
                inbox.open(
                  "add",
                  ready.map((row) => row.id),
                )
              }
            >
              <Icon name="library" />
              <span>{t`${plural(ready.length, { one: "Add the # ready to a library…", other: "Add the # ready to a library…" })}`}</span>
            </button>
          )}
          <MenuButton
            commands={t`Library`}
            id="inbox-more"
            className="btn btn-sm btn-ghost btn-icon"
            label={t`More`}
            rows={() => [
              {
                label: t`Import references (.bib, .ris)…`,
                icon: "upload",
                run: bib.start,
              },
              {
                label: t`Import from Zotero…`,
                icon: "book-open",
                run: () => onImportFrom("zotero"),
              },
              {
                label: t`Import from EndNote…`,
                icon: "book-open",
                run: () => onImportFrom("endnote"),
              },
              {
                label: t`Import a folder of PDFs…`,
                icon: "folder-open",
                run: () => goImport(),
              },
            ]}
          />
        </div>
      )}
      <div className="lb-notices">
        <ImportNotice bib={bib} />
        {inbox.added !== undefined && (
          <p className="meta" id="add-result" role="status">
            {inbox.added} <a href={HREF.library}>{t`Go to the library`}</a>
          </p>
        )}
        {inbox.discarded !== undefined && (
          <p className="meta" id="discard-result" role="status">
            {t`Discarded ${inbox.discarded}. Your notes and annotations stay in the project.`}
          </p>
        )}
        {inbox.error !== undefined && (
          <div className="notice is-error inbox-offline" role="alert">
            <Icon name="alert" />
            <div>
              <p>
                <Trans>Documents to review cannot be read right now. Nothing was changed.</Trans>
              </p>
              <button className="btn btn-sm" type="button" id="inbox-retry" onClick={inbox.reload}>
                <Trans>Try again</Trans>
              </button>
            </div>
          </div>
        )}
      </div>
      {listed && (
        // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it
        <div
          className="table-scroll inbox-scroll"
          role="region"
          aria-label={t`Documents to review`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
          tabIndex={0}
        >
          <table
            className="table is-two-line inbox-table"
            id="inbox-table"
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws the table as a grid whose rows are selected with the keys
            role="grid"
            aria-multiselectable="true"
            aria-label={t`Documents waiting for a library`}
          >
            <colgroup>
              <col />
              <col style={{ width: 176 }} />
              <col style={{ width: 164 }} />
              <col style={{ width: 44 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{t`Document`}</th>
                <th scope="col">{t`State`}</th>
                <th scope="col">{t`From`}</th>
                <th scope="col">
                  <span className="sr-only">{t`Actions`}</span>
                </th>
              </tr>
            </thead>
            <tbody ref={body} onKeyDown={onKeyDown}>
              {shown.map((row) => {
                const title = documentTitle(row);
                const meta = documentMeta(row);
                const state = stateOf(row, nameIn);
                const line = inbox.results[row.id];
                const origin = exclusionOf(row);
                return (
                  <tr
                    key={row.id}
                    aria-selected={inbox.picked.has(row.id)}
                    tabIndex={row.id === selected?.id ? 0 : -1}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest("button, a") === null)
                        inbox.pick(row.id, order, {
                          toggle: event.ctrlKey || event.metaKey,
                          range: event.shiftKey,
                        });
                    }}
                    // Shift and a click select rows, not the words between them.
                    onMouseDown={(event) => event.shiftKey && event.preventDefault()}
                    onContextMenu={(event) => onContextMenu(event, row)}
                  >
                    <td>
                      <span className="cell-title" title={title}>
                        {title}
                      </span>
                      <span className="cell-meta" title={meta}>
                        {meta}
                      </span>
                      {line !== undefined && <ResultText line={line} onOpen={goReference} />}
                    </td>
                    <td>
                      <StatusLabel tone={state.tone} icon={state.icon}>
                        {state.label}
                      </StatusLabel>
                      <span className="cell-meta" title={state.why}>
                        {state.why}
                      </span>
                    </td>
                    <td>
                      <span
                        className="cell-title lb-plain"
                        title={origin?.qualifiedRef ?? short(fromOf(row))}
                      >
                        {origin === undefined ? fileName(row.source) : nameIn(origin.libraryId)}
                      </span>
                      <span className="cell-meta">{isoDay(origin?.ts ?? row.importedAt)}</span>
                    </td>
                    <td>
                      {row.state === "waiting" && (
                        <div className="inbox-actions lb-row-acts">
                          <MenuButton
                            className="btn btn-sm btn-ghost btn-icon inbox-more"
                            name={t`More for this document`}
                            title={t`More`}
                            label={t`This document`}
                            onOpen={() => inbox.select(row.id)}
                            rows={() => rowsOf(row)}
                          />
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length === 0 && (
            <div className="lb-none" id="inbox-none">
              <p>
                <Trans>No document matches.</Trans>
              </p>
            </div>
          )}
        </div>
      )}
      {inbox.error === undefined && inbox.loaded && inbox.documents.length === 0 && (
        <div className="lb-pad">
          <section className="inbox-empty" aria-labelledby="empty-title">
            <h2 id="empty-title">
              <Trans>Nothing waits for a library</Trans>
            </h2>
            <p className="muted">
              <Trans>What you import appears here until you choose its library.</Trans>
            </p>
            <div className="inbox-actions">
              <a className="btn" href={HREF.import} onClick={onImportLink}>
                <Icon name="folder-open" />
                <Trans>Import a folder of PDFs…</Trans>
              </a>
            </div>
          </section>
        </div>
      )}
      {menuAt !== undefined && (
        <Menu
          label={several(menuAt.row) ? t`These documents` : t`This document`}
          at={menuAt}
          rows={several(menuAt.row) ? manyRows() : rowsOf(menuAt.row)}
          onClose={(refocus) => {
            setMenuAt(undefined);
            if (refocus) menuAt.from.focus();
          }}
        />
      )}
      <InboxDialogs inbox={inbox} path={path} />
    </>
  );
}

/** What an import brought, or why it could not be read. */
function ImportNotice({ bib }: { bib: BibImport }) {
  const { t } = useLingui();
  const { report, error } = bib;
  if (error !== undefined)
    return (
      <div className="notice is-error" role="alert">
        <Icon name="alert" />
        <div>
          <p>{error}</p>
        </div>
      </div>
    );
  if (report === undefined) return null;
  const added = report.documents - report.alreadyInInbox;
  const known = report.alreadyInInbox;
  const { problems = [], withoutPdf = [], pdfs = 0, notes = 0, left = 0 } = report;
  return (
    <div className="rm-notice" id="imported" role="status">
      <Icon name="check-circle" />
      <div className="rm-notice-text">
        <p>
          <b>{report.name}:</b>{" "}
          {t`${plural(added, { one: "# entry added to this list.", other: "# entries added to this list." })}`}
          {left > 0 &&
            ` ${t`${plural(left, { one: "You stopped it: # was not read.", other: "You stopped it: # were not read." })}`}`}
          {known > 0 &&
            ` ${t`${plural(known, { one: "# was already here.", other: "# were already here." })}`}`}
          {known > 0 &&
            pdfs > 0 &&
            ` ${t`${plural(pdfs, { one: "# PDF was added.", other: "# PDFs were added." })}`}`}
          {notes > 0 &&
            ` ${t`${plural(notes, { one: "# note or mark came with them.", other: "# notes and marks came with them." })}`}`}
        </p>
        {withoutPdf.length > 0 && (
          <details className="lb-more">
            <summary>
              {t`${plural(withoutPdf.length, { one: "# PDF could not be copied", other: "# PDFs could not be copied" })}`}
            </summary>
            {withoutPdf.map((title) => (
              <p key={title}>{title}</p>
            ))}
          </details>
        )}
        {problems.length > 0 && (
          <details className="lb-more">
            <summary>
              {t`${plural(problems.length, { one: "# entry has a problem", other: "# entries have a problem" })}`}
            </summary>
            {problems.map((problem) => (
              <p key={problem}>{problem}</p>
            ))}
            <p>
              <Trans>Correct the file and import it again; nothing is added twice.</Trans>
            </p>
          </details>
        )}
      </div>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Dismiss`}
        title={t`Dismiss`}
        onClick={bib.dismiss}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}

/** The dialog a document has open: add to a library, edit, or discard. */
export function InboxDialogs({ inbox, path }: { inbox: InboxState; path: readonly Location[] }) {
  const { t } = useLingui();
  const { kind, ids } = inbox.dialog;
  const rows = inbox.known.filter((row) => ids.includes(row.id));
  const [row] = rows;
  if (row === undefined) return null;
  if (kind === "edit")
    return (
      <ReferenceEditor
        row={row}
        onSaved={() => {
          inbox.say({ [row.id]: { tone: "saved", text: t`Your changes are saved.` } });
          inbox.close();
          inbox.reload();
        }}
        onCancel={inbox.close}
        onDiscard={() => inbox.open("discard", [row.id])}
      />
    );
  if (kind === "discard")
    return (
      <DiscardDialog
        rows={rows}
        path={path}
        onCancel={inbox.close}
        onDiscarded={(title) => {
          inbox.close();
          inbox.setDiscarded(title);
          inbox.reload();
        }}
      />
    );
  return (
    <AddToLibrary
      rows={rows}
      path={path}
      onDone={(results, library) => {
        const lines = Object.entries(results);
        const added = lines.filter(([, line]) => line.tone === "added").length;
        const several = ids.length > 1;
        inbox.setAdded(
          several && added > 0
            ? t`${plural(added, { one: `# document added to ${library}.`, other: `# documents added to ${library}.` })}`
            : undefined,
        );
        inbox.say(
          several
            ? Object.fromEntries(
                lines.map(([id, line]) => [id, line.tone === "added" ? undefined : line]),
              )
            : results,
        );
        inbox.close();
        inbox.reload();
      }}
      onCancel={inbox.close}
    />
  );
}

/** Where a document is, in words: waiting, back from a library, or already in one. */
export function WhereItIs({ row, path }: { row: InboxRow; path: readonly Location[] }) {
  const from = exclusionOf(row);
  if (row.state === "promoted") return <Trans>Added to a library</Trans>;
  if (from === undefined) return <Trans>Not in a library yet</Trans>;
  const library = libraryNameIn(path)(from.libraryId);
  return <Trans>Excluded from {library}</Trans>;
}

/** What is known of a waiting document: its kind, title, line, what has to be settled, and its facts. */
export function InboxSummary({
  row,
  path,
  menu,
  actions,
  footer,
  onAdd,
  onDiscard,
}: {
  row: InboxRow;
  path: readonly Location[];
  /** The "…" button. */
  menu?: React.ReactNode;
  /** The buttons under the title. */
  actions?: React.ReactNode;
  /** The buttons under the facts. */
  footer?: React.ReactNode;
  /** Opens Add to a library, when the document is the same work as a reference of another library. */
  onAdd?: () => void;
  /** Asks to take the document out of the list. */
  onDiscard?: () => void;
}) {
  const { t } = useLingui();
  const short = useShortPath();
  const nameIn = libraryNameIn(path);
  const { fields } = row;
  const from = exclusionOf(row);
  const library = from === undefined ? "" : nameIn(from.libraryId);
  const line = [authorsText(fields.authors), fields.year, fields.container]
    .filter((part) => part !== undefined && part !== "")
    .join(" · ");
  return (
    <>
      <section className="ref-sec" aria-labelledby="ref-title">
        <div className="ref-kind">
          <span className="chip" id="ref-kind">
            <Icon name="file-text" />
            {kindOf(fields.entryType)}
          </span>
          <span className="meta" id="ref-state">
            <WhereItIs row={row} path={path} />
          </span>
          {menu}
        </div>
        <h2 className="ref-title" id="ref-title">
          {fields.title !== undefined && fields.title.trim() !== ""
            ? fields.title
            : t`No title could be read`}
        </h2>
        <p className="ref-line" id="ref-line">
          {line === "" ? t`Only the file and its name are known.` : line}
        </p>
        {row.state === "waiting" && (
          <div id="ref-question">
            {from !== undefined ? (
              <p className="note-caption">
                {t`Adding it back to ${library} restores its edits, keywords and notes.`}
              </p>
            ) : row.heldBy !== undefined ? (
              <SameIdentifier
                row={row}
                held={row.heldBy}
                path={path}
                onAdd={onAdd}
                onDiscard={onDiscard}
              />
            ) : row.candidates !== undefined ? (
              <WorksFound row={row} />
            ) : (
              readiness(row) === "incomplete" && (
                <div className="lb-state">
                  <p>
                    <Icon name="minus-circle" />
                    <span>
                      <b>
                        <Trans>Incomplete.</Trans>
                      </b>{" "}
                      {row.outcome === "nothing"
                        ? t`No title or DOI could be read.`
                        : isEntry(row)
                          ? t`Its entry has no title, no author or no year.`
                          : (fields.doi ?? "") !== ""
                            ? t`No source knows the DOI in its text.`
                            : t`No source knows this work.`}{" "}
                      <Trans>You can type what is missing, or add it as it is.</Trans>
                    </span>
                  </p>
                </div>
              )
            )}
          </div>
        )}
        {actions !== undefined && <div className="ref-actions">{actions}</div>}
      </section>
      <section className="ref-sec" aria-label={t`What is known`}>
        <dl className="ref-dl">
          <dt>DOI</dt>
          <dd>
            <span className="id">{fields.doi ?? t`None in the file`}</span>
          </dd>
          <dt>{t`From`}</dt>
          <dd>
            <span className="id">{short(fromOf(row))}</span>
          </dd>
          <dt>{t`Imported`}</dt>
          <dd>{isoMinute(row.importedAt)}</dd>
          {row.comesWith !== undefined && (
            <>
              <dt>{t`Comes with`}</dt>
              <dd>
                <ComesWith {...row.comesWith} />
              </dd>
            </>
          )}
        </dl>
        {footer !== undefined && <div className="ref-block-actions">{footer}</div>}
      </section>
    </>
  );
}

/** What the person had around a document in the program it was read from: it goes with it to a library. */
function ComesWith({ notes, marks, collections }: NonNullable<InboxRow["comesWith"]>) {
  const { t } = useLingui();
  const themes = collections.map((path) => path.join(" › ")).join(", ");
  return [
    notes > 0 && t`${plural(notes, { one: "# note", other: "# notes" })}`,
    marks > 0 && t`${plural(marks, { one: "# mark on the PDF", other: "# marks on the PDF" })}`,
    themes !== "" && t`Themes: ${themes}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The works a document may be, found by its title: one is confirmed or rejected, several are chosen from. */
export function WorksFound({ row }: { row: InboxRow }) {
  const bridge = useBridge();
  const works = worksFound(row);
  const settle = (otherwise: "none" | "new") => (doi: string | undefined) =>
    bridge.request("imports.settle", {
      id: row.id,
      ...(doi === undefined ? { answer: otherwise } : { answer: "work", doi }),
    });
  const [only] = works;
  return works.length === 1 && only !== undefined ? (
    <TitleMatch work={only} by="crossref" onAnswer={settle("none")} />
  ) : (
    <WhichWork works={works} onAnswer={settle("new")} />
  );
}

/** A library already has the DOI or ISBN of this document: both records side by side, and what can be done. */
export function SameIdentifier({
  row,
  held,
  path,
  onAdd,
  onDiscard,
}: {
  row: InboxRow;
  held: NonNullable<InboxRow["heldBy"]>;
  path: readonly Location[];
  onAdd?: (() => void) | undefined;
  onDiscard?: (() => void) | undefined;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [failed, setFailed] = useState<string>();
  const detail = useRequest("library.source", { qualifiedRef: held.qualifiedRef });
  const other = detail.data;
  const holder = held.qualifiedRef.split(":")[0] ?? "";
  const library = libraryNameIn(path)(holder);
  // A copy needs another library to go to. Without one, the document is one more of what is already there.
  const copies = path.some((one) => one.id !== holder && isWritable(one));
  const scheme = held.scheme.toUpperCase();
  const [name, head] =
    held.scheme === "title"
      ? [t`Same title`, t`Same title as a reference you have`]
      : held.scheme === "authors"
        ? [t`Same authors and year`, t`Same authors and year as a reference you have`]
        : [t`Same ${scheme}`, t`Same ${scheme} as a reference you have`];
  // The list is read again when the server says that it changed.
  const twoWorks = () =>
    bridge
      .request("imports.keepApart", { id: row.id, qualifiedRef: held.qualifiedRef })
      .catch((failure) => setFailed(messageOf(failure)));
  const takesNotes = held.takesNotes === true;
  const takes = held.lacksPdf === true || takesNotes;
  const [joining, setJoining] = useState(false);
  const join = async () => {
    setJoining(true);
    try {
      const { results } = await bridge.request("imports.joinMany", { ids: [row.id] });
      const refused = results[0]?.refused;
      if (refused !== undefined) throw refusedAs(refused);
    } catch (failure) {
      setFailed(messageOf(failure));
    } finally {
      setJoining(false);
    }
  };
  const none = t`None`;
  const pdf = (has: boolean) => (has ? t`Yes` : none);
  const lines: readonly (readonly [string, string, string])[] =
    other === undefined
      ? []
      : [
          [t`Title`, row.fields.title ?? none, other.metadata.title],
          [t`Year`, row.fields.year ?? none, String(other.metadata.year ?? none)],
          [
            t`Authors`,
            authorsText(row.fields.authors) || none,
            authorsText(other.metadata.authors) || none,
          ],
          [
            "PDF",
            pdf(row.format === "pdf" || row.hasPdf === true),
            pdf(other.files.some((file) => file.kind === "PDF")),
          ],
        ];
  const differ = lines.filter(([, ours, theirs]) => ours !== theirs);
  return (
    <article className="proposal lb-app-proposal" aria-label={name}>
      <div className="proposal-head">
        <Icon name="alert" />
        <span className="label">{head}</span>
      </div>
      {differ.length > 0 && (
        <table className="table is-wrap lb-differ" aria-label={t`Both records`}>
          <thead>
            <tr>
              <td />
              <th scope="col">{t`This document`}</th>
              <th scope="col">{library}</th>
            </tr>
          </thead>
          <tbody>
            {differ.map(([label, ours, theirs]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{ours}</td>
                <td>{theirs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="card-actions">
        {takes ? (
          <button
            className="btn btn-sm btn-primary"
            type="button"
            disabled={joining}
            onClick={() => void join()}
          >
            {takesNotes ? <Trans>Add what it brings</Trans> : <Trans>Add its PDF</Trans>}
          </button>
        ) : (
          <button
            className="btn btn-sm btn-primary"
            type="button"
            onClick={copies ? onAdd : onDiscard}
          >
            <Trans>Same work</Trans>
          </button>
        )}
        <button className="btn btn-sm" type="button" onClick={twoWorks}>
          <Trans>Two works</Trans>
        </button>
        <a
          className="btn btn-sm"
          href={HREF.library}
          onClick={(event) => {
            event.preventDefault();
            goReference(held.qualifiedRef);
          }}
        >
          <Trans>Open that reference</Trans>
        </a>
      </div>
      {takes ? (
        <p className="meta">
          {takesNotes
            ? t`It is the same work: what it brings goes to the reference in ${library}. Nothing else of it changes.`
            : t`It is the same work: the PDF goes to the reference in ${library}. Nothing else of it changes.`}
        </p>
      ) : (
        <p className="meta">
          {copies
            ? t`Same work: a copy goes to the library you choose, and ${library} is not changed.`
            : t`Same work: ${library} has it already, so this document can be discarded.`}
        </p>
      )}
      {failed !== undefined && (
        <p className="lb-prop-text" role="alert">
          {failed}
        </p>
      )}
    </article>
  );
}

/** The dock of Documents to review: the agent, and the details of the selected document. */
export function ImportsDock({ inbox, path }: { inbox: InboxState; path: readonly Location[] }) {
  const { t } = useLingui();
  const [tab, setTab] = useState<LibraryDockTab>("reference");
  const rowsOf = useDocumentRows(inbox);
  const row = inbox.error === undefined ? inbox.selected : undefined;
  const target = row === undefined ? undefined : inboxReaderTarget(row);
  const waiting = row?.state === "waiting";
  const manyRows = useManyRows(inbox);
  const add = () => row !== undefined && inbox.open("add", [row.id]);
  return (
    <LibraryDock tab={tab} onTab={setTab}>
      {row === undefined ? (
        <p className="muted lb-pad" id="ref-none">
          <Trans>Select a document to see it here.</Trans>
        </p>
      ) : inbox.many.length > 0 && inbox.error === undefined ? (
        <DockScroll label={t`Selected documents`}>
          <section className="ref-sec" aria-labelledby="many-title">
            <h2 className="ref-title" id="many-title">
              {t`${plural(inbox.many.length, { one: "# document selected", other: "# documents selected" })}`}
            </h2>
            <p className="ref-line">
              <Trans>Hold Ctrl or Shift and click a document to add it or take it out.</Trans>
            </p>
            <div className="ref-actions ref-many-acts">
              {manyRows().map(({ label, icon, run, ...rest }) => (
                <button
                  key={icon}
                  className="btn"
                  type="button"
                  disabled={"reason" in rest}
                  title={"reason" in rest ? rest.reason : undefined}
                  onClick={run}
                >
                  <Icon name={icon} />
                  {label}
                </button>
              ))}
            </div>
          </section>
          <SelectedList
            rows={inbox.many.map((one) => ({
              id: one.id,
              title: documentTitle(one),
              line: documentMeta(one),
            }))}
          />
        </DockScroll>
      ) : (
        <DockScroll label={t`Selected document`}>
          <InboxSummary
            row={row}
            path={path}
            onAdd={add}
            onDiscard={() => row !== undefined && inbox.open("discard", [row.id])}
            menu={
              waiting && (
                <MenuButton
                  id="ref-more"
                  name={t`More for this document`}
                  title={t`More`}
                  label={t`This document`}
                  rows={() => rowsOf(row, true)}
                />
              )
            }
            actions={
              <>
                {waiting && (
                  <button
                    className={`btn${readiness(row) === "confirm" ? "" : " btn-primary"}`}
                    type="button"
                    id="ref-add"
                    aria-haspopup="dialog"
                    onClick={add}
                  >
                    <Icon name="library" />
                    <Trans>Add to library…</Trans>
                  </button>
                )}
                {target !== undefined && (
                  <a className="btn" id="ref-open" href={readerHref(target)}>
                    <Icon name="book-open" />
                    <Trans>Open PDF</Trans>
                  </a>
                )}
              </>
            }
            footer={
              waiting && (
                <button
                  className="btn btn-sm"
                  type="button"
                  id="ref-edit"
                  onClick={() => inbox.open("edit", [row.id])}
                >
                  <Icon name="pencil" />
                  <Trans>Edit metadata…</Trans>
                </button>
              )
            }
          />
        </DockScroll>
      )}
    </LibraryDock>
  );
}
