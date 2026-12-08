import { Icon } from "../../ui/Icon";
import type { CiteOption } from "./citations";
import type { KqList } from "./hooks";

/**
 * The list the editor opens after `\cite{`, drawn as files-manuscript.html #complete draws it: a note, one row per
 * reference of the project's libraries (cite id and author), a rule and the title of the row selected.
 */
export function CitePopup({
  options,
  selected,
  top,
  kq,
  onPick,
}: {
  options: readonly CiteOption[];
  selected: number;
  top: number;
  /** The list of a `kq` macro's argument (files-manuscript-references.html #complete, #complete-value) rather than of `\cite{`. */
  kq?: KqList | undefined;
  onPick(index: number): void;
}) {
  if (kq !== undefined)
    return (
      <div className="cite-pop menu" style={{ top }}>
        <div className="menu-note">{kq.label}</div>
        <div role="listbox" aria-label={kq.label}>
          {options.map((option, index) => (
            <button
              className="menu-item"
              type="button"
              role="option"
              key={option.key}
              aria-selected={index === selected}
              {...(option.disabled === true ? { "aria-disabled": true } : {})}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(index)}
            >
              <Icon name={kq.icon} />
              <span className="cite-id">{option.key}</span>
              <span className="hint">{option.hint}</span>
            </button>
          ))}
        </div>
        {options[selected] !== undefined && (
          <>
            <hr className="menu-sep" />
            <div className="menu-note">{options[selected]?.title}</div>
          </>
        )}
      </div>
    );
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
          // A key is unique across the project's libraries (M1 of Phase M).
          key={option.key}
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
