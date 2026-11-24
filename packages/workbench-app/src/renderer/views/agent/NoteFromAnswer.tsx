import { useId, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { anchorPassage, type NoteDraft } from "./answer-notes";

/** A note made, for the line that says so. */
export interface MadeNote {
  title: string;
  path: string;
  /** The same text of the same answer already had this note (ADR-0029 decision 8). */
  existing: boolean;
}

/**
 * Making a note from text of a grounded answer (agent.html, "Make a note from the selected text"): the title, the
 * words (the selection, its citations as plain text), tags from the vocabulary, and where the note lives. Making a
 * note is a person's act, so it is a dialog the person fills, never a proposal. The note records that the agent
 * wrote the text and in which session (ADR-0063 origin); it is not a claim and adds nothing to the ledger.
 */
export function NoteFromAnswer({
  sessionId,
  draft,
  notes,
  onCancel,
  onMade,
}: {
  sessionId: string;
  draft: NoteDraft;
  /** "Notes · Blade fatigue study": the project's notes space, as the scope names it. */
  notes: string;
  onCancel(): void;
  onMade(made: MadeNote): void;
}) {
  const bridge = useBridge();
  const id = useId();
  const passage = anchorPassage(draft);
  const [title, setTitle] = useState(draft.title);
  const [text, setText] = useState(draft.text);
  const [tags, setTags] = useState<string[]>([]);
  const [typing, setTyping] = useState("");
  const [where, setWhere] = useState<"passage" | "free">(
    passage === undefined ? "free" : "passage",
  );
  const [failure, setFailure] = useState<string>();
  const [working, setWorking] = useState(false);
  const suggestions = useRequest("notes.tagSuggestions", {});
  const vocabulary = new Set([
    ...(suggestions.data?.keywords ?? []).map((item) => item.label),
    ...(suggestions.data?.themes ?? []).map((item) => item.label),
  ]);
  const offered = [...(suggestions.data?.keywords ?? []), ...(suggestions.data?.used ?? [])]
    .map((item) => item.label)
    .filter((label, at, all) => all.indexOf(label) === at && !tags.includes(label));

  const addTag = (raw: string) => {
    const label = raw.trim();
    if (label !== "" && !tags.includes(label)) setTags([...tags, label]);
    setTyping("");
  };
  /** A selection on the answer with no single passage keeps its anchor on the answer; "Free note" on a passage writes a free one. */
  const type =
    where === "passage" && passage !== undefined
      ? "source-passage"
      : passage === undefined && draft.quote !== undefined
        ? "answer"
        : "note";
  const create = async () => {
    setWorking(true);
    setFailure(undefined);
    try {
      const made = await bridge.request("references.create", {
        from: "answer",
        sessionId,
        messageId: draft.messageId,
        type,
        title,
        text,
        tags: typing.trim() === "" ? tags : [...tags, typing.trim()],
        ...(type === "source-passage" && passage !== undefined ? { citation: passage.n } : {}),
        ...(type === "answer" && draft.quote !== undefined ? { quote: draft.quote } : {}),
      });
      onMade({ title: made.title, path: made.path, existing: made.existing });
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
            Make a note from the selected text
          </h3>
          <p className="dialog-note">
            The selection becomes the text of a new note in {notes}. Edit it freely; the citation
            stays a link to its passage.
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
            <span
              className={vocabulary.has(tag) ? "tag tag-solid" : "tag"}
              key={tag}
              {...(vocabulary.has(tag) ? { title: `Vocabulary: '${tag}'` } : {})}
            >
              <Icon name="tag" />
              {tag}
              <button
                className="tag-x"
                type="button"
                aria-label={`Remove tag ${tag}`}
                disabled={working}
                onClick={() => setTags(tags.filter((other) => other !== tag))}
              >
                <Icon name="x" />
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
        <p className="field-help">
          Tags come from your vocabulary. A dashed tag is suggested; creating the note confirms it.
        </p>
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
          onChange={(event) => setWhere(event.target.value as "passage" | "free")}
        >
          {passage !== undefined && (
            <option value="passage">{`On a source passage · ${passage.label}`}</option>
          )}
          <option value="free">Free note</option>
        </select>
      </div>
      <p className="dialog-note">
        The note records that the agent wrote the text and in which session. Making it is not a
        claim: nothing is added to the ledger.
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
          <Icon name="check" />
          Create note
        </button>
      </div>
    </section>
  );
}
