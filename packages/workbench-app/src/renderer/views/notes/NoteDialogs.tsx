import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useId, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, type NoteUse, useBridge, useRequest } from "../../bridge/bridge";
import { AskDialog, NameDialog } from "../../ui/AskDialog";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { useTrash } from "../../ui/useTrash";
import { labelsOf, type NoteFields, NoteForm } from "./NoteForm";
import { UsedList } from "./NoteParts";
import { useTagSuggestions } from "./useTagSuggestions";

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
  file,
  remove,
  onClose,
}: {
  title: string;
  /** It is a file, which the trash can take; a mark on a page is not. */
  file: boolean;
  remove(how: { readonly forGood?: true }): Promise<unknown>;
  onClose(): void;
}) {
  const { t } = useLingui();
  const trash = useTrash();
  return (
    <AskDialog
      title={t`Delete this note?`}
      action={trash.action}
      danger
      act={() =>
        remove(trash.params).catch((failure: unknown) => {
          trash.failed(failure);
          throw failure;
        })
      }
      onClose={onClose}
    >
      <p>
        {file && trash.toTrash ? (
          <Trans>Nothing rests on “{title}”. It goes to the trash of this computer.</Trans>
        ) : (
          <Trans>Nothing rests on “{title}”. This cannot be undone.</Trans>
        )}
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
