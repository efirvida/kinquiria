import { type ReactNode, useCallback, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { useDismiss } from "../../ui/useDismiss";
import {
  type Act,
  confirmCopy,
  DELETED_NOTICE,
  type Dependants,
  excludedNotice,
  READ_ONLY_REMOVE_REASON,
  refusalText,
  restoredNotice,
} from "./library-remove";

/*
 * Remove… (docs/design/mockups/remove-dialogs.js): the menu button of a reference in a library, the notice that follows an
 * exclusion, and the confirmation of the acts that cannot be undone. One component for the Library dock, the reference modal
 * and the Documents to review dock and rows (ADR-0058).
 */

/** The confirmation of Delete (a library reference) and of Discard (a waiting document). A refusal is shown inside it. */
export function ConfirmRemove({
  act,
  title,
  libraryName,
  hasPdf,
  excludedFrom,
  onConfirm,
  onCancel,
}: {
  act: Act;
  title: string;
  libraryName?: string;
  hasPdf?: boolean;
  excludedFrom?: string;
  /** Rejects with the server's refusal; the dialog stays open and says why. */
  onConfirm(): Promise<void>;
  onCancel(): void;
}) {
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const copy = confirmCopy({
    act,
    title,
    ...(libraryName === undefined ? {} : { libraryName }),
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
  return (
    <Modal
      title={copy.heading}
      alert
      className="rm-dialog"
      header={{
        icon: <Icon name="trash" size="lg" />,
        note: (
          <>
            {copy.lead} <b>{copy.name}</b>
            {copy.tail}
          </>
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
        <dt>Goes</dt>
        <dd id="rm-goes">{copy.goes}</dd>
        <dt>Stays</dt>
        <dd id="rm-stays">{copy.stays}</dd>
      </dl>
      <div className="dialog-actions">
        <button className="btn" type="button" id="rm-cancel" data-autofocus="" onClick={onCancel}>
          Cancel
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
    </Modal>
  );
}

type Notice =
  | {
      readonly kind: "excluded";
      readonly id: string;
      readonly libraryId: string;
      readonly dependants: Dependants;
    }
  | { readonly kind: "deleted" }
  | { readonly kind: "restored" }
  | { readonly kind: "refused"; readonly text: string };

/** The Remove… button, its menu, and what follows: the notice (with Undo) and the Delete confirmation. */
export function useRemoveReference({
  qualifiedRef,
  title,
  libraryName,
  readOnly,
  menuId,
  noteId,
}: {
  qualifiedRef: string | undefined;
  title: string | undefined;
  libraryName: string | undefined;
  readOnly: boolean;
  menuId: string;
  /** The reason beside a read-only library's disabled button (the Edit metadata one). */
  noteId: string;
}) {
  const bridge = useBridge();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const anchor = useRef<HTMLSpanElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, anchor, close);

  const exclude = async () => {
    if (qualifiedRef === undefined) return;
    try {
      const result = await bridge.request("library.source.exclude", { qualifiedRef });
      setNotice({
        kind: "excluded",
        id: result.id,
        libraryId: result.libraryId,
        dependants: result.dependants,
      });
    } catch (failure) {
      setNotice({
        kind: "refused",
        text: refusalText("exclude", refusalOf(failure).code, messageOf(failure)),
      });
    }
  };
  const undo = async (shown: Extract<Notice, { kind: "excluded" }>) => {
    try {
      await bridge.request("imports.promote", { id: shown.id, libraryId: shown.libraryId });
      setNotice({ kind: "restored" });
    } catch (failure) {
      setNotice({
        kind: "refused",
        text: refusalText("restore", refusalOf(failure).code, messageOf(failure)),
      });
    }
  };

  const off = readOnly
    ? {
        disabled: true,
        "aria-disabled": true,
        "aria-describedby": noteId,
        title: READ_ONLY_REMOVE_REASON,
      }
    : qualifiedRef === undefined
      ? { disabled: true, "aria-disabled": true, title: "Select a reference to remove it" }
      : {};

  const menu: ReactNode = (
    <span className="menu-anchor rm-anchor" ref={anchor}>
      <button
        className="btn btn-sm"
        type="button"
        id={menuId}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={`${menuId}-menu`}
        {...off}
        onClick={() => setOpen(!open)}
      >
        Remove…
        <Icon name="chevron-down" size="sm" />
      </button>
      <div
        className="menu is-up"
        id={`${menuId}-menu`}
        role="menu"
        aria-label="Remove"
        hidden={!open}
      >
        <button
          className="menu-item"
          type="button"
          role="menuitem"
          title="Sends it back to Documents to review. You can add it again."
          onClick={() => {
            setOpen(false);
            void exclude();
          }}
        >
          <Icon name="inbox" />
          Exclude from library
        </button>
        <button
          className="menu-item"
          type="button"
          role="menuitem"
          aria-haspopup="dialog"
          title="Removes it and its PDF copy for good. Your notes stay."
          onClick={() => {
            setOpen(false);
            setDeleting(true);
          }}
        >
          <Icon name="trash" />
          Delete…
        </button>
      </div>
    </span>
  );

  const notes: ReactNode =
    notice === undefined ? null : notice.kind === "excluded" ? (
      <ExcludedNotice shown={notice} onUndo={() => void undo(notice)} />
    ) : notice.kind === "refused" ? (
      <div className="rm-notice is-error" role="alert">
        <Icon name="x-circle" />
        <div className="rm-notice-text">
          <p>{notice.text}</p>
        </div>
      </div>
    ) : (
      <div className="rm-notice" role="status">
        <Icon name="check-circle" />
        <div className="rm-notice-text">
          <p>
            {notice.kind === "deleted"
              ? DELETED_NOTICE
              : restoredNotice(libraryName ?? "the library")}
          </p>
        </div>
      </div>
    );

  const dialog: ReactNode =
    deleting && qualifiedRef !== undefined ? (
      <ConfirmRemove
        act="delete"
        title={title ?? qualifiedRef}
        {...(libraryName === undefined ? {} : { libraryName })}
        onCancel={() => setDeleting(false)}
        onConfirm={async () => {
          await bridge.request("library.source.delete", { qualifiedRef, confirm: true });
          setDeleting(false);
          setNotice({ kind: "deleted" });
        }}
      />
    ) : null;

  return { menu, notice: notes, dialog };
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
        Undo
      </button>
    </div>
  );
}
