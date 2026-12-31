import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useId, useRef, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { NoteEnd, NoteFields, useNoteWords } from "../../ui/NoteFields";
import { useTagSuggestions } from "../notes/useTagSuggestions";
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
  const words = useNoteWords(draft);
  const { tags, working } = words;
  const [where, setWhere] = useState<"passage" | "free">(
    passage === undefined ? "free" : "passage",
  );
  const suggestions = useTagSuggestions();
  const vocabulary = new Set([
    ...suggestions.keywords.map((item) => item.label),
    ...suggestions.themes.map((item) => item.label),
  ]);
  // Words of the vocabulary that the text or its passages say. They are suggestions until the person takes them (ADR-0029).
  const [refused, setRefused] = useState<readonly string[]>([]);
  const plain = (value: string) =>
    ` ${value
      .toLowerCase()
      .replace(/[^\p{L}\p{N}–-]+/gu, " ")
      .trim()} `;
  const said = plain([draft.text, ...draft.citations.map(({ quote }) => quote)].join(" "));
  const proposed = [...vocabulary]
    .filter(
      (label) => !tags.includes(label) && !refused.includes(label) && said.includes(plain(label)),
    )
    .slice(0, 3);

  const place = passage === undefined ? undefined : splitLabel(passage.label);
  const about = place === undefined ? "" : `${place.title}, ${place.where}`;

  /** A selection on the answer with no single passage keeps its anchor on the answer; "Free note" on a passage writes a free one. */
  const type =
    where === "passage" && passage !== undefined
      ? "source-passage"
      : passage === undefined && draft.quote !== undefined
        ? "answer"
        : "note";
  const create = () =>
    words.make(async (note) => {
      const { title, path, existing } = await bridge.request("references.create", {
        from: "answer",
        sessionId,
        messageId: draft.messageId,
        type,
        ...note,
        ...(type === "source-passage" && passage !== undefined ? { citation: passage.n } : {}),
        ...(type === "answer" && draft.quote !== undefined ? { quote: draft.quote } : {}),
      });
      onMade({ title, path, existing, cited: draft.citations.length > 0 });
    });

  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the dialog as a section with role="group"
    <section className="dialog is-inline ag-note" role="group" aria-labelledby={`${id}-title`}>
      <h2 className="dialog-title" id={`${id}-title`}>
        <Trans>Make a note</Trans>
      </h2>
      <NoteFields
        words={words}
        rows={2}
        titleRef={name}
        known={vocabulary}
        proposed={{ tags: proposed, refuse: (tag) => setRefused([...refused, tag]) }}
      />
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
      <NoteEnd
        words={words}
        make={t`Create note`}
        onCancel={onCancel}
        onMake={() => void create()}
      />
    </section>
  );
}
