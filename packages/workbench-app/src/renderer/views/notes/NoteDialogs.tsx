import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useId, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, type NoteUse, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { labelsOf, type NoteFields, NoteForm } from "./NoteForm";
import { UsedList } from "./NoteParts";
import { useTagSuggestions } from "./useTagSuggestions";

/**
 * A dialog about a note or a map (note-parts.js `dialog`). `act` runs what was asked: while it runs the buttons wait,
 * and what went wrong is said in the dialog, which stays open.
 */
export function AskDialog({
  title,
  children,
  action,
  danger = false,
  wide = false,
  ready = true,
  act,
  onClose,
}: {
  title: string;
  /** What is asked is shown beside where it is from. */
  wide?: boolean;
  children: ReactNode;
  /** The words of the button that does it; without them the dialog only says something, and closes. */
  action?: string;
  danger?: boolean;
  ready?: boolean;
  act?(): Promise<unknown>;
  onClose(): void;
}) {
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string>();
  const run = async () => {
    if (act === undefined || !ready || working) return;
    setWorking(true);
    try {
      await act();
      onClose();
    } catch (error) {
      setFailure(messageOf(error));
      setWorking(false);
    }
  };
  // Over the whole window, after everything else (note-parts.js puts it at the end of the body).
  return createPortal(
    <Modal title={title} className={`np-dialog${wide ? " is-wide" : ""}`} onCancel={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <div className="np-body">{children}</div>
        {failure !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {failure}
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn" type="button" disabled={working} onClick={onClose}>
            {action === undefined ? <Trans>Close</Trans> : <Trans>Cancel</Trans>}
          </button>
          {action !== undefined && (
            <button
              className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
              type="submit"
              disabled={working || !ready}
            >
              {action}
            </button>
          )}
        </div>
      </form>
    </Modal>,
    document.body,
  );
}

/** One line to write: the title of a note, the name of a map. */
export function NameDialog({
  title,
  label,
  action,
  initial = "",
  placeholder,
  note,
  save,
  onClose,
}: {
  title: string;
  label: string;
  action: string;
  initial?: string;
  placeholder?: string;
  note?: string | undefined;
  save(name: string): Promise<unknown>;
  onClose(): void;
}) {
  const id = useId();
  const [name, setName] = useState(initial);
  return (
    <AskDialog
      title={title}
      action={action}
      ready={name.trim() !== ""}
      act={() => save(name.trim())}
      onClose={onClose}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
        <input
          className="input"
          id={id}
          autoComplete="off"
          data-autofocus
          placeholder={placeholder}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {note !== undefined && <p className="dialog-note">{note}</p>}
    </AskDialog>
  );
}

/** Why a note cannot be deleted, with what rests on it. */
export function InUseDialog({
  title,
  uses,
  onClose,
}: {
  title: string;
  uses: readonly NoteUse[];
  onClose(): void;
}) {
  const { t } = useLingui();
  return (
    <AskDialog title={t`This note is in use`} onClose={onClose}>
      <p>
        <Trans>
          “{title}” cannot be deleted while something rests on it. Remove it there first.
        </Trans>
      </p>
      <UsedList uses={uses} />
    </AskDialog>
  );
}

/** Offers a tag of the person's own to the review queue of the keywords. */
export function OfferTagDialog({ tag, onClose }: { tag: string; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  return (
    <AskDialog
      title={t`Add “${tag}” to the vocabulary?`}
      action={t`Send to review`}
      act={() => bridge.request("notes.tags.offer", { label: tag })}
      onClose={onClose}
    >
      <p>
        <Trans>
          It goes to the review queue as a new keyword. If it is accepted there, every note with
          this tag follows it.
        </Trans>
      </p>
    </AskDialog>
  );
}

/** Who can read a note: this project, or every project that uses the library its source is of (ADR-0063). */
export function ShareNoteDialog({ path, onClose }: { path: string; onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { data, loading } = useRequest("notes.list", {});
  const [chosen, setChosen] = useState<boolean>();
  const sharing = data?.notes.find((note) => note.path === path)?.sharing;
  const shared = chosen ?? sharing?.state === "public";
  const library = sharing?.library ?? "";
  const closed = sharing?.state === "read_only";
  // It opens knowing where the note is: a choice made before would be taken for the one that is already so.
  if (loading && data === undefined) return null;
  return (
    <AskDialog
      title={t`Share this note`}
      action={t`Save`}
      ready={sharing !== undefined}
      act={() => bridge.request("notes.share", { path, public: shared })}
      onClose={onClose}
    >
      <div className="np-choices" role="radiogroup" aria-label={t`Who can read it`}>
        <label className="np-choice">
          <input
            type="radio"
            data-autofocus
            name="np-share"
            checked={!shared}
            onChange={() => setChosen(false)}
          />
          <span>
            <b>
              <Trans>Only this project</Trans>
            </b>
            <span className="meta">
              <Trans>The default for every note.</Trans>
            </span>
          </span>
        </label>
        <label className="np-choice">
          <input
            type="radio"
            name="np-share"
            checked={shared}
            disabled={closed || sharing === undefined}
            onChange={() => setChosen(true)}
          />
          <span>
            <b>
              <Trans>Everyone who uses the library “{library}”</Trans>
            </b>
            <span className="meta">
              {closed ? (
                <Trans>
                  This project can only read that library, so it cannot put notes in it.
                </Trans>
              ) : (
                <Trans>
                  Other projects can read and copy it. You stay its author, and you can take it
                  back.
                </Trans>
              )}
            </span>
          </span>
        </label>
      </div>
    </AskDialog>
  );
}

export function DeleteNoteDialog({
  title,
  remove,
  onClose,
}: {
  title: string;
  remove(): Promise<unknown>;
  onClose(): void;
}) {
  const { t } = useLingui();
  return (
    <AskDialog
      title={t`Delete this note?`}
      action={t`Delete`}
      danger
      act={remove}
      onClose={onClose}
    >
      <p>
        <Trans>“{title}” is not used anywhere. This cannot be undone.</Trans>
      </p>
    </AskDialog>
  );
}

export function RenameNoteDialog({
  path,
  title,
  uses,
  onClose,
}: {
  path: string;
  title: string;
  uses: number;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  return (
    <NameDialog
      title={t`Rename note`}
      label={t`Title`}
      action={t`Rename`}
      initial={title}
      note={
        uses === 0
          ? undefined
          : t`${plural(uses, { one: "The link to it will follow the new title.", other: "The # links to it will follow the new title." })}`
      }
      save={(name) => bridge.request("notes.rename", { path, title: name })}
      onClose={onClose}
    />
  );
}

/** The form that makes a note, in a dialog: a note of its own, with a title, or one that is already about something. */
export function MakeNoteDialog({
  heading,
  title,
  save,
  onClose,
}: {
  heading: string;
  /** The title it starts with; absent, the place gives the note its title. */
  title?: string;
  save(note: NoteFields, tags: string[]): Promise<unknown>;
  onClose(): void;
}) {
  const { t } = useLingui();
  const suggestions = useTagSuggestions();
  const [fields, setFields] = useState<NoteFields>({ title: title ?? "", text: "", tags: [] });
  const titled = title !== undefined;
  return (
    <AskDialog
      title={heading}
      action={t`Save note`}
      ready={(titled ? fields.title : fields.text).trim() !== ""}
      act={() => save(fields, labelsOf(fields))}
      onClose={onClose}
    >
      <NoteForm
        value={fields}
        suggestions={suggestions}
        onChange={setFields}
        withTitle={titled}
        withAbout={titled}
        autoFocus={titled ? "title" : "text"}
      />
    </AskDialog>
  );
}
