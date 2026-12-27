import { Trans } from "@lingui/react/macro";
import { createContext, type ReactNode, useContext } from "react";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { filtersOn } from "./bibliometrics-data";
import type { BibliometricsState } from "./useBibliometrics";

/** Opens the dialog that asks again for what the works of the library lack. */
export const Completing = createContext<() => void>(() => {});

export function CompleteLink() {
  return (
    <a className="btn btn-sm" href={HREF.library} onClick={useContext(Completing)}>
      <Icon name="download" />
      <Trans>Complete this library…</Trans>
    </a>
  );
}

/**
 * What a chart with nothing to draw says: that the selection has no works, and how to widen it, or what its works lack, and
 * how to complete them when completing a library fills it (it asks for years, venues, kinds, authors, abstracts and citation
 * counts, never for keywords, institutions or what a work cites) (library-bibliometrics.html `#nothing` and `#unknown`).
 */
export function NothingToDraw({
  state,
  works,
  completes,
  children,
}: {
  state: BibliometricsState;
  /** How many works are selected. */
  works: number;
  /** Completing the library can fill what they lack. */
  completes: boolean;
  /** What none of them has, in a sentence. */
  children: ReactNode;
}) {
  if (works > 0)
    return (
      <div className="dashboard-empty">
        <p>{children}</p>
        {completes && <CompleteLink />}
      </div>
    );
  return (
    <div className="dashboard-empty">
      <p>
        <Trans>There are no works in this selection.</Trans>
      </p>
      {filtersOn(state.filters) > 0 && (
        <button className="btn btn-sm" type="button" onClick={state.clearFilters}>
          <Trans>Clear filters</Trans>
        </button>
      )}
    </div>
  );
}
