import { Trans, useLingui } from "@lingui/react/macro";
import { type RefObject, useId, useState } from "react";
import { messageOf, useRequest } from "../bridge/bridge";
import { Failure } from "./Failure";
import { Icon } from "./Icon";

/** The words of a note that is being made: what every form that makes one shares. */
export function useNoteWords(begun: { title: string; text: string }) {
  const [title, setTitle] = useState(begun.title);
  const [text, setText] = useState(begun.text);
  const [tags, setTags] = useState<readonly string[]>([]);
  const [typing, setTyping] = useState("");
  const [failure, setFailure] = useState<string>();
  const [working, setWorking] = useState(false);
  const typed = typing.trim();
  return {
    title,
    setTitle,
    text,
    setText,
    tags,
    addTag(raw: string) {
      const label = raw.trim();
      if (label !== "" && !tags.includes(label)) setTags([...tags, label]);
      setTyping("");
    },
    removeTag: (tag: string) => setTags(tags.filter((other) => other !== tag)),
    typing,
    setTyping,
    failure,
    working,
    /** Writes the note with these words, and stays with the reason if it cannot. A tag half typed is a tag. */
    async make(write: (note: { title: string; text: string; tags: string[] }) => Promise<void>) {
      setWorking(true);
      setFailure(undefined);
      try {
        await write({
          title,
          text,
          tags: typed === "" || tags.includes(typed) ? [...tags] : [...tags, typed],
        });
      } catch (error) {
        setFailure(messageOf(error));
        setWorking(false);
      }
    },
  };
}
export type NoteWords = ReturnType<typeof useNoteWords>;

/** Words of the vocabulary that the text says: they are suggestions until the person takes them (ADR-0029). */
export interface ProposedTags {
  readonly tags: readonly string[];
  refuse(tag: string): void;
}

/** The title, the words and the tags of a note, in the form that makes it. */
export function NoteFields({
  words,
  rows,
  titleRef,
  known,
  proposed,
}: {
  words: NoteWords;
  rows: number;
  titleRef?: RefObject<HTMLInputElement | null>;
  /** The words of the vocabulary, when they are drawn apart from the others. */
  known?: ReadonlySet<string>;
  proposed?: ProposedTags;
}) {
  const { t } = useLingui();
  const id = useId();
  const { tags, typing, working } = words;
  const suggestions = useRequest("notes.tagSuggestions", {});
  const offered = [
    ...new Set(
      [...(suggestions.data?.used ?? []), ...(suggestions.data?.keywords ?? [])].map(
        ({ label }) => label,
      ),
    ),
  ].filter((label) => !tags.includes(label));

  return (
    <>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-name`}>
          <Trans>Title</Trans>
        </label>
        <input
          className="input"
          id={`${id}-name`}
          ref={titleRef}
          data-autofocus
          value={words.title}
          disabled={working}
          onChange={(event) => words.setTitle(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-text`}>
          <Trans>Note</Trans>
        </label>
        <textarea
          className="textarea"
          id={`${id}-text`}
          rows={rows}
          value={words.text}
          disabled={working}
          onChange={(event) => words.setText(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-tag`}>
          <Trans>Tags</Trans>
        </label>
        <div className="tag-edit">
          {tags.map((tag) => (
            <span
              className={known === undefined || known.has(tag) ? "tag tag-solid" : "tag"}
              key={tag}
            >
              {tag}
              <RemoveTag tag={tag} disabled={working} onClick={() => words.removeTag(tag)} />
            </span>
          ))}
          {proposed?.tags.map((tag) => (
            <span className="tag tag-proposed" title={t`Suggested from the text`} key={tag}>
              <Icon name="sparkle" />
              <button
                className="tag-take"
                type="button"
                aria-label={t`Add tag ${tag}`}
                disabled={working}
                onClick={() => words.addTag(tag)}
              >
                {tag}
              </button>
              <RemoveTag tag={tag} disabled={working} onClick={() => proposed.refuse(tag)} />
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
            onChange={(event) => words.setTyping(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                words.addTag(typing);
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
    </>
  );
}

function RemoveTag({
  tag,
  disabled,
  onClick,
}: {
  tag: string;
  disabled: boolean;
  onClick(): void;
}) {
  const { t } = useLingui();
  return (
    <button
      className="tag-x"
      type="button"
      aria-label={t`Remove tag ${tag}`}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name="x" />
    </button>
  );
}

/** Why it could not be made, and the two buttons that end the form. */
export function NoteEnd({
  words,
  make,
  onCancel,
  onMake,
}: {
  words: Pick<NoteWords, "title" | "failure" | "working">;
  /** The words of the button that makes it. */
  make: string;
  onCancel(): void;
  onMake(): void;
}) {
  const { title, failure, working } = words;
  return (
    <>
      {failure !== undefined && <Failure>{failure}</Failure>}
      <div className="dialog-actions">
        <button className="btn" type="button" disabled={working} onClick={onCancel}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={working || title.trim() === ""}
          onClick={onMake}
        >
          {make}
        </button>
      </div>
    </>
  );
}
