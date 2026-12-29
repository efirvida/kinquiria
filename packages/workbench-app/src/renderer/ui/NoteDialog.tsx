import { useLingui } from "@lingui/react/macro";
import { Modal } from "./Modal";
import { NoteEnd, NoteFields, useNoteWords } from "./NoteFields";

/**
 * Making a note from a cell, an output or a plot (analysis.html#note, notebook.html#note): its title, the person's words and its tags (from
 * the vocabulary and the notes already made). The note is a Markdown file in `notes/` that says where it came from; a figure or a table is
 * kept with it. Making it is not a claim and adds nothing to the ledger. A note about nothing in particular is made in Notes.
 */
export function NoteDialog({
  suggested,
  text: begun = "",
  about,
  create: write,
  onCancel,
  onMade,
}: {
  /** The title it starts with. */
  suggested: string;
  /** The words it starts with. */
  text?: string;
  /** What it is about, in words. */
  about: string;
  /** Writes the note and answers with its path. */
  create(note: { title: string; text: string; tags: string[] }): Promise<{ path: string }>;
  onCancel(): void;
  onMade(made: { title: string; path: string }): void;
}) {
  const { t } = useLingui();
  const words = useNoteWords({ title: suggested, text: begun });
  const create = () =>
    words.make(async (note) => {
      const { path } = await write(note);
      onMade({ title: note.title.trim(), path });
    });

  return (
    <Modal title={t`New note`} className="an-dialog" onCancel={onCancel}>
      <p className="dialog-note">{about}</p>
      <NoteFields words={words} rows={4} />
      <NoteEnd
        words={words}
        make={t`Create note`}
        onCancel={onCancel}
        onMake={() => void create()}
      />
    </Modal>
  );
}
