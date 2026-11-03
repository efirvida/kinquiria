import type { AnnotationColor } from "@kinquiria/library/annotations";
import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { NoteTags } from "../notes/NoteTags";
import { type NoteTag, type TagSuggestions, tagsOf } from "../notes/note-tags";
import { excerpt } from "./anchor";
import { Swatches } from "./HighlightColours";

/** The Selected passage panel (reader.html): the evidence action (drawn, not built yet), and the note's Markdown editor. */
export function SelectionPopover({
  page,
  words,
  initial,
  color: initialColor,
  notePath,
  initialTags,
  suggestions,
  style,
  arrow,
  busy,
  error,
  onSave,
  onClose,
}: {
  page: number;
  words: string;
  initial: string;
  /** The highlight's colour: the note's own, or the toolbar's for a passage that is not saved yet. */
  color: AnnotationColor;
  /** The file a saved note lives in; absent for a passage that is not saved yet. */
  notePath: string | undefined;
  /** The note's tags as stored; empty for a passage that is not saved yet. */
  initialTags: readonly string[];
  suggestions: TagSuggestions;
  style: CSSProperties;
  arrow: number;
  busy: boolean;
  error: string | undefined;
  onSave(text: string, color: AnnotationColor, tags: string[]): void;
  onClose(): void;
}) {
  const [text, setText] = useState(initial);
  const [color, setColor] = useState(initialColor);
  const [tags, setTags] = useState<NoteTag[]>(() => tagsOf(initialTags, suggestions));
  const area = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    area.current?.focus();
    root.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onSave(
        text,
        color,
        tags.map((tag) => tag.label),
      );
    }
  };
  const path = notePath ?? "notes/";
  return (
    // The keys are handled on the panel, where they bubble up from the field.
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: Escape and Ctrl+Enter close and save the dialog
    <section
      ref={root}
      className="rd-pop"
      role="dialog"
      aria-labelledby="pop-title"
      style={style}
      onKeyDown={onKeyDown}
    >
      <span className="rd-pop-arrow" aria-hidden="true" style={{ left: arrow }} />
      <div className="rd-pop-head">
        <Icon name="quote" />
        <h3 id="pop-title">Selected passage</h3>
        <code className="rd-loc-line-inline">page {page}</code>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Close"
          title="Close"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      <div className="rd-evidence">
        <button
          className="btn btn-sm"
          type="button"
          aria-describedby="ev-why"
          {...unavailable("Using a passage as evidence")}
        >
          <Icon name="target" />
          Use as evidence for…
        </button>
        <span className="meta" id="ev-why">
          Needs claims, which are not built yet (ADR-0033)
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group; a fieldset would restyle it */}
      <div className="rd-editor" role="group" aria-label="Note, Markdown">
        <div className="rd-ed-bar">
          <span className="meta">Markdown</span>
          <span className="meta mono">{path}</span>
        </div>
        <div className="rd-ed-body">
          {words !== "" && <p className="rd-ed-quote">&gt; {excerpt(words, 160)}</p>}
          <textarea
            ref={area}
            className="rd-ed-line"
            aria-label="Note text"
            rows={4}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
      </div>
      <NoteTags value={tags} suggestions={suggestions} onChange={setTags} />
      <div className="rd-colour-row">
        <span className="meta">Colour</span>
        <Swatches
          value={color}
          label="Highlight colour, editing"
          menu={false}
          onChange={setColor}
        />
      </div>
      <p className="rd-save-line meta">
        <Icon name="file-text" />
        <span>
          Saved to <code>{path}</code> · available in maps, search and to the agent
        </span>
      </p>
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy}
          onClick={() =>
            onSave(
              text,
              color,
              tags.map((tag) => tag.label),
            )
          }
        >
          <Icon name="check" />
          Save
        </button>
      </div>
    </section>
  );
}
