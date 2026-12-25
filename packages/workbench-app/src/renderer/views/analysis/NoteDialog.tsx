import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { messageOf, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";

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
  const id = useId();
  const [title, setTitle] = useState(suggested);
  const [text, setText] = useState(begun);
  const [tags, setTags] = useState<string[]>([]);
  const [typing, setTyping] = useState("");
  const [failure, setFailure] = useState<string>();
  const [working, setWorking] = useState(false);
  const suggestions = useRequest("notes.tagSuggestions", {});
  const offered = [...(suggestions.data?.used ?? []), ...(suggestions.data?.keywords ?? [])]
    .map((item) => item.label)
    .filter((label, at, all) => all.indexOf(label) === at && !tags.includes(label));

  const addTag = (raw: string) => {
    const label = raw.trim();
    if (label !== "" && !tags.includes(label)) setTags([...tags, label]);
    setTyping("");
  };
  const create = async () => {
    setWorking(true);
    setFailure(undefined);
    try {
      const made = await write({
        title,
        text,
        tags: typing.trim() === "" ? tags : [...tags, typing.trim()],
      });
      onMade({ title: title.trim(), path: made.path });
    } catch (error) {
      setFailure(messageOf(error));
      setWorking(false);
    }
  };

  return (
    <Modal title={t`New note`} className="an-dialog" onCancel={onCancel}>
      <p className="dialog-note">{about}</p>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-name`}>
          <Trans>Title</Trans>
        </label>
        <input
          className="input"
          id={`${id}-name`}
          data-autofocus
          value={title}
          disabled={working}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-text`}>
          <Trans>Note</Trans>
        </label>
        <textarea
          className="textarea"
          id={`${id}-text`}
          rows={4}
          value={text}
          disabled={working}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-tag`}>
          <Trans>Tags</Trans>
        </label>
        <div className="tag-edit">
          {tags.map((tag) => (
            <span className="tag tag-solid" key={tag}>
              {tag}
              <button
                className="tag-x"
                type="button"
                aria-label={t`Remove tag ${tag}`}
                disabled={working}
                onClick={() => setTags(tags.filter((other) => other !== tag))}
              >
                <Icon name="x" size="sm" />
              </button>
            </span>
          ))}
          <input
            className="tag-input"
            id={`${id}-tag`}
            placeholder={t`Add a tag`}
            list={`${id}-tags`}
            autoComplete="off"
            value={typing}
            disabled={working}
            onChange={(event) => setTyping(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                addTag(typing);
              }
            }}
          />
          <datalist id={`${id}-tags`}>
            {offered.slice(0, 40).map((label) => (
              <option key={label} value={label} />
            ))}
          </datalist>
        </div>
      </div>
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" disabled={working} onClick={onCancel}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={working || title.trim() === ""}
          onClick={() => void create()}
        >
          <Trans>Create note</Trans>
        </button>
      </div>
    </Modal>
  );
}
