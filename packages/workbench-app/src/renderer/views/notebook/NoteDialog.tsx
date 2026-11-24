import { useId, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { slug } from "./noteslug";

/** What a note is made from: a cell, or one output of a cell. */
export type NoteSubject =
  | { kind: "cell" }
  | { kind: "output"; output: number; what: "figure" | "table" | "output"; artifact?: string };

/**
 * Making a note from a cell or an output (notebook-note-artifact.html): its title, the person's words, its tags
 * (from the vocabulary and the notes already made) and where it lives. The note is a Markdown file in `notes/` that
 * says which notebook, cell and run it came from; making it is not a claim and adds nothing to the ledger.
 */
export function NoteDialog({
  notebook,
  cellIndex,
  run,
  subject,
  project,
  onCancel,
  onMade,
}: {
  notebook: string;
  cellIndex: number;
  /** The run count of the cell, when it has run. */
  run: number | null;
  subject: NoteSubject;
  project: string | undefined;
  onCancel(): void;
  onMade(made: { title: string; path: string }): void;
}) {
  const bridge = useBridge();
  const id = useId();
  const name = notebook.replace(/^.*\//, "").replace(/\.ipynb$/i, "");
  const thing = subject.kind === "cell" ? "cell" : subject.what;
  const [title, setTitle] = useState(
    subject.kind === "cell"
      ? `${name}, cell ${cellIndex + 1}`
      : `${name}, cell ${cellIndex + 1} ${subject.what}`,
  );
  const [text, setText] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [typing, setTyping] = useState("");
  const [where, setWhere] = useState<"cell" | "free">("cell");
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
      const made = await bridge.request("references.create", {
        from: "notebook",
        title,
        text,
        tags: typing.trim() === "" ? tags : [...tags, typing.trim()],
        ...(where === "free"
          ? {}
          : {
              anchor: {
                notebook,
                cellIndex,
                ...(subject.kind === "output"
                  ? {
                      output: subject.output,
                      ...(subject.artifact === undefined ? {} : { artifact: subject.artifact }),
                    }
                  : {}),
              },
            }),
      });
      onMade({ title: title.trim(), path: made.path });
    } catch (error) {
      setFailure(messageOf(error));
      setWorking(false);
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the dialog as a section with role="group"
    <section className="dialog is-inline" role="group" aria-labelledby={`${id}-title`}>
      <div className="dialog-head">
        <Icon name="pencil" size="lg" />
        <div>
          <h3 className="dialog-title" id={`${id}-title`}>
            Make a note from this {thing}
          </h3>
          <p className="dialog-note">
            {subject.kind === "cell"
              ? "The cell’s source becomes a code block of a new note in "
              : `The ${thing} becomes part of a new note in `}
            Notes{project === undefined ? "" : ` · ${project}`}, saved as{" "}
            <code>notes/{slug(title, "note")}.md</code>. Edit it freely.
          </p>
        </div>
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-name`}>
          Title
        </label>
        <input
          className="input"
          id={`${id}-name`}
          value={title}
          disabled={working}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-text`}>
          Note
        </label>
        <textarea
          className="textarea"
          id={`${id}-text`}
          rows={3}
          value={text}
          disabled={working}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-tag`}>
          Tags
        </label>
        <div className="tag-edit">
          {tags.map((tag) => (
            <span className="tag tag-solid" key={tag}>
              {tag}
              <button
                className="tag-x"
                type="button"
                aria-label={`Remove tag ${tag}`}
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
            placeholder="Add a tag"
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
        <p className="field-help">Tags come from your vocabulary and your notes.</p>
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-where`}>
          Where it lives
        </label>
        <select
          className="select"
          id={`${id}-where`}
          value={where}
          disabled={working}
          onChange={(event) => setWhere(event.target.value as "cell" | "free")}
        >
          <option value="cell">
            {`On a notebook cell · ${name} · cell ${cellIndex + 1}${run === null ? "" : ` · Run ${run}`}`}
          </option>
          <option value="free">Free note</option>
        </select>
      </div>
      <p className="dialog-note">
        The note records the notebook, the cell and the run. Making it is not a claim: nothing is
        added to the ledger.
      </p>
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" disabled={working} onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={working || title.trim() === ""}
          onClick={() => void create()}
        >
          Create note
        </button>
      </div>
    </section>
  );
}
