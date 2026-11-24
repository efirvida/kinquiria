import { useId } from "react";
import { Icon } from "./Icon";
import { unavailable } from "./Unavailable";

/** The data a numbered citation shows. */
export interface CitationView {
  n: number;
  /** "Okonkwo et al. 2019 · p. 7 · §4.1". */
  label: string;
  /** The stored text of the passage; absent when the source changed since. */
  quote: string | undefined;
  stale: boolean;
  /** Where the number leads. */
  href: string;
}

/**
 * A numbered citation of an agent's answer and its passage card (agent.html `.cite-wrap`): the number links to the
 * source, and the card, a tooltip, shows where the passage is and its stored text. The card never says the passage
 * supports the statement: "Passage located. Support not checked." (ADR-0029 decision 4). A stale citation shows no
 * quote and says so.
 */
export function CitationMark({
  citation,
  onNote,
  notes = true,
}: {
  citation: CitationView;
  onNote?(): void;
  /** False where a note cannot be made from a passage (the dock, ADR-0029 amendment 13): the card has no button. */
  notes?: boolean;
}) {
  const id = useId();
  return (
    <span className="cite-wrap" data-n={citation.n}>
      <a className="cite cite-n" href={citation.href} aria-describedby={id} data-n={citation.n}>
        [{citation.n}]
      </a>
      <span className="cite-card" id={id} role="tooltip">
        <span className="cite-src">{citation.label}</span>
        {citation.stale || citation.quote === undefined ? (
          <span className="cite-quote">
            The source changed after this answer; the passage is not shown.
          </span>
        ) : (
          <span className="cite-quote">“{citation.quote}”</span>
        )}
        <span className="cite-foot">
          <span>
            {citation.stale ? "Support not checked." : "Passage located. Support not checked."}
          </span>
          {notes && (
            <button
              className="btn btn-sm"
              type="button"
              {...(citation.stale || onNote === undefined
                ? unavailable("A note from a passage that changed")
                : { onClick: onNote })}
            >
              <Icon name="pencil" />
              Make a note
            </button>
          )}
        </span>
      </span>
    </span>
  );
}

/** A citation the server could not resolve: the number is unknown, so it is drawn as such and leads nowhere. */
export function UnresolvedCitation() {
  const id = useId();
  return (
    <span className="cite-wrap">
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard user reaches the card that says why it is unresolved */}
      <span className="cite cite-n cite-unresolved" tabIndex={0} aria-describedby={id}>
        [?]
      </span>
      <span className="cite-card" id={id} role="tooltip">
        <span className="cite-src">Unresolved citation</span>
        <span className="cite-quote">
          The agent cited a passage that none of its searches returned. It is not a source.
        </span>
      </span>
    </span>
  );
}
