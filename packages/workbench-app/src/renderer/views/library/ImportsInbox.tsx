import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { goReference, HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { Tabs } from "../../ui/Tabs";
import { Unavailable } from "../../ui/Unavailable";
import { readerHref } from "../reader/target";
import {
  documentMeta,
  documentTitle,
  duplicateOf,
  fromOf,
  inboxCounts,
  kindOf,
  outcomeOf,
  promotedRef,
  sourceCell,
  whenOf,
} from "./library-import";
import { inboxReaderTarget, NO_PDF_TITLE } from "./library-remove";
import { ReferenceEditor } from "./ReferenceEditor";
import { ConfirmRemove } from "./RemoveMenu";
import { type InboxRow, isReadOnly, isWritable, type Location, nameOf } from "./types";

/** A line under a row: what an edit, an add or a refusal said. */
export interface ResultLine {
  readonly tone: "saved" | "added" | "refused";
  readonly text: string;
  /** A record the library already holds, which a refusal links to. */
  readonly link?: { readonly label: string; readonly ref: string };
}

/** The documents to review and the person's place in them: one state for the list, the dock and the dialogs. */
export interface InboxState {
  readonly documents: readonly InboxRow[];
  /** The server's answer to imports.list; set while the list cannot be read. */
  readonly error: string | undefined;
  readonly loaded: boolean;
  readonly reload: () => void;
  readonly selected: InboxRow | undefined;
  readonly select: (id: string) => void;
  readonly editing: InboxRow | undefined;
  readonly setEditing: (id: string | undefined) => void;
  readonly adding: InboxRow | undefined;
  readonly setAdding: (id: string | undefined) => void;
  readonly discarding: InboxRow | undefined;
  readonly setDiscarding: (id: string | undefined) => void;
  /** What the last Discard said (the page's status line); undefined until something was discarded. */
  readonly discarded: string | undefined;
  readonly setDiscarded: (text: string | undefined) => void;
  readonly results: Readonly<Record<string, ResultLine>>;
  readonly setResult: (id: string, line: ResultLine) => void;
}

/** The documents to review: the list, the selected document, the open dialogs and what each row last said. */
export function useImportsInbox(): InboxState {
  const inbox = useRequest("imports.list", {});
  useEvent("library.changed", inbox.reload);
  const [selectedId, setSelectedId] = useState<string>();
  const [editingId, setEditingId] = useState<string>();
  const [addingId, setAddingId] = useState<string>();
  const [discardingId, setDiscardingId] = useState<string>();
  const [discarded, setDiscarded] = useState<string>();
  const [results, setResults] = useState<Record<string, ResultLine>>({});
  const documents = inbox.data?.documents ?? [];
  const find = (id: string | undefined) => documents.find((document) => document.id === id);
  const selected = find(selectedId) ?? documents[0];
  return {
    documents,
    error: inbox.error,
    loaded: inbox.data !== undefined,
    reload: inbox.reload,
    selected,
    select: setSelectedId,
    editing: find(editingId),
    setEditing: setEditingId,
    adding: find(addingId),
    setAdding: setAddingId,
    discarding: find(discardingId),
    setDiscarding: setDiscardingId,
    discarded,
    setDiscarded,
    results,
    setResult: (id, line) => setResults((previous) => ({ ...previous, [id]: line })),
  };
}

/** The current time as the result lines write it. */
const nowText = (): string => whenOf(new Date().toISOString());

/** The name of a library in the path, or its id when the path does not hold it. */
function libraryName(path: readonly Location[], id: string): string {
  const location = path.find((entry) => entry.id === id);
  return location === undefined ? id : nameOf(location);
}

/** A result line, with an optional link to the record a refusal names. */
export function ResultText({ line, onOpen }: { line: ResultLine; onOpen(ref: string): void }) {
  return (
    <p className="inbox-result" role="status">
      <Icon
        name={
          line.tone === "refused" ? "x-circle" : line.tone === "added" ? "check-circle" : "check"
        }
      />
      <span>
        {line.text}
        {line.link !== undefined && (
          <>
            {" "}
            <a
              href={HREF.library}
              onClick={(event) => {
                event.preventDefault();
                onOpen(line.link?.ref ?? "");
              }}
            >
              {line.link.label}
            </a>
          </>
        )}
      </span>
    </p>
  );
}

/** Where a waiting document was excluded from; a document that went back into a library is no longer "excluded". */
const exclusionOf = (row: InboxRow) => (row.state === "waiting" ? row.excludedFrom : undefined);

const excludedCaption = (library: string): string =>
  `Excluded from ${library}. Adding it back to ${library} restores the same reference, with its edits and keywords. Nothing adds it for you.`;

/** Open PDF of a waiting document: the reader on its stored PDF copy; a document without a PDF says so, disabled. */
function OpenPdf({ row, hidden }: { row: InboxRow; hidden?: boolean }) {
  if (hidden) return null;
  const target = inboxReaderTarget(row);
  return target === undefined ? (
    <button
      className="btn btn-ghost btn-icon btn-sm inbox-open"
      type="button"
      disabled
      aria-disabled="true"
      title={NO_PDF_TITLE}
    >
      <span className="sr-only">Open PDF</span>
      <Icon name="book-open" />
    </button>
  ) : (
    <a
      className="btn btn-ghost btn-icon btn-sm inbox-open"
      // biome-ignore lint/a11y/noRedundantRoles: an anchor without href has no link role; the mockup draws a disabled link
      role="link"
      href={readerHref(target)}
      title="Open PDF: opens in the reader inside the app"
    >
      <span className="sr-only">Open PDF</span>
      <Icon name="book-open" />
    </a>
  );
}

/** The confirmation of Discard: the document leaves Documents to review for good; the person's notes stay. */
export function DiscardDialog({
  row,
  path,
  onCancel,
  onDiscarded,
}: {
  row: InboxRow;
  path: readonly Location[];
  onCancel(): void;
  /** The document is gone; `title` is how it was called. */
  onDiscarded(title: string): void;
}) {
  const bridge = useBridge();
  const title = documentTitle(row);
  return (
    <ConfirmRemove
      act="discard"
      title={title}
      hasPdf={inboxReaderTarget(row) !== undefined}
      {...(exclusionOf(row) === undefined
        ? {}
        : { excludedFrom: libraryName(path, exclusionOf(row)?.libraryId ?? "") })}
      onCancel={onCancel}
      onConfirm={async () => {
        await bridge.request("imports.discard", { id: row.id });
        onDiscarded(title);
      }}
    />
  );
}

/** One document: what was read, where it came from, its outcome, and the row's actions. */
function DocumentRow({
  row,
  selected,
  line,
  path,
  onSelect,
  onEdit,
  onAdd,
  onDiscard,
  onOpen,
}: {
  row: InboxRow;
  selected: boolean;
  line: ResultLine | undefined;
  path: readonly Location[];
  onSelect(): void;
  onEdit(): void;
  onAdd(): void;
  onDiscard(): void;
  onOpen(ref: string): void;
}) {
  const title = documentTitle(row);
  const meta = documentMeta(row);
  const source = sourceCell(row);
  const outcome = outcomeOf(row);
  const promoted = row.state === "promoted";
  const exclusion = exclusionOf(row);
  const promotion =
    row.promotedTo === undefined
      ? undefined
      : {
          tone: "added" as const,
          text: `Added to ${libraryName(path, row.promotedTo.libraryId)} as ${promotedRef(row.promotedTo.libraryId, row.promotedTo.sourceId)}. Recorded by you · ${whenOf(row.promotedTo.ts)}.`,
        };
  const shown = line ?? promotion;
  return (
    <tr
      aria-selected={selected}
      // biome-ignore lint/a11y/useKeyWithClickEvents: the row is selected by pointer; the Document dock follows the selection
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button, a")) return;
        onSelect();
      }}
    >
      <td>
        <span className="cell-title" title={title}>
          {title}
        </span>
        <span className="cell-meta" title={meta}>
          {meta}
        </span>
      </td>
      <td>
        {exclusion === undefined ? (
          <>
            <span className="cell-title" title={source.title}>
              {source.title}
            </span>
            <span className="cell-meta">{source.meta}</span>
          </>
        ) : (
          <>
            <span
              className="cell-title"
              title={`Excluded from ${libraryName(path, exclusion.libraryId)}`}
            >
              Excluded from {libraryName(path, exclusion.libraryId)}
            </span>
            <span className="cell-meta">
              Was <code>{exclusion.qualifiedRef}</code> · excluded {whenOf(exclusion.ts)}
            </span>
          </>
        )}
      </td>
      <td>
        <span className={`st st-sm ${outcome.on ? "is-on" : "is-off"}`}>
          <Icon name={outcome.icon} />
          {outcome.label}
        </span>
        <span className="cell-meta">
          {outcome.detail.lead}
          {outcome.detail.code !== undefined && (
            <>
              {" "}
              <code>{outcome.detail.code}</code>
            </>
          )}
          {outcome.detail.tail !== undefined && ` ${outcome.detail.tail}`}
        </span>
      </td>
      <td>
        <div className="inbox-actions">
          {!promoted && (
            <button className="btn btn-sm inbox-edit" type="button" onClick={onEdit}>
              <Icon name="pencil" />
              Edit
            </button>
          )}
          <OpenPdf row={row} hidden={promoted && inboxReaderTarget(row) !== undefined} />
          {!promoted && (
            <button
              className="btn btn-sm inbox-add"
              type="button"
              aria-haspopup="dialog"
              onClick={onAdd}
            >
              <Icon name="library" />
              Add to library…
            </button>
          )}
          {!promoted && (
            <button
              className="btn btn-ghost btn-icon btn-sm inbox-discard"
              type="button"
              title="Discard"
              onClick={onDiscard}
            >
              <span className="sr-only">Discard</span>
              <Icon name="x" />
            </button>
          )}
        </div>
        {shown !== undefined && <ResultText line={shown} onOpen={onOpen} />}
      </td>
    </tr>
  );
}

