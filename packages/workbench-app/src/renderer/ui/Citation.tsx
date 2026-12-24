import { Trans } from "@lingui/react/macro";
import { useId } from "react";

/** The data a numbered citation shows. */
export interface CitationView {
  n: number;
  /** "Okonkwo et al. 2019 · page 7 · §4.1". */
  label: string;
  /** The stored text of the passage; absent when its source no longer has it. */
  quote: string | undefined;
  /** The source changed, and the passage is not in it now. */
  stale: boolean;
  /** It cites a note, not a source of a library. */
  note: boolean;
  /** Where the number leads. */
  href: string;
}

/**
 * A numbered citation of an agent's answer and its passage card (agent.html `.cite-wrap`): the number links to the
 * source, and the card, a tooltip, shows where the passage is and its stored text. The card never says the passage
 * supports the statement (ADR-0029 decision 4), and a passage that was lost shows no quote and says so.
 */
export function CitationMark({ citation }: { citation: CitationView }) {
  const id = useId();
  return (
    <span className="cite-wrap" data-n={citation.n}>
      <a className="cite cite-n" href={citation.href} aria-describedby={id} data-n={citation.n}>
        [{citation.n}]
      </a>
      <span className="cite-card" id={id} role="tooltip">
        <span className="cite-src">{citation.label}</span>
        {!citation.stale && citation.quote !== undefined && (
          <span className="cite-quote">“{citation.quote}”</span>
        )}
        <span className="cite-foot">
          {!citation.stale ? (
            <Trans>Passage found. Support not checked.</Trans>
          ) : citation.note ? (
            <Trans>The note changed, and this passage was not found in it.</Trans>
          ) : (
            <Trans>The PDF was replaced, and this passage was not found in the new one.</Trans>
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
        <span className="cite-src">
          <Trans>Not a source</Trans>
        </span>
        <span className="cite-foot">
          <Trans>The agent cited a passage that none of its searches returned.</Trans>
        </span>
      </span>
    </span>
  );
}
