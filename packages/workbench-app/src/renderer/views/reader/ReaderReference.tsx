import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { goReference } from "../../route";
import { Icon } from "../../ui/Icon";
import { AddToLibrary, DiscardDialog, type ResultLine, ResultText } from "../library/AddToLibrary";
import { WhereItIs } from "../library/ImportsInbox";
import { fromOf, kindOf, promotedRef, whenOf } from "../library/library-import";
import type { DetailActions } from "../library/ReferenceDetail";
import { ReferenceBody } from "../library/ReferenceDock";
import { ReferenceEditor } from "../library/ReferenceEditor";
import type { InboxRow, Location } from "../library/types";
import { useReferenceActions } from "../library/useReferenceActions";
import { ClaimDetails } from "../notes/ClaimDetails";
import { closePdf } from "./openPdfs";
import type { OpenedPdf } from "./pdf";
import { inboxIdOf, type ReaderTarget } from "./target";

/** What is known of a document that waits for a library. */
function WaitingDocument({ row, path }: { row: InboxRow; path: readonly Location[] }) {
  const { t } = useLingui();
  const { fields } = row;
  return (
    <section className="ref-sec" id="doc-summary" aria-labelledby="doc-title">
      <div className="ref-kind">
        <span className="chip">
          <Icon name="file-text" />
          {kindOf(fields.entryType)}
        </span>
        <span className="st st-sm is-off">
          <Icon name="minus-circle" />
          <WhereItIs row={row} path={path} />
        </span>
      </div>
      <h2 className="ref-title" id="doc-title">
        {fields.title?.trim() || t`No title could be read`}
      </h2>
      <dl className="ref-dl is-wide">
        <dt>DOI</dt>
        <dd>
          <span className="id">{fields.doi || t`None in the file`}</span>
        </dd>
        <dt>
          <Trans>From</Trans>
        </dt>
        <dd>
          <span className="id">{fromOf(row)}</span>
        </dd>
        <dt>
          <Trans>Imported</Trans>
        </dt>
        <dd>
          <span className="meta">{whenOf(row.importedAt)}</span>
        </dd>
      </dl>
      {row.state === "waiting" && (
        <p className="note-caption">
          <Trans>Choose a library to keep it.</Trans>
        </p>
      )}
    </section>
  );
}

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
  const { t } = useLingui();
  const [line, setLine] = useState<ResultLine>();
  const promoted = row?.state === "promoted";
  const result =
    line !== undefined
      ? line
      : row?.promotedTo === undefined
        ? undefined
        : ({
            tone: "added",
            text: t`Added to ${path.find((entry) => entry.id === row.promotedTo?.libraryId)?.name ?? row.promotedTo.libraryId} as ${promotedRef(row.promotedTo.libraryId, row.promotedTo.sourceId)}. Recorded by you · ${whenOf(row.promotedTo.ts)}.`,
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
          <Trans>Edit metadata</Trans>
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
          <Trans>Add to library…</Trans>
        </button>
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          id="doc-discard"
          disabled={promoted}
          onClick={() => setDiscarding(true)}
        >
          <Icon name="x" />
          <Trans>Discard</Trans>
        </button>
      </>
    ),
    result: result !== undefined && <ResultText line={result} onOpen={goReference} />,
    dialogs: (target: ReaderTarget | undefined) =>
      row !== undefined && (
        <>
          {adding && (
            <AddToLibrary
              rows={[row]}
              path={path}
              onDone={(results) => {
                setLine(results[row.id]);
                setAdding(false);
                inbox.reload();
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

/**
 * The Details tab of the reader's dock (reader.html): the reference of this PDF; a claim opened from "Used in" takes its
 * place, with the way back. A PDF of the project that no library has says only what the file is.
 */
export function ReaderReference({
  target,
  pdf,
  name,
  ask,
}: {
  target: ReaderTarget | undefined;
  pdf: OpenedPdf | undefined;
  /** The short name of the PDF ("Okonkwo 2019"). */
  name: string;
  ask: DetailActions["ask"];
}) {
  const { t } = useLingui();
  const [claim, setClaim] = useState<string>();
  const key = JSON.stringify(target);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another PDF is another reference.
  useEffect(() => setClaim(undefined), [key]);
  const qualifiedRef = target !== undefined && "ref" in target ? target.ref : undefined;
  // The metadata editor is drawn in this tab, beside the PDF (reader.html): no dialog, so text can be copied from the PDF.
  const actions = useReferenceActions("inline");
  const waiting = useWaitingDocument(inboxIdOf(target));

  if (claim !== undefined)
    return (
      // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
      <div className="dock-scroll" id="claim-view" role="region" aria-label={t`Claim`} tabIndex={0}>
        <ClaimDetails id={claim} back={{ label: name, go: () => setClaim(undefined) }} />
      </div>
    );
  if (qualifiedRef !== undefined && actions.editor) return <>{actions.editor}</>;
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
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region */}
      <div
        className="dock-scroll ref-scroll"
        id="ref-view"
        role="region"
        aria-label={t`Reference`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
        tabIndex={0}
      >
        {qualifiedRef !== undefined ? (
          <ReferenceBody
            qualifiedRef={qualifiedRef}
            actions={actions}
            ask={ask}
            openClaim={setClaim}
            inReader
          />
        ) : waiting.row !== undefined ? (
          <WaitingDocument row={waiting.row} path={waiting.path} />
        ) : (
          <section className="ref-sec" aria-labelledby="ref-title">
            <h2 className="ref-title" id="ref-title">
              {pdf?.title || pdf?.name || name}
            </h2>
            {target !== undefined && "path" in target && <p className="ref-line">{target.path}</p>}
          </section>
        )}
      </div>
      {waiting.row !== undefined && (
        <div className="dock-foot is-document" id="ref-foot">
          {waiting.buttons}
          {waiting.result}
        </div>
      )}
      {actions.dialogs}
      {waiting.dialogs(target)}
    </>
  );
}
