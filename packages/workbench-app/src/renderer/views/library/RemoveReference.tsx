import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, refusalOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import {
  type Act,
  confirmCopy,
  type Dependants,
  deletedNotice,
  excludedNotice,
  refusalText,
  restoredNotice,
} from "./library-remove";

/*
 * Taking something out (docs/design/mockups/remove-dialogs.js, ADR-0058): the notice that follows an exclusion and the
 * confirmation of the acts that cannot be undone, for references and for documents to review.
 */

/** The confirmation of Delete (a library reference) and of Discard (a waiting document). A refusal is shown inside it. */
export function ConfirmRemove({
  act,
  many = false,
  title,
  libraryName,
  hasPdf,
  excludedFrom,
  onConfirm,
  onCancel,
}: {
  act: Act;
  /** `title` says how many references they are. */
  many?: boolean;
  title: string;
  libraryName?: string;
  hasPdf?: boolean;
  excludedFrom?: string;
  /** Rejects with the server's refusal; the dialog stays open and says why. */
  onConfirm(): Promise<void>;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const copy = confirmCopy({
    act,
    many,
    ...(hasPdf === undefined ? {} : { hasPdf }),
    ...(excludedFrom === undefined ? {} : { excludedFrom }),
  });
  const run = async () => {
    setBusy(true);
    setRefusal(undefined);
    try {
      await onConfirm();
    } catch (failure) {
      setRefusal(refusalText(act, refusalOf(failure).code, messageOf(failure)));
      setBusy(false);
    }
  };
  return createPortal(
    <Modal
      title={copy.heading}
      alert
      className="rm-dialog"
      header={{
        icon: <Icon name="trash" size="lg" />,
        note:
          act === "discard" ? (
            <Trans>
              Discard <b>{title}</b>?
            </Trans>
          ) : (
            <Trans>
              Delete <b>{title}</b> from {libraryName}?
            </Trans>
          ),
      }}
      onCancel={onCancel}
    >
      {refusal !== undefined && (
        <div className="notice is-error rm-refusal" id="rm-refusal" role="alert">
          <Icon name="x-circle" />
          <p>{refusal}</p>
        </div>
      )}
      <dl className="rm-effects">
        <dt>{t`Goes`}</dt>
        <dd id="rm-goes">{copy.goes}</dd>
        <dt>{t`Stays`}</dt>
        <dd id="rm-stays">{copy.stays}</dd>
      </dl>
      <div className="dialog-actions">
        <button className="btn" type="button" id="rm-cancel" data-autofocus="" onClick={onCancel}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-danger"
          type="button"
          id="rm-confirm"
          disabled={busy}
          onClick={() => void run()}
        >
          <Icon name="trash" />
          {copy.confirm}
        </button>
      </div>
    </Modal>,
    document.body,
  );
}

type Notice = { readonly ref: string } & (
  | {
      readonly kind: "excluded";
      readonly id: string;
      readonly libraryId: string;
      readonly dependants: Dependants;
    }
  | { readonly kind: "deleted" }
  | { readonly kind: "restored" }
  | { readonly kind: "refused"; readonly text: string }
);

/**
 * Taking a reference out of its library: Exclude with its Undo, and Delete with its confirmation. It is asked by the rows
 * and the keys of the reference (useReferenceActions); `notice` says what came of it, for the reference it was done to.
 */
export function useRemoveReference(libraryName: (ref: string) => string) {
  const bridge = useBridge();
  const [deleting, setDeleting] = useState<string>();
  const [notice, setNotice] = useState<Notice>();
  const asked = useRequest(
    "library.source",
    deleting === undefined ? null : { qualifiedRef: deleting },
  );

  const refused = (ref: string, act: "exclude" | "restore", failure: unknown) =>
    setNotice({
      ref,
      kind: "refused",
      text: refusalText(act, refusalOf(failure).code, messageOf(failure)),
    });
  const exclude = async (ref: string) => {
    try {
      const { id, libraryId, dependants } = await bridge.request("library.source.exclude", {
        qualifiedRef: ref,
      });
      setNotice({ ref, kind: "excluded", id, libraryId, dependants });
    } catch (failure) {
      refused(ref, "exclude", failure);
    }
  };
  const undo = async (shown: Extract<Notice, { kind: "excluded" }>) => {
    try {
      await bridge.request("imports.promote", { id: shown.id, libraryId: shown.libraryId });
      setNotice({ ref: shown.ref, kind: "restored" });
    } catch (failure) {
      refused(shown.ref, "restore", failure);
    }
  };

  const noticeOf = (ref: string | undefined): ReactNode =>
    notice === undefined || notice.ref !== ref ? null : notice.kind === "excluded" ? (
      <ExcludedNotice shown={notice} onUndo={() => void undo(notice)} />
    ) : (
      <ActNotice tone={notice.kind === "refused" ? "error" : "done"}>
        {notice.kind === "refused"
          ? notice.text
          : notice.kind === "deleted"
            ? deletedNotice()
            : restoredNotice(libraryName(notice.ref))}
      </ActNotice>
    );

  const dialog: ReactNode =
    deleting === undefined ? null : (
      <ConfirmRemove
        act="delete"
        title={asked.data?.metadata.title ?? deleting}
        libraryName={libraryName(deleting)}
        onCancel={() => setDeleting(undefined)}
        onConfirm={async () => {
          await bridge.request("library.source.delete", { qualifiedRef: deleting, confirm: true });
          setNotice({ ref: deleting, kind: "deleted" });
          setDeleting(undefined);
        }}
      />
    );

  return {
    exclude: (ref: string) => void exclude(ref),
    remove: setDeleting,
    noticeOf,
    clear: () => setNotice(undefined),
    dialog,
  };
}

/** What the last action did, in one sentence, where it was asked (`.rm-notice`). */
export function ActNotice({
  tone = "done",
  children,
}: {
  tone?: "done" | "warn" | "error";
  children: ReactNode;
}) {
  return (
    <div
      className={`rm-notice${tone === "done" ? "" : ` is-${tone}`}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <Icon name={tone === "done" ? "check-circle" : tone === "warn" ? "alert" : "x-circle"} />
      <div className="rm-notice-text">
        <p>{children}</p>
      </div>
    </div>
  );
}

function ExcludedNotice({
  shown,
  onUndo,
}: {
  shown: Extract<Notice, { kind: "excluded" }>;
  onUndo(): void;
}) {
  const said = excludedNotice(shown.dependants);
  return (
    <div className={`rm-notice${said.lines.length > 0 ? " is-warn" : ""}`} role="status">
      <Icon name={said.lines.length > 0 ? "alert" : "check-circle"} />
      <div className="rm-notice-text">
        <p>{said.text}</p>
        {said.heading !== undefined && <p>{said.heading}</p>}
        {said.lines.length > 0 && (
          <ul className="rm-deps">
            {said.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </div>
      <button className="btn btn-sm rm-undo" type="button" onClick={onUndo}>
        <Trans>Undo</Trans>
      </button>
    </div>
  );
}
