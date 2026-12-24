import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useId, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { anchorPassage, type NoteDraft } from "./answer-notes";
import { splitLabel } from "./citation-words";

/** A note made, for the line that says so. */
export interface MadeNote {
  title: string;
  path: string;
  /** The same text of the same answer already had this note (ADR-0029 decision 8). */
  existing: boolean;
  /** It rests on a cited passage. */
  cited: boolean;
}

/**
 * Making a note from a grounded answer (agent.html, "Make a note"): the title, the words (their citations as plain
 * text), tags, and the passage it is about. Making a note is a person's act, so it is a form the person fills, never a
 * proposal. The note records that the agent wrote the text and in which session (ADR-0063 origin); it is not a claim.
 */
export function NoteFromAnswer({
  sessionId,
  draft,
  onCancel,
  onMade,
}: {
  sessionId: string;
  draft: NoteDraft;
  onCancel(): void;
  onMade(made: MadeNote): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => {
    name.current?.focus();
    // The whole box, not only the field that has the focus.
    name.current?.closest(".ag-note")?.scrollIntoView({ block: "nearest" });
  }, []);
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

  // Words of the vocabulary that the text or its passages say. They are suggestions until the person takes them (ADR-0029).
  const [refused, setRefused] = useState<readonly string[]>([]);
  const words = (value: string) =>
    ` ${value
      .toLowerCase()
      .replace(/[^\p{L}\p{N}–-]+/gu, " ")
      .trim()} `;
  const said = words([draft.text, ...draft.citations.map(({ quote }) => quote)].join(" "));
  const proposed = [...vocabulary]
    .filter(
      (label) => !tags.includes(label) && !refused.includes(label) && said.includes(words(label)),
    )
    .slice(0, 3);

  const place = passage === undefined ? undefined : splitLabel(passage.label);
  const about = place === undefined ? "" : `${place.title}, ${place.where}`;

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
      onMade({
        title: made.title,
        path: made.path,
        existing: made.existing,
        cited: draft.citations.length > 0,
      });
    } catch (error) {
      setFailure(messageOf(error));
      setWorking(false);
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the dialog as a section with role="group"
    <section className="dialog is-inline ag-note" role="group" aria-labelledby={`${id}-title`}>
      <h2 className="dialog-title" id={`${id}-title`}>
        <Trans>Make a note</Trans>
      </h2>
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-name`}>
          <Trans>Title</Trans>
        </label>
        <input
          className="input"
          id={`${id}-name`}
          ref={name}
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
          rows={2}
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
            <span className={vocabulary.has(tag) ? "tag tag-solid" : "tag"} key={tag}>
              {tag}
              <button
                className="tag-x"
                type="button"
                aria-label={t`Remove tag ${tag}`}
                disabled={working}
                onClick={() => setTags(tags.filter((other) => other !== tag))}
              >
                <Icon name="x" />
              </button>
            </span>
          ))}
          {proposed.map((tag) => (
            <span className="tag tag-proposed" title={t`Suggested from the text`} key={tag}>
              <Icon name="sparkle" />
              <button
                className="tag-take"
                type="button"
                aria-label={t`Add tag ${tag}`}
                disabled={working}
                onClick={() => addTag(tag)}
              >
                {tag}
              </button>
              <button
                className="tag-x"
                type="button"
                aria-label={t`Remove tag ${tag}`}
                disabled={working}
                onClick={() => setRefused([...refused, tag])}
              >
                <Icon name="x" />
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
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-where`}>
          <Trans>About</Trans>
        </label>
        <select
          className="select"
          id={`${id}-where`}
          value={where}
          disabled={working}
          onChange={(event) => setWhere(event.target.value as "passage" | "free")}
        >
          {passage !== undefined && <option value="passage">{about}</option>}
          <option value="free">{t`Nothing in particular`}</option>
        </select>
      </div>
      <p className="dialog-note">
        {draft.citations.length > 0 ? (
          <Trans>
            The note keeps that the agent wrote the text, and that the passage was found but its
            support was not checked.
          </Trans>
        ) : (
          <Trans>The note keeps that the agent wrote the text.</Trans>
        )}
      </p>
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
    </section>
  );
}
