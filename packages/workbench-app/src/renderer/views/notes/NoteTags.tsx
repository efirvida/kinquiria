import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import {
  addTerms,
  type NoteTag,
  type Suggestion,
  type SuggestionGroup,
  suggest,
  type TagSuggestions,
} from "./note-tags";

const ICONS: Record<SuggestionGroup, IconName> = {
  used: "file-text",
  keywords: "tag",
  themes: "list-tree",
};

/**
 * The tags field of a note (docs/design/mockups/note-tags.js, ADR-0030): one text field. Anything typed becomes a tag with
 * Enter, a comma or a semicolon; the tags already used on notes, the project's keywords and its themes are suggested while
 * typing, and choosing one is never required. A keyword or a theme is kept as a vocabulary tag (solid, with the tag icon);
 * anything else stays a free tag. Every place that makes a note uses this field.
 */
export function NoteTags({
  value,
  suggestions,
  onChange,
  id: given,
}: {
  value: readonly NoteTag[];
  suggestions: TagSuggestions;
  onChange(tags: NoteTag[]): void;
  id?: string;
}) {
  const { t } = useLingui();
  const headings: Record<SuggestionGroup, string> = {
    used: t`Used on notes`,
    keywords: t`Keywords`,
    themes: t`Themes`,
  };
  const own = useId();
  const id = given ?? `note-tags-${own.replace(/:/g, "")}`;
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const found = useMemo(() => suggest(suggestions, value, typed), [suggestions, value, typed]);
  const shown = open ? found.shown : [];

  const commit = (text: string) => {
    onChange(addTerms(value, text, suggestions));
    setTyped("");
    setOpen(false);
    setActive(-1);
  };
  const pick = (item: Suggestion) => {
    onChange(
      item.group === "used"
        ? addTerms(value, item.label, suggestions)
        : [
            ...value.filter((tag) => tag.label !== item.label),
            { label: item.label, kind: "vocabulary" },
          ],
    );
    setTyped("");
    setOpen(false);
    setActive(-1);
    input.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (found.shown.length === 0) return;
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((now) => (now + step + found.shown.length) % found.shown.length);
    } else if (event.key === "Enter") {
      // Enter inside a dialog must not save it: it keeps the tag.
      event.preventDefault();
      event.stopPropagation();
      const chosen = shown[active];
      if (chosen !== undefined) pick(chosen);
      else if (typed.trim() !== "") commit(typed);
    } else if (event.key === "," || event.key === ";") {
      event.preventDefault();
      if (typed.trim() !== "") commit(typed);
    } else if (event.key === "Backspace" && typed === "" && value.length > 0) {
      onChange(value.slice(0, -1));
    } else if (event.key === "Escape" && open) {
      // Escape closes the suggestions only: the dialog around the field stays.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  };
  useEffect(() => {
    if (active >= shown.length) setActive(-1);
  }, [active, shown.length]);

  let last: SuggestionGroup | undefined;
  return (
    <div className="dialog-field note-tags">
      <label className="field-label" htmlFor={`${id}-input`}>
        <Trans>Tags</Trans>
      </label>
      <div className="menu-anchor">
        {/* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: a click on the field's padding focuses its input */}
        <div className="tag-edit" onClick={() => input.current?.focus()}>
          {value.map((tag, index) => (
            <span
              key={tag.label}
              className={`tag${tag.kind === "vocabulary" ? " tag-solid" : ""}`}
              title={
                tag.kind === "vocabulary"
                  ? t`Vocabulary tag: ${tag.label}`
                  : t`Free tag: ${tag.label}`
              }
            >
              {tag.kind === "vocabulary" && <Icon name="tag" />}
              {tag.label}
              <button
                className="tag-x"
                type="button"
                aria-label={t`Remove tag ${tag.label}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onChange(value.filter((_, at) => at !== index));
                  input.current?.focus();
                }}
              >
                <Icon name="x" />
              </button>
            </span>
          ))}
          <input
            ref={input}
            className="tag-input"
            id={`${id}-input`}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={shown.length > 0}
            aria-controls={`${id}-list`}
            aria-describedby={`${id}-help`}
            aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
            placeholder={value.length === 0 ? t`Add a tag` : ""}
            autoComplete="off"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setOpen(true);
              setActive(-1);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              if (typed.trim() !== "") commit(typed);
              else setOpen(false);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div
          className="menu note-tags-menu"
          style={{ left: 0, right: 0 }}
          hidden={shown.length === 0}
        >
          {/* The options take no focus: the input keeps it and names the active one. */}
          <div id={`${id}-list`} role="listbox" aria-label={t`Suggested tags`}>
            {shown.map((item, index) => {
              const heading = item.group !== last;
              last = item.group;
              return (
                <div key={`${item.group}-${item.label}`} style={{ display: "contents" }}>
                  {heading && (
                    <p className="menu-note" role="presentation">
                      {headings[item.group]}
                    </p>
                  )}
                  {/* biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard route is the combobox's arrows and Enter */}
                  {/* biome-ignore lint/a11y/useFocusableInteractive: options are reached with the combobox's aria-activedescendant, not by focus */}
                  <div
                    className="menu-item"
                    role="option"
                    id={`${id}-opt-${index}`}
                    aria-selected={index === active}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pick(item)}
                  >
                    <Icon name={ICONS[item.group]} />
                    <span>{item.label}</span>
                    {item.count !== undefined && <span className="hint">{item.count}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {found.more > 0 && (
            <p className="menu-note">
              {t`${plural(found.more, { one: "# more: keep typing to narrow them", other: "# more: keep typing to narrow them" })}`}
            </p>
          )}
        </div>
      </div>
      <p className="sr-only" id={`${id}-help`}>
        <Trans>
          Type any tag and press Enter. Tags already used, and your keywords and themes, are
          suggested.
        </Trans>
      </p>
    </div>
  );
}
