import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useState } from "react";
import type { Annotation } from "../../pdf/types";
import { Icon, type IconName } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { type NoteFields, NoteForm } from "../notes/NoteForm";
import { ByAgent, TagChips } from "../notes/NoteParts";
import type { TagSuggestions } from "../notes/note-tags";
import { noteWhen } from "../notes/when";
import { Arrow, type Under, useBeside } from "./Beside";

/** A card beside its passage: a head with its icon, its title and its page, and what it holds. */
export function Card({
  under,
  label,
  icon,
  title,
  place,
  error,
  onClose,
  children,
}: {
  under: Under;
  /** The name of the dialog. */
  label: string;
  icon: IconName;
  title: string;
  place: string;
  error: string | undefined;
  onClose(): void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const { box, arrow, style } = useBeside<HTMLElement>(under);
  useEffect(() => {
    const first = box.current?.querySelector<HTMLElement>("[data-autofocus]") ?? box.current;
    first?.focus({ preventScroll: true });
  }, [box]);
  return (
    <section
      ref={box}
      className="rd-pop rd-card"
      id="rd-pop"
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      style={style}
    >
      <Arrow at={arrow} />
      <div className="rd-pop-head">
        <Icon name={icon} />
        <h3>{title}</h3>
        <span className="meta grow">{place}</span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label={t`Close`}
          title={t`Close`}
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      {children}
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
    </section>
  );
}

/** What was marked or noted on a passage, to read (reader.html #note). */
export function NoteCard({
  item,
  also,
  uses,
  under,
  place,
  picture,
  suggestions,
  error,
  rows,
  onEdit,
  onEvidence,
  notEvidence,
  onClose,
}: {
  item: Annotation;
  /** What the agent noted on the same passage. */
  also: Annotation | undefined;
  /** How many maps and notes use it. */
  uses: number;
  under: Under;
  place: string;
  /** The figure it is on; nothing for a note on words. */
  picture: ReactNode;
  suggestions: TagSuggestions;
  error: string | undefined;
  rows(): readonly MenuRow[];
  onEdit(): void;
  onEvidence(): void;
  /** Why it cannot be evidence. */
  notEvidence: string | undefined;
  onClose(): void;
}) {
  const { t } = useLingui();
  const noted = item.text.trim() !== "";
  const tags = item.tags ?? [];
  const byAgent = item.author === "agent";
  const onFigure = Boolean(picture);
  const title = noted ? t`Note` : onFigure ? t`Mark` : t`Highlight`;
  return (
    <Card
      under={under}
      label={title}
      icon={noted ? "sticky-note" : onFigure ? "image" : "highlighter"}
      title={title}
      place={place}
      error={error}
      onClose={onClose}
    >
      {picture}
      {noted && <MarkdownText text={item.text} wikilinks math="displayed" />}
      {tags.length > 0 && (
        // biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group; a fieldset would restyle it
        <div className="notes-tags rd-card-tags" role="group" aria-label={t`Tags`}>
          <TagChips tags={tags} suggestions={suggestions} />
        </div>
      )}
      {byAgent && (
        <p className="np-unchecked">
          <span>
            <Icon name="circle-half" />
            <Trans>Passage found. Support not checked.</Trans>
          </span>
        </p>
      )}
      {also !== undefined && (
        <p className="rd-also">
          <ByAgent>{t`Also here, by the agent:`}</ByAgent> {also.text}
        </p>
      )}
      <p className="meta">
        {byAgent ? t`The agent` : t`You`} · {noteWhen(item.updated || item.created)}
        {uses > 0 &&
          ` · ${t`${plural(uses, { one: "used in # place", other: "used in # places" })}`}`}
      </p>
      <div className="ref-actions">
        <button className="btn btn-sm" type="button" onClick={onEdit}>
          <Icon name={noted ? "pencil" : "sticky-note"} />
          {noted ? <Trans>Edit</Trans> : <Trans>Add a note</Trans>}
        </button>
        <button
          className="btn btn-sm"
          type="button"
          aria-disabled={notEvidence !== undefined || undefined}
          title={notEvidence}
          onClick={() => notEvidence === undefined && onEvidence()}
        >
          <Icon name="target" />
          <Trans>Use as evidence…</Trans>
        </button>
        <MenuButton
          align="start"
          className="btn btn-ghost btn-icon btn-sm"
          label={t`Note actions`}
          name={t`Note actions`}
          title={t`More`}
          rows={rows}
        >
          <Icon name="more" />
        </MenuButton>
      </div>
    </Card>
  );
}

/** The form of a note beside its passage (reader.html #edit-note): the same form as every note. */
export function NoteEditor({
  initial,
  isNew,
  under,
  place,
  picture,
  equation,
  suggestions,
  busy,
  error,
  onSave,
  onClose,
}: {
  initial: NoteFields;
  isNew: boolean;
  under: Under;
  place: string;
  picture: ReactNode;
  /** What is drawn under the picture, with the words of the note: an equation, as LaTeX. */
  equation?:
    | ((text: string, change: (to: (text: string) => string) => void) => ReactNode)
    | undefined;
  suggestions: TagSuggestions;
  busy: boolean;
  error: string | undefined;
  onSave(fields: NoteFields): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [fields, setFields] = useState(initial);
  return (
    <Card
      under={under}
      label={t`Edit note`}
      icon="sticky-note"
      title={isNew ? t`New note` : t`Edit note`}
      place={place}
      error={error}
      onClose={onClose}
    >
      {picture}
      {equation?.(fields.text, (to) => setFields((now) => ({ ...now, text: to(now.text) })))}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave(fields);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            onSave(fields);
          }
        }}
      >
        <NoteForm value={fields} suggestions={suggestions} onChange={setFields} autoFocus="text" />
        <div className="dialog-actions">
          <button className="btn btn-sm" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button className="btn btn-sm btn-primary" type="submit" disabled={busy}>
            <Trans>Save note</Trans>
          </button>
        </div>
      </form>
    </Card>
  );
}
