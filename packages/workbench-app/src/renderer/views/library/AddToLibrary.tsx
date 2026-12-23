import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, useBridge } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { documentTitle, duplicateOf, promotedRef } from "./library-import";
import { inboxReaderTarget } from "./library-remove";
import { ConfirmRemove } from "./RemoveReference";
import { type InboxRow, isReadOnly, isWritable, type Location, nameOf } from "./types";

/** What an edit, an add or a refusal said about a document. */
export interface ResultLine {
  readonly tone: "saved" | "added" | "refused";
  readonly text: string;
  /** A record a library already holds, which a refusal links to. */
  readonly ref?: string;
}

/** A result line, with a link to the reference a refusal names. */
export function ResultText({ line, onOpen }: { line: ResultLine; onOpen(ref: string): void }) {
  const icon = { refused: "x-circle", added: "check-circle", saved: "check" } as const;
  const { ref } = line;
  return (
    <p className="inbox-result" role="status">
      <Icon name={icon[line.tone]} />
      <span>
        {line.text}
        {ref !== undefined && (
          <>
            {" "}
            <a
              href={HREF.library}
              onClick={(event) => {
                event.preventDefault();
                onOpen(ref);
              }}
            >
              <Trans>Open that reference</Trans>
            </a>
          </>
        )}
      </span>
    </p>
  );
}

/** The name of a library of the project, or its id when the project does not have it. */
export const libraryNameIn = (path: readonly Location[]) => (id: string) => {
  const location = path.find((entry) => entry.id === id);
  return location === undefined ? id : nameOf(location);
};

/** The library a waiting document was taken out of; one that went back in is no longer excluded. */
export const exclusionOf = (row: InboxRow) =>
  row.state === "waiting" ? row.excludedFrom : undefined;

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
  const from = exclusionOf(row)?.libraryId;
  return (
    <ConfirmRemove
      act="discard"
      title={title}
      hasPdf={inboxReaderTarget(row) !== undefined}
      {...(from === undefined ? {} : { excludedFrom: libraryNameIn(path)(from) })}
      onCancel={onCancel}
      onConfirm={async () => {
        await bridge.request("imports.discard", { id: row.id });
        onDiscarded(title);
      }}
    />
  );
}

/**
 * Add to a library: a person's choice, one library, for one document or for all the ready ones. A read-only or missing
 * library is drawn disabled, with the reason. What came of each document is told apart, since one can be refused.
 */
export function AddToLibrary({
  rows,
  path,
  onDone,
  onCancel,
}: {
  rows: readonly InboxRow[];
  path: readonly Location[];
  onDone(results: Readonly<Record<string, ResultLine>>): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [first] = rows;
  // A document excluded from a library is added back there by default: the same reference returns.
  const back = rows.length === 1 && first !== undefined ? exclusionOf(first)?.libraryId : undefined;
  const [picked, setPicked] = useState<string | undefined>(
    path.some((location) => location.id === back && isWritable(location)) ? back : undefined,
  );
  const [busy, setBusy] = useState(false);
  const nameIn = libraryNameIn(path);

  const add = async (libraryId: string) => {
    setBusy(true);
    const name = nameIn(libraryId);
    const results: Record<string, ResultLine> = {};
    for (const { id } of rows)
      try {
        await bridge.request("imports.promote", { id, libraryId });
        results[id] = { tone: "added", text: t`Added to ${name}.` };
      } catch (failure) {
        const message = messageOf(failure);
        const held = duplicateOf(message);
        const holder = held === undefined ? "" : nameIn(held.libraryId);
        results[id] =
          held === undefined
            ? { tone: "refused", text: t`Not added: ${message}` }
            : {
                tone: "refused",
                text: t`Not added: it is already in ${holder}.`,
                ref: promotedRef(held.libraryId, held.sourceId),
              };
      }
    onDone(results);
  };

  const count = rows.length;
  const title = first === undefined ? "" : documentTitle(first);
  return createPortal(
    <Modal
      id="add-lib"
      title={t`Add to a library`}
      header={{
        icon: <Icon name="library" size="lg" />,
        note:
          count === 1 ? (
            <Trans>
              Add <b>{title}</b>? It becomes one reference in the library you choose.
            </Trans>
          ) : (
            <Trans>
              Add <b>{count} documents</b>? Each becomes one reference in the library you choose.
              The ones to confirm stay here.
            </Trans>
          ),
      }}
      onCancel={onCancel}
    >
      <p className="dialog-note" id="al-targets-label">
        <Trans>Library</Trans>
      </p>
      <div className="choices" role="radiogroup" aria-labelledby="al-targets-label">
        {path.map((location) => (
          <label className="choice" key={location.id}>
            <input
              type="radio"
              name="al-target"
              value={location.id}
              disabled={!isWritable(location) || busy}
              checked={picked === location.id}
              data-autofocus={location === path.find(isWritable) ? "" : undefined}
              onChange={() => setPicked(location.id)}
            />
            <span>
              <b>{nameOf(location)}</b>
              {isReadOnly(location) ? (
                <span className="meta">{t`Read-only: nothing can be added to it.`}</span>
              ) : (
                location.status !== "ok" && <span className="meta">{t`Folder not found`}</span>
              )}
            </span>
          </label>
        ))}
      </div>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onCancel}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          aria-busy={busy}
          disabled={picked === undefined || busy}
          onClick={() => picked !== undefined && void add(picked)}
        >
          <Icon name="library" />
          <Trans>Add to library</Trans>
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
