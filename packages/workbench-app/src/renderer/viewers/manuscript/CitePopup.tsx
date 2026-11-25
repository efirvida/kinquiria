import { Icon } from "../../ui/Icon";
import type { CiteOption } from "./citations";

/**
 * The list the editor opens after `\cite{`, drawn as files-manuscript.html #complete draws it: a note, one row per
 * reference of the project's libraries (cite id and author), a rule and the title of the row selected.
 */
export function CitePopup({
  options,
  selected,
  top,
  onPick,
}: {
  options: readonly CiteOption[];
  selected: number;
  top: number;
  onPick(index: number): void;
}) {
  return (
    <div
      className="cite-pop menu"
      role="listbox"
      aria-label="Citations from the library"
      style={{ top }}
    >
      <div className="menu-note">From the project library</div>
      {options.map((option, index) => (
        <button
          className="menu-item"
          type="button"
          role="option"
          // biome-ignore lint/suspicious/noArrayIndexKey: two references can share a derived key
          key={`${index}-${option.key}`}
          aria-selected={index === selected}
          // The editor keeps the focus: a click chooses without taking the caret away.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(index)}
        >
          <Icon name="quote" />
          <span className="cite-id">{option.key}</span>
          <span className="hint">{option.hint}</span>
        </button>
      ))}
      {options[selected] !== undefined && (
        <>
          <hr className="menu-sep" />
          <div className="menu-note">{options[selected]?.title}</div>
        </>
      )}
    </div>
  );
}