/** The dialog that adds one document to one library. A read-only or unavailable library is drawn disabled, with the reason. */
export function AddToLibrary({
  row,
  path,
  onAdded,
  onRefused,
  onCancel,
}: {
  row: InboxRow;
  path: readonly Location[];
  onAdded(line: ResultLine): void;
  onRefused(line: ResultLine): void;
  onCancel(): void;
}) {
  const bridge = useBridge();
  // A document excluded from a library is added back there by default: the same reference returns.
  const back = exclusionOf(row)?.libraryId;
  const [picked, setPicked] = useState<string | undefined>(
    path.some((location) => location.id === back && isWritable(location)) ? back : undefined,
  );
  const [busy, setBusy] = useState(false);
  const title = documentTitle(row);
  const add = async () => {
    if (picked === undefined) return;
    setBusy(true);
    const name = libraryName(path, picked);
    try {
      const promoted = await bridge.request("imports.promote", { id: row.id, libraryId: picked });
      onAdded({
        tone: "added",
        text: `Added to ${name} as ${promotedRef(picked, promoted.sourceId)}. Recorded by you · ${nowText()}.`,
      });
    } catch (failure) {
      const message = messageOf(failure);
      const held = duplicateOf(message);
      onRefused({
        tone: "refused",
        text:
          held === undefined
            ? `Not added: ${message}. Nothing was changed.`
            : `Not added: already in ${libraryName(path, held.libraryId)} as`,
        ...(held === undefined
          ? {}
          : {
              link: {
                label: promotedRef(held.libraryId, held.sourceId),
                ref: promotedRef(held.libraryId, held.sourceId),
              },
            }),
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Add to a library"
      header={{
        icon: <Icon name="library" size="lg" />,
        note: (
          <>
            Adding <b>{title}</b> is your decision. It becomes one reference in the library you
            choose. Nothing else is added, and it leaves the documents to review.
          </>
        ),
      }}
      onCancel={onCancel}
    >
      <p className="dialog-note" id="al-targets-label">
        Target library
      </p>
      <div className="choices" role="radiogroup" aria-labelledby="al-targets-label">
        {path.map((location, index) => {
          const off = location.status !== "ok" || isReadOnly(location);
          return (
            <label className="choice" key={location.id}>
              <input
                type="radio"
                name="al-target"
                value={location.id}
                disabled={off}
                checked={picked === location.id}
                data-autofocus={
                  index === path.findIndex((item) => isWritable(item)) ? "" : undefined
                }
                onChange={() => setPicked(location.id)}
              />
              <span>
                <b>{nameOf(location)}</b>
                <span className="meta mono">{location.id}</span>
                {isReadOnly(location) && (
                  <span className="meta">Read-only: nothing can be added to it.</span>
                )}
                {location.status !== "ok" && !isReadOnly(location) && (
                  <span className="meta">Not available: {location.status.replace("_", " ")}.</span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={picked === undefined || busy}
          onClick={() => void add()}
        >
          <Icon name="library" />
          Add to library
        </button>
      </div>
    </Modal>
  );
}

/** The documents to review in the main area: the header, the counts, the list and its states. */
export function ImportsMain({ inbox, path }: { inbox: InboxState; path: readonly Location[] }) {
  const counts =
    inbox.error === undefined && inbox.loaded ? inboxCounts(inbox.documents) : undefined;
  const dash = "—";
  const editing = inbox.editing;
  const adding = inbox.adding;
  const open = (ref: string) => goReference(ref);
  return (
    <div className="inbox-body">
      <header className="inbox-head">
        <h1>Documents to review</h1>
        <p className="muted">
          Every document imported from a folder of PDFs or from a .bib file lands here, with the
          metadata that could be read. Nothing enters a library by itself: you add each document to
          a library yourself, one at a time.
        </p>
      </header>

      <dl className="inbox-counts" aria-label="Documents waiting">
        <div>
          <dt>Waiting for a library</dt>
          <dd id="count-waiting">{counts?.waiting ?? dash}</dd>
        </div>
        <div>
          <dt>
            <span className="st st-sm is-on">
              <Icon name="check-circle" />
              Identified
            </span>
          </dt>
          <dd id="count-identified">{counts?.identified ?? dash}</dd>
        </div>
        <div>
          <dt>
            <span className="st st-sm is-warn">
              <Icon name="alert" />
              Not identified
            </span>
          </dt>
          <dd id="count-unidentified">{counts?.unidentified ?? dash}</dd>
        </div>
      </dl>

      {inbox.error !== undefined ? (
        <div className="notice is-error inbox-offline" role="alert">
          <Icon name="alert" />
          <span>
            Documents to review cannot be read: the workbench server did not answer. Nothing was
            changed.
          </span>
        </div>
      ) : inbox.loaded && inbox.documents.length === 0 ? (
        <section className="inbox-empty" aria-labelledby="empty-title">
          <h2 id="empty-title">Nothing waits for a library</h2>
          <p className="muted">
            Documents imported from a folder of PDFs or from a .bib file appear here until you add
            them to a library.
          </p>
          <div className="inbox-actions">
            <a className="btn" href={HREF.import}>
              <Icon name="folder-open" />
              Import a folder of PDFs…
            </a>
          </div>
        </section>
      ) : (
        inbox.documents.length > 0 && (
          // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it
          <div
            className="table-scroll inbox-scroll"
            role="region"
            aria-label="Documents to review"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
            tabIndex={0}
          >
            <table
              className="table is-two-line inbox-table"
              id="inbox-table"
              aria-label="Documents waiting for a library"
            >
              <colgroup>
                <col />
                <col style={{ width: 140 }} />
                <col style={{ width: 140 }} />
                <col style={{ width: 276 }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">Where it came from</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {inbox.documents.map((row) => (
                  <DocumentRow
                    key={row.id}
                    row={row}
                    selected={inbox.selected?.id === row.id}
                    line={inbox.results[row.id]}
                    path={path}
                    onSelect={() => inbox.select(row.id)}
                    onEdit={() => {
                      inbox.select(row.id);
                      inbox.setEditing(row.id);
                    }}
                    onAdd={() => {
                      inbox.select(row.id);
                      inbox.setAdding(row.id);
                    }}
                    onDiscard={() => {
                      inbox.select(row.id);
                      inbox.setDiscarding(row.id);
                    }}
                    onOpen={open}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {inbox.discarded !== undefined && (
        <p className="meta" id="discard-result" role="status">
          {inbox.discarded}
        </p>
      )}

      {editing !== undefined && (
        <ReferenceEditor
          row={editing}
          onSaved={() => {
            inbox.setResult(editing.id, {
              tone: "saved",
              text: `Metadata saved by you · ${nowText()}. Typed fields stay marked as typed.`,
            });
            inbox.setEditing(undefined);
            inbox.reload();
          }}
          onCancel={() => inbox.setEditing(undefined)}
          onDiscard={() => {
            inbox.setEditing(undefined);
            inbox.setDiscarding(editing.id);
          }}
        />
      )}
      {inbox.discarding !== undefined && (
        <DiscardDialog
          row={inbox.discarding}
          path={path}
          onCancel={() => inbox.setDiscarding(undefined)}
          onDiscarded={(title) => {
            inbox.setDiscarding(undefined);
            inbox.setDiscarded(
              `Discarded ${title}. Your notes and annotations stay in the project.`,
            );
            inbox.reload();
          }}
        />
      )}
      {adding !== undefined && (
        <AddToLibrary
          row={adding}
          path={path}
          onAdded={(line) => {
            inbox.setResult(adding.id, line);
            inbox.setAdding(undefined);
            inbox.reload();
          }}
          onRefused={(line) => {
            inbox.setResult(adding.id, line);
            inbox.setAdding(undefined);
          }}
          onCancel={() => inbox.setAdding(undefined)}
        />
      )}
    </div>
  );
}

/** The dock's Open PDF (imports-inbox.html `#ref-open`): a link to the reader, disabled when there is no PDF. */
function DockOpenPdf({ row }: { row: InboxRow }) {
  const target = inboxReaderTarget(row);
  return target === undefined ? (
    // biome-ignore lint/a11y/useValidAnchor: an anchor without href has no link role; the mockup draws a disabled link
    <a className="btn btn-sm" id="ref-open" role="link" aria-disabled="true" title={NO_PDF_TITLE}>
      <Icon name="book-open" />
      Open PDF
    </a>
  ) : (
    <a
      className="btn btn-sm"
      id="ref-open"
      // biome-ignore lint/a11y/noRedundantRoles: an anchor without href has no link role; the mockup draws a disabled link
      role="link"
      href={readerHref(target)}
      title="Opens in the reader inside the app"
    >
      <Icon name="book-open" />
      Open PDF
    </a>
  );
}

/** The summary of a waiting document: its kind and state, title, DOI, where it came from and why it is not in a library yet. */
export function InboxSummary({ row, path }: { row: InboxRow; path: readonly Location[] }) {
  const promoted = row.state === "promoted";
  return (
    <section className="ref-sec" aria-labelledby="ref-title">
      <div className="ref-kind">
        <span className="chip">
          <Icon name="file-text" />
          {kindOf(row.fields.entryType)}
        </span>
        <span className="st st-sm is-off">
          <Icon name="minus-circle" />
          {promoted
            ? "Added to a library"
            : exclusionOf(row) === undefined
              ? "Not in a library yet"
              : `Excluded from ${libraryName(path, exclusionOf(row)?.libraryId ?? "")}`}
        </span>
      </div>
      <h2 className="ref-title" id="ref-title">
        {row.fields.title !== undefined && row.fields.title.trim() !== ""
          ? row.fields.title
          : "No title could be read"}
      </h2>
      <dl className="ref-dl is-wide">
        <dt>DOI</dt>
        <dd>
          <span className="id">{row.fields.doi ?? "None in the file"}</span>
        </dd>
        <dt>From</dt>
        <dd>
          <span className="id">{fromOf(row)}</span>
        </dd>
        <dt>Imported</dt>
        <dd>
          <span className="meta">{whenOf(row.importedAt)}</span>
        </dd>
      </dl>
      {!promoted && (
        <p className="note-caption" id="ref-caption">
          {exclusionOf(row) === undefined
            ? "Not in a library yet. Nothing adds it for you: choose a library, and it becomes one reference there."
            : excludedCaption(libraryName(path, exclusionOf(row)?.libraryId ?? ""))}
        </p>
      )}
    </section>
  );
}

type InboxDockTab = "agent" | "reference";

/** The dock: the Agent tab, and the Document tab with the selected document's fields and its actions. */
export function ImportsDock({ inbox, path }: { inbox: InboxState; path: readonly Location[] }) {
  const [tab, setTab] = useState<InboxDockTab>("reference");
  const selected = inbox.selected;
  const promoted = selected?.state === "promoted";
  return (
    <aside className="dock" aria-label="Dock">
      <Tabs<InboxDockTab>
        prefix=""
        label="Dock panels"
        tabs={[
          { id: "agent", label: "Agent", icon: "sparkle" },
          { id: "reference", label: "Document", icon: "file-text" },
        ]}
        selected={tab}
        onSelect={setTab}
      />
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-agent"
        aria-labelledby="tab-agent"
        hidden={tab !== "agent"}
      >
        <div className="dock-head">
          <h2>Documents to review</h2>
          <span className="chip chip-agent">
            <Icon name="sparkle" />
            Not available
          </span>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it */}
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
        <div className="dock-scroll" role="region" aria-label="Agent session" tabIndex={0}>
          <Unavailable title="Agent">
            Agent sessions about documents to review have no server method.
          </Unavailable>
        </div>
        <div className="composer">
          <div className="composer-box">
            <label className="sr-only" htmlFor="prompt">
              Message the agent
            </label>
            <textarea
              className="textarea"
              id="prompt"
              rows={2}
              placeholder="Message the agent. Type @ to mention a file, claim or reference."
              disabled
              aria-disabled="true"
              title="Message the agent: not yet available"
            />
            <div className="composer-bar">
              <button
                className="btn btn-sm btn-primary btn-icon send"
                type="button"
                aria-label="Send message"
                title="Send (Enter)"
                disabled
                aria-disabled="true"
              >
                <Icon name="arrow-up" />
              </button>
            </div>
          </div>
        </div>
      </div>
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-reference"
        aria-labelledby="tab-reference"
        hidden={tab !== "reference"}
      >
        {selected === undefined ? (
          <p className="meta dock-none">No document is selected.</p>
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it
          <div
            className="dock-scroll ref-scroll"
            role="region"
            aria-label="Selected document"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
            tabIndex={0}
          >
            <InboxSummary row={selected} path={path} />
            <section className="ref-sec" aria-labelledby="inbox-act-label">
              <h3 className="ref-label" id="inbox-act-label">
                This document
              </h3>
              <div className="ref-block-actions">
                <button
                  className="btn btn-sm"
                  type="button"
                  id="ref-edit"
                  disabled={promoted}
                  onClick={() => inbox.setEditing(selected.id)}
                >
                  <Icon name="pencil" />
                  Edit metadata
                </button>
                <DockOpenPdf row={selected} />
                <button
                  className="btn btn-sm btn-primary"
                  type="button"
                  id="ref-add"
                  aria-haspopup="dialog"
                  disabled={promoted}
                  onClick={() => inbox.setAdding(selected.id)}
                >
                  <Icon name="library" />
                  Add to library…
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  id="ref-discard"
                  disabled={promoted}
                  onClick={() => inbox.setDiscarding(selected.id)}
                >
                  <Icon name="x" />
                  Discard
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}
