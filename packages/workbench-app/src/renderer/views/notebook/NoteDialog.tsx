import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { clock } from "./when";

/** What a note is made from: a cell, or one output of a cell. */
export type NoteSubject =
  | { kind: "cell" }
  | { kind: "output"; output: number; what: "figure" | "table" | "output" };

/**
 * Making a note from a cell or an output (notebook.html#note): its title, the person's words and its tags (from the vocabulary and the
 * notes already made). The note is a Markdown file in `notes/` that says which notebook, cell and run it came from; a figure or a table
 * is kept with it. Making it is not a claim and adds nothing to the ledger. A note about nothing in particular is made in Notes.
 */
export function NoteDialog({
  notebook,
  cellIndex,
  ranAt,
  subject,
  keep,
  onCancel,
  onMade,
}: {
  notebook: string;
  cellIndex: number;
  /** When the cell ran (ISO), if it is known. */
  ranAt: string | undefined;
  subject: NoteSubject;
  /** Keeps the figure or the table, or finds it kept already: the name of the kept file. */
  keep(output: number): Promise<string | undefined>;
  onCancel(): void;
  onMade(made: { title: string; path: string }): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const id = useId();
  const name = notebook.replace(/^.*\//, "").replace(/\.ipynb$/i, "");
  const number = cellIndex + 1;
  const [title, setTitle] = useState(() =>
    subject.kind === "cell" || subject.what === "output"
      ? t`${name}, cell ${number}`
      : subject.what === "figure"
        ? t`${name}, figure of cell ${number}`
        : t`${name}, table of cell ${number}`,
  );
  const [text, setText] = useState("");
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
      const artifact =
        subject.kind === "output" && subject.what !== "output"
          ? await keep(subject.output)
          : undefined;
      const made = await bridge.request("references.create", {
        from: "notebook",
        title,
        text,
        tags: typing.trim() === "" ? tags : [...tags, typing.trim()],
        anchor: {
          notebook,
          cellIndex,
          ...(subject.kind === "output"
            ? { output: subject.output, ...(artifact === undefined ? {} : { artifact }) }
            : {}),
        },
      });
      onMade({ title: title.trim(), path: made.path });
    } catch (error) {
      setFailure(messageOf(error));
      setWorking(false);
    }
  };

  const place = cellIndex + 1;
  const at = ranAt === undefined ? undefined : clock(new Date(ranAt));
  return (
    <Modal title={t`New note`} className="an-dialog" onCancel={onCancel}>
      <p className="dialog-note">
        {subject.kind === "cell"
          ? at === undefined
            ? t`About cell ${place}.`
            : t`About cell ${place}, run at ${at}.`
          : subject.what === "output"
            ? t`About the output of cell ${place}.`
            : subject.what === "figure"
              ? at === undefined
                ? t`About the figure of cell ${place}. The figure is kept with it.`
                : t`About the figure of cell ${place}, run at ${at}. The figure is kept with it.`
              : at === undefined
                ? t`About the table of cell ${place}. The table is kept with it.`
                : t`About the table of cell ${place}, run at ${at}. The table is kept with it.`}
      </p>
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
