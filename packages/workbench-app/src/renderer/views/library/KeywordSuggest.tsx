import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import {
  currentTerm,
  dedupeTerms,
  insertSuggestion,
  matchedVariants,
  type Suggestable,
  suggestFor,
  termsOf,
} from "./keyword-suggest";

/** Shown when the library's keyword list cannot be read (docs/design/mockups/imports-inbox.js KEYWORDS_UNAVAILABLE). */
export const KEYWORDS_UNAVAILABLE =
  "Unavailable: the library’s keyword list could not be read, so there are no suggestions. Type the keywords, separated by commas.";

export interface KeywordSuggestProps {
  readonly id: string;
  readonly name: string;
  readonly value: string;
  /** The library's keywords and preferred terms; empty while they load. */
  readonly items: readonly Suggestable[];
  /** The list could not be read: the field stays plain text and says so. */
  readonly unavailable: boolean;
  onChange(value: string): void;
  /** The keywords the reference already has, drawn above the field and not removable (the editor of a reference in a library). */
  readonly held?: readonly string[];
  /** The line under the field, when the editor says something other than the inbox's. */
  readonly hint?: ReactNode;
}

/**
 * The reference editor's Keywords control (docs/design/mockups/keyword-suggest.js, imports-inbox.html): one text field
 * of terms separated by commas or semicolons, a popover of the library's keywords that match the term being typed,
 * and the hint lines. Choosing a suggestion is never required; a term that matches nothing stays as typed.
 */
export function KeywordSuggest({
  id,
  name,
  value,
  items,
  unavailable,
  onChange,
  held,
  hint,
}: KeywordSuggestProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  /** The ids around the input follow the mockup: ed-keywords-in, -hint, -note, -menu, -list, -more. */
  const base = id.replace(/-in$/, "");
  const listId = `${base}-list`;
  const [typed, setTyped] = useState<{ term: string; held: string[] }>();
  const [active, setActive] = useState(-1);
  /** The caret to restore after a suggestion replaced the text. */
  const caret = useRef<number | null>(null);

  const found = useMemo(
    () =>
      typed === undefined || unavailable
        ? { shown: [], more: 0 }
        : suggestFor(items, typed.term, { held: typed.held }),
    [items, typed, unavailable],
  );
  const open = found.shown.length > 0;
  /** The variants of a row that match what was typed, the closest first: why the term was offered. */
  const variantsOf = (row: (typeof found.shown)[number]) =>
    typed === undefined ? [] : matchedVariants(row, typed.term);

  useLayoutEffect(() => {
    if (caret.current !== null && inputRef.current) {
      inputRef.current.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  });
  useEffect(() => {
    if (active >= 0)
      document.getElementById(`${id}-opt-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [active, id]);

  const close = () => {
    setTyped(undefined);
    setActive(-1);
  };
  /** Reads the term at the caret and the terms outside it. */
  const read = (text: string, at: number | null) => {
    const { start, end, term } = currentTerm(text, at ?? text.length);
    setTyped({ term, held: termsOf(text.slice(0, start) + text.slice(end)) });
    setActive(-1);
  };
  const choose = (form: string) => {
    const input = inputRef.current;
    const next = insertSuggestion(value, input?.selectionStart ?? value.length, form);
    caret.current = next.caret;
    close();
    onChange(next.text);
    input?.focus();
  };

  return (
    <div className="ed-control">
      {held !== undefined && (
        <ul
          className="keywords ed-held"
          id={`${base}-held`}
          aria-label="Keywords the reference has"
        >
          {held.map((word) => (
            <li key={word}>
              <span className="chip">{word}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="menu-anchor">
        <input
          ref={inputRef}
          className="input"
          id={id}
          name={name}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          {...(open && active >= 0 ? { "aria-activedescendant": `${id}-opt-${active}` } : {})}
          autoComplete="off"
          aria-describedby={`${base}-hint ${base}-note`}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            read(event.target.value, event.target.selectionStart);
          }}
          onClick={() => {
            if (open) read(value, inputRef.current?.selectionStart ?? null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              if (open) {
                close();
                event.stopPropagation();
              }
              return;
            }
            if (!open) {
              if (event.key === "ArrowDown" && value.trim() && !unavailable)
                read(value, inputRef.current?.selectionStart ?? null);
              return;
            }
            const count = found.shown.length;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((active + 1) % count);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive(active <= 0 ? count - 1 : active - 1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const chosen = found.shown[active];
              if (chosen) choose(chosen.form);
              else close();
            } else if (event.key === "Tab") close();
          }}
          onBlur={() => {
            close();
            const deduped = dedupeTerms(value);
            if (deduped.split(", ").filter(Boolean).length !== termsOf(value).length)
              onChange(deduped);
          }}
        />
        <div className="menu" id={`${base}-menu`} style={{ left: 0, right: 0 }} hidden={!open}>
          <div id={listId} role="listbox" aria-label="Keywords in the library">
            {found.shown.map((row, index) => (
              // biome-ignore lint/a11y/useFocusableInteractive: options are reached through aria-activedescendant on the combobox (keyword-suggest.js).
              // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard path is the combobox's ArrowUp/ArrowDown and Enter.
              <div
                key={row.form}
                className="menu-item"
                role="option"
                id={`${id}-opt-${index}`}
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(row.form)}
              >
                {row.term === true && <Icon name="layers" />}
                <span>{row.form}</span>
                {variantsOf(row).length > 0 && (
                  <span className="meta">· {variantsOf(row).join(", ")}</span>
                )}
                <span className="hint tnum">{row.count}</span>
              </div>
            ))}
          </div>
          <p className="menu-note" id={`${base}-more`} hidden={found.more === 0}>
            {found.more > 0 ? `${found.more} more. Keep typing to narrow them.` : ""}
          </p>
        </div>
      </div>
      <p className="meta ed-hint" id={`${base}-hint`}>
        {hint ?? (
          <>
            Separate them with commas or semicolons. The library’s keywords are suggested as you
            type; a new one stays as typed.
          </>
        )}
      </p>
      <p className="meta ed-hint" id={`${base}-note`} hidden={!unavailable}>
        {unavailable ? KEYWORDS_UNAVAILABLE : ""}
      </p>
    </div>
  );
}
