import { Trans, useLingui } from "@lingui/react/macro";
import { createContext, type ReactNode, useContext } from "react";
import { HREF } from "../../route";
import { Empty } from "../../ui/Empty";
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
 * What a chart with nothing to draw says: what the works lack, and how to complete them when completing a library fills it (it
 * asks for years, venues, kinds, authors, abstracts and citation counts, never for keywords, institutions or what a work
 * cites) (library-bibliometrics.html `#unknown`).
 */
export function NothingToDraw({
  completes,
  children,
}: {
  /** Completing the library can fill what they lack. */
  completes: boolean;
  /** What none of them has, in a sentence. */
  children: ReactNode;
}) {
  return (
    <div className="dashboard-empty">
      <p>{children}</p>
      {completes && <CompleteLink />}
    </div>
  );
}

/** No work to count: the filters leave none, or the libraries have none. It is said once, in place of every chart (`#nothing`, `#empty`). */
export function NoWorks({ state }: { state: BibliometricsState }) {
  const { t } = useLingui();
  return filtersOn(state.filters) > 0 ? (
    <Empty
      title={t`No work matches these filters`}
      acts={
        <button className="btn" type="button" onClick={state.clearFilters}>
          <Trans>Clear filters</Trans>
        </button>
      }
    >
      <Trans>Choose other ones, or take them all off.</Trans>
    </Empty>
  ) : (
    <Empty
      title={t`Nothing to count yet`}
      acts={
        <>
          <a className="btn" href={HREF.library}>
            <Icon name="library" />
            <Trans>Add references</Trans>
          </a>
          <a className="btn" href={HREF.discover}>
            <Icon name="compass" />
            <Trans>Search literature</Trans>
          </a>
        </>
      }
    >
      <Trans>
        With references in your libraries, you see here who writes about your subject, when, where
        and with whom, and what is cited most.
      </Trans>
    </Empty>
  );
}
