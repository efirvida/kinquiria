import type { AnnotationColor } from "@kinquiria/library/annotations";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import { kindOf, type TagSuggestions } from "../notes/note-tags";
import { excerpt, pageLabel } from "./anchor";
import { colourOf, Swatches } from "./HighlightColours";
import type { Annotation } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");

/** When a note was written, as a person says it: "today 10:58", "yesterday 17:20", else the date. */
export function whenText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const day = (date: Date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (day(at) === day(now)) return `today ${time}`;
  const before = new Date(now);
  before.setDate(now.getDate() - 1);
  return day(at) === day(before) ? `yesterday ${time}` : `${day(at)} ${time}`;
}

/**
 * The read-only card of a note (reader.html): opened by clicking a note, on the page or in the list. It floats next to
 * the highlight, inside the page, so it scrolls with it. Edit swaps it for the editor; Delete… asks first.
 */
export function NoteCard({
  item,
  suggestions,
  words,
  style,
  arrow,
  busy,
  error,
  onEdit,
  onColor,
  onDelete,
  onClose,
}: {
  item: Annotation;
  suggestions: TagSuggestions;
  words: string;
  style: CSSProperties;
  arrow: number;
  busy: boolean;
  error: string | undefined;
  onEdit(): void;
  /** Another colour for this highlight, with or without a note. */
  onColor(color: AnnotationColor): void;
  onDelete(): void;
  onClose(): void;
}) {
  const root = useRef<HTMLElement>(null);
  const [confirming, setConfirming] = useState(false);
  const bare = item.text.trim() === "";
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);
  // A click outside the card closes it, and so does Escape; the card is a popover, not a modal.
  useEffect(() => {
    const away = (event: MouseEvent) => {
      if (
        root.current !== null &&
        event.target instanceof Node &&
        !root.current.contains(event.target)
      )
        onClose();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", onEscape);
    };
  }, [onClose]);
  return (
    <section
      ref={root}
      className="rd-pop rd-card"
      role="dialog"
      aria-labelledby="note-title"
      tabIndex={-1}
      style={style}
    >
      <span className="rd-pop-arrow" aria-hidden="true" style={{ left: arrow }} />
      <div className="rd-pop-head">
        <Icon name="sticky-note" />
        <h3 id="note-title">Note</h3>
        <code className="rd-loc-line-inline">{pageLabel(item.anchor.page)}</code>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Close note"
          title="Close note"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      {words !== "" && <p className="quote">{excerpt(words, 160)}</p>}
      {bare ? (
        <p className="meta">No note on this highlight</p>
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group; a fieldset would restyle it
        <div className="rd-card-note" role="group" aria-label="Note, rendered">
          <MarkdownText text={item.text} wikilinks />
        </div>
      )}
      {(item.tags ?? []).length > 0 && (
        // biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group; a fieldset would restyle it
        <div className="rd-card-tags" role="group" aria-label="Tags">
          {(item.tags ?? []).map((label) => {
            const vocabulary = kindOf(label, suggestions) === "vocabulary";
            return (
              <span
                key={label}
                className={`tag${vocabulary ? " tag-solid" : ""}`}
                title={`${vocabulary ? "Vocabulary tag" : "Free tag"}: ${label}`}
              >
                {vocabulary && <Icon name="tag" />}
                {label}
              </span>
            );
          })}
        </div>
      )}
      <div className="rd-colour-row">
        <span className="meta">Colour</span>
        <Swatches
          value={colourOf(item.color)}
          label="Highlight colour"
          menu={false}
          onChange={onColor}
        />
      </div>
      <p className="rd-save-line meta">
        <Icon name="file-text" />
        <span>
          Saved to <code>{item.notePath}</code>
        </span>
      </p>
      <p className="meta rd-card-who">
        {item.author === "agent" ? "Agent" : "You"} · {whenText(item.updated || item.created)}
      </p>
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
      {confirming ? (
        <div className="rd-card-confirm" role="alertdialog" aria-labelledby="note-confirm-text">
          <p id="note-confirm-text">Delete this note? Its file is removed from the project.</p>
          <div className="dialog-actions">
            <button className="btn btn-sm" type="button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button
              className="btn btn-sm btn-danger"
              type="button"
              disabled={busy}
              onClick={onDelete}
            >
              <Icon name="trash" />
              Delete
            </button>
          </div>
        </div>
      ) : (
        <div className="dialog-actions rd-card-actions">
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            onClick={() => setConfirming(true)}
          >
            <Icon name="trash" />
            Delete…
          </button>
          <span className="grow" />
          <button className="btn btn-sm" type="button" onClick={onEdit}>
            <Icon name={bare ? "plus" : "pencil"} />
            {bare ? "Add note" : "Edit"}
          </button>
        </div>
      )}
    </section>
  );
}
