import type { AnnotationColor } from "@kinquiria/library/annotations";
import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { Swatches } from "../reader/HighlightColours";
import { NoteTags } from "./NoteTags";
import { aboutFrom, type NoteAbout } from "./note-about";
import type { NoteTag, TagSuggestions } from "./note-tags";

export interface NoteFields {
  readonly title: string;
  readonly text: string;
  readonly tags: readonly NoteTag[];
  readonly color?: AnnotationColor;
  readonly about?: NoteAbout | undefined;
}

export const labelsOf = (fields: NoteFields): string[] => fields.tags.map(({ label }) => label);

/**
 * The one form that makes or edits a note (note-parts.js `form`): in the reader's card and in every dialog. A field is
 * drawn when the place that opens it needs it: a title, what the note is about, the colour of its highlight.
 */
export function NoteForm({
  value,
  suggestions,
  onChange,
  withTitle = false,
  withAbout = false,
  autoFocus,
}: {
  value: NoteFields;
  suggestions: TagSuggestions;
  onChange(next: NoteFields): void;
  withTitle?: boolean;
  withAbout?: boolean;
  /** The field that takes the caret when the form opens. */
  autoFocus: "title" | "text";
}) {
  const { t } = useLingui();
  const id = useId();
  const [kind, setKind] = useState<"" | NoteAbout["kind"]>("");
  const [which, setWhich] = useState("");
  const about = (nextKind: typeof kind, typed: string) => {
    setKind(nextKind);
    setWhich(typed);
    onChange({ ...value, about: nextKind === "" ? undefined : aboutFrom(nextKind, typed) });
  };
  return (
    <div className="np-form">
      {withTitle && (
        <div className="dialog-field">
          <label className="field-label" htmlFor={`${id}-title`}>
            <Trans>Title</Trans>
          </label>
          <input
            className="input"
            id={`${id}-title`}
            autoComplete="off"
            data-autofocus={autoFocus === "title" ? "" : undefined}
            value={value.title}
            onChange={(event) => onChange({ ...value, title: event.target.value })}
          />
        </div>
      )}
      <div className="dialog-field">
        <label className="field-label" htmlFor={`${id}-text`}>
          <Trans>Note</Trans>
        </label>
        <textarea
          className="textarea"
          id={`${id}-text`}
          rows={4}
          placeholder={t`Write in your own words. [[ links to another note.`}
          data-autofocus={autoFocus === "text" ? "" : undefined}
          value={value.text}
          onChange={(event) => onChange({ ...value, text: event.target.value })}
        />
      </div>
      {withAbout && (
        <div className="dialog-field">
          <label className="field-label" htmlFor={`${id}-about`}>
            <Trans>About</Trans>
          </label>
          <select
            className="select"
            id={`${id}-about`}
            value={kind}
            onChange={(event) => about(event.target.value as typeof kind, "")}
          >
            <option value="">{t`Nothing in particular`}</option>
            <option value="file">{t`A file, or some of its lines`}</option>
            <option value="link">{t`A web page`}</option>
          </select>
        </div>
      )}
      {withAbout && kind !== "" && (
        <div className="dialog-field">
          <label className="field-label" htmlFor={`${id}-which`}>
            {kind === "file" ? t`File, and which lines or rows` : t`Web address`}
          </label>
          <input
            className="input"
            id={`${id}-which`}
            autoComplete="off"
            placeholder={kind === "file" ? t`data/coupons.csv, rows 12 to 27` : "https://"}
            value={which}
            onChange={(event) => about(kind, event.target.value)}
          />
        </div>
      )}
      <div>
        <NoteTags
          value={value.tags}
          suggestions={suggestions}
          onChange={(tags) => onChange({ ...value, tags })}
        />
      </div>
      {value.color !== undefined && (
        <div className="np-colour">
          <span className="field-label">
            <Trans>Colour</Trans>
          </span>
          <Swatches
            value={value.color}
            label={t`Highlight colour`}
            onChange={(color) => onChange({ ...value, color })}
          />
        </div>
      )}
    </div>
  );
}
