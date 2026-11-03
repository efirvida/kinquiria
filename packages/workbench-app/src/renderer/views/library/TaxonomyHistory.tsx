import { Fragment } from "react";
import { Icon } from "../../ui/Icon";
import { type Change, logLine, logMeta, type ThemeView } from "./taxonomy";

/**
 * The History of the taxonomy (docs/design/mockups/taxonomy.html `#tx-log`): every change to its themes, newest first,
 * opened below the head by the History button.
 */
export function TaxonomyHistory({
  changes,
  themes,
  open,
  onClose,
}: {
  changes: readonly Change[];
  themes: readonly ThemeView[];
  open: boolean;
  onClose(): void;
}) {
  return (
    <section className="tx-log" id="tx-log" aria-labelledby="tx-log-title" hidden={!open}>
      <div className="tx-log-head">
        <h3 className="ref-label" id="tx-log-title">
          History of the taxonomy
        </h3>
        <span className="meta">{logMeta(changes.length)}</span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          id="tx-log-close"
          aria-label="Close the history"
          title="Close the history"
          onClick={() => {
            onClose();
            // The mockup returns focus to the History button (taxonomy.html #tx-log-close).
            document.getElementById("tx-log-open")?.focus();
          }}
        >
          <Icon name="x" />
        </button>
      </div>
      <ul className="tx-log-list">
        {changes.map((change, at) => {
          const line = logLine(change, at, themes);
          return (
            <li key={line.key} className={`is-${line.tone}`}>
              {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the mark this way (docs/design/mockups/taxonomy.html) */}
              <span className="tx-log-mark" aria-label={line.markLabel}>
                {line.mark}
              </span>
              <span>
                {line.parts.map((part, index) =>
                  part.kind === "text" ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a line never reorder
                    <Fragment key={index}>{part.text}</Fragment>
                  ) : part.kind === "b" ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a line never reorder
                    <b key={index}>{part.text}</b>
                  ) : part.kind === "em" ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a line never reorder
                    <em key={index}>{part.text}</em>
                  ) : part.kind === "ins" ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a line never reorder
                    <ins key={index}>{part.text}</ins>
                  ) : (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a line never reorder
                    <del key={index}>{part.text}</del>
                  ),
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
