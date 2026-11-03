import type { Placement } from "@kinquiria/library/annotations";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { goReference } from "../../route";
import { Icon, type IconName } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import {
  AddToLibrary,
  DiscardDialog,
  InboxSummary,
  type ResultLine,
  ResultText,
} from "../library/ImportsInbox";
import { promotedRef, whenOf } from "../library/library-import";
import { ReferenceBody, useEditMetadata, useRemoveReferenceOf } from "../library/ReferenceDock";
import { ReferenceEditor } from "../library/ReferenceEditor";
import type { Location } from "../library/types";
import { excerpt, pageLabel } from "./anchor";
import { ColourDot, colourOf } from "./HighlightColours";
import { closePdf } from "./openPdfs";
import type { OpenedPdf } from "./pdf";
import { inboxIdOf, type ReaderTarget } from "./target";
import type { Annotation } from "./types";

/**
 * The waiting document the reader's path `inbox:<id>` names (Documents to review): its row, and what the foot of the Reference tab
 * does with it: Edit metadata (inline), Add to library… and Discard, with the result of an add in words under them.
 */
function useWaitingDocument(id: string | undefined) {
  const inbox = useRequest("imports.list", id === undefined ? null : {});
  useEvent("library.changed", inbox.reload);
  const libraries = useRequest("library.libraries", id === undefined ? null : {});
  const path = useMemo<readonly Location[]>(() => libraries.data?.path ?? [], [libraries.data]);
  const row =
    id === undefined ? undefined : inbox.data?.documents.find((document) => document.id === id);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [line, setLine] = useState<ResultLine>();
  const promoted = row?.state === "promoted";
  const result =
    line !== undefined
      ? line
      : row?.promotedTo === undefined
        ? undefined
        : ({
            tone: "added",
            text: `Added to ${path.find((entry) => entry.id === row.promotedTo?.libraryId)?.name ?? row.promotedTo.libraryId} as ${promotedRef(row.promotedTo.libraryId, row.promotedTo.sourceId)}. Recorded by you · ${whenOf(row.promotedTo.ts)}.`,
          } satisfies ResultLine);
  return {
    row,
    path,
    editing,
    setEditing,
    setDiscarding,
    reload: inbox.reload,
    buttons: (
      <>
        <button
          className="btn btn-sm"
          type="button"
          id="ref-edit"
          disabled={promoted}
          onClick={() => setEditing(true)}
        >
          <Icon name="pencil" />
          Edit metadata
        </button>
        <button
          className="btn btn-sm btn-primary"
          type="button"
          id="doc-add"
          aria-haspopup="dialog"
          disabled={promoted}
          onClick={() => setAdding(true)}
        >
          <Icon name="library" />
          Add to library…
        </button>
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          id="doc-discard"
          disabled={promoted}
          onClick={() => setDiscarding(true)}
        >
          <Icon name="x" />
          Discard
        </button>
      </>
    ),
    result: result !== undefined && <ResultText line={result} onOpen={goReference} />,
    dialogs: (target: ReaderTarget | undefined) =>
      row !== undefined && (
        <>
          {adding && (
            <AddToLibrary
              row={row}
              path={path}
              onAdded={(added) => {
                setLine(added);
                setAdding(false);
                inbox.reload();
              }}
              onRefused={(refused) => {
                setLine(refused);
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          )}
          {discarding && (
            <DiscardDialog
              row={row}
              path={path}
              onCancel={() => setDiscarding(false)}
              onDiscarded={() => {
                setDiscarding(false);
                inbox.reload();
                // The stored PDF copy is gone with the document: the tab closes, as the Library tabs do.
                if (target !== undefined) closePdf(target);
              }}
            />
          )}
        </>
      ),
  };
}

/** The Reference tab of the reader's dock (reader.html): the reference alone; the PDF's outline and notes have their own tab. */
export function ReaderReference({
  target,
  pdf,
}: {
  target: ReaderTarget | undefined;
  pdf: OpenedPdf | undefined;
}) {
  const detail = useRequest(
    "library.source",
    target !== undefined && "ref" in target ? { qualifiedRef: target.ref } : null,
  );
  const meta = detail.data?.metadata;
  const title = meta?.title || pdf?.title || pdf?.name || "PDF";
  const line =
    meta === undefined
      ? target !== undefined && "path" in target
        ? target.path
        : ""
      : [
          meta.authors.join(", "),
          meta.venue,
          meta.year === undefined ? undefined : String(meta.year),
        ]
          .filter(Boolean)
          .join(" · ");

  const qualifiedRef = target !== undefined && "ref" in target ? target.ref : undefined;
  // The metadata editor is drawn in this tab, beside the PDF (reader.html): no dialog, so text can be copied from the PDF.
  const edit = useEditMetadata(qualifiedRef, "inline");
  const remove = useRemoveReferenceOf(qualifiedRef, edit, "ref-remove", "edit-readonly-note");
  const waiting = useWaitingDocument(inboxIdOf(target));

  if (qualifiedRef !== undefined && edit.editing) return <>{edit.editor}</>;
  if (waiting.row !== undefined && waiting.editing)
    return (
      <>
        <ReferenceEditor
          row={waiting.row}
          layout="inline"
          onSaved={() => {
            waiting.setEditing(false);
            waiting.reload();
          }}
          onCancel={() => waiting.setEditing(false)}
          onDiscard={() => {
            waiting.setEditing(false);
            waiting.setDiscarding(true);
          }}
        />
        {waiting.dialogs(target)}
      </>
    );

  return (
    <>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
      <div className="dock-scroll ref-scroll rd-reference" tabIndex={0}>
        {qualifiedRef !== undefined ? (
          <ReferenceBody qualifiedRef={qualifiedRef} />
        ) : waiting.row !== undefined ? (
          <InboxSummary row={waiting.row} path={waiting.path} />
        ) : (
          <div className="rd-ref">
            <h3 className="rd-ref-title">{title}</h3>
            {line !== "" && <p className="meta">{line}</p>}
            <div className="rd-ref-chips">
              <span className="chip">
                <Icon name="file-text" />
                {pdf === undefined
                  ? "Full text"
                  : `Full text · ${pdf.pages} ${pdf.pages === 1 ? "page" : "pages"}`}
              </span>
            </div>
          </div>
        )}
      </div>
      <div className={`dock-foot${waiting.row === undefined ? "" : " is-document"}`}>
        {remove.notice}
        {waiting.row === undefined
          ? edit.button("ref-edit", "edit-readonly-note")
          : waiting.buttons}
        {waiting.row === undefined && remove.menu}
        <button
          className="btn btn-ghost btn-ask"
          type="button"
          {...unavailable("Reference-context agent sessions have no server method")}
        >
          <Icon name="sparkle" />
          Ask the agent about this
        </button>
        {edit.note("edit-readonly-note")}
        {waiting.result}
      </div>
      {remove.dialog}
      {waiting.dialogs(target)}
    </>
  );
}
