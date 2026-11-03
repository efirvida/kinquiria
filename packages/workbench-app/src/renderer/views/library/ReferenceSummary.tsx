import { useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { kindLabel } from "./bibliometrics";
import { FullTextBlock } from "./FullTextBlock";
import { TypedChip, typedCaption } from "./TypedChip";
import { nameOf } from "./types";

/**
 * The Reference tab of the Libraries and Import pages (library-manager.html, folder-import.html): the kind, the
 * title, where the reference lives (its qualified reference, its library, its DOI) and its full text. The References
 * page shows the complete panel (ReferenceDock); these two pages draw this shorter one.
 */
export function ReferenceSummary({ qualifiedRef }: { qualifiedRef: string | undefined }) {
  const detail = useRequest("library.source", qualifiedRef === undefined ? null : { qualifiedRef });
  useEvent("library.changed", detail.reload);
  const libraries = useRequest("library.libraries", {});
  const [copyFailed, setCopyFailed] = useState(false);
  const source = detail.data;
  const region = {
    className: "dock-scroll ref-scroll",
    role: "region",
    "aria-label": "Selected reference",
    tabIndex: 0,
  } as const;
  if (detail.error !== undefined) {
    return (
      <div {...region}>
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {detail.error}
        </p>
      </div>
    );
  }
  if (source === undefined) {
    return (
      <div {...region}>
        <p className="empty">Select a reference to see it here.</p>
      </div>
    );
  }
  const { metadata } = source;
  const path = libraries.data?.path ?? [];
  const library = path.find((location) => location.id === source.libraryId);
  const libraryName = library === undefined ? source.libraryId : nameOf(library);
  const doi = metadata.identifiers.find((identifier) => identifier.scheme === "doi")?.value;
  return (
    <div {...region}>
      <section className="ref-sec" aria-labelledby="ref-title">
        <div className="ref-kind">
          <span className="chip">
            <Icon name="file-text" />
            {kindLabel(metadata.workKind ?? "unknown")}
          </span>
          <span className="meta">
            Added {metadata.added === undefined ? "—" : metadata.added.slice(0, 10)}
          </span>
        </div>
        <h2 className="ref-title" id="ref-title">
          {metadata.title}
        </h2>
        <dl className="ref-dl is-wide">
          <dt>Reference</dt>
          <dd>
            <span className="id">{source.qualifiedRef}</span>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label={`Copy the qualified reference ${source.qualifiedRef}`}
              title="Copy the qualified reference"
              onClick={() =>
                void copyText(source.qualifiedRef).then((done) => setCopyFailed(!done))
              }
            >
              <Icon name="copy" />
            </button>
          </dd>
          <dt>Library</dt>
          <dd>
            <span className="chip lib-chip" title={`${libraryName} · id ${source.libraryId}`}>
              <Icon name="library" />
              {libraryName}
            </span>
            {path[0]?.id === source.libraryId && <span className="meta">first in this path</span>}
          </dd>
          <dt>DOI</dt>
          <dd>
            {doi === undefined ? (
              <span className="faint">none</span>
            ) : (
              <span className="id">{doi}</span>
            )}
            {metadata.typed?.fields.includes("doi") && <TypedChip typed={metadata.typed} />}
          </dd>
        </dl>
        {metadata.typed !== undefined && (
          <p className="note-caption">{typedCaption(metadata.typed)}</p>
        )}
        {copyFailed && (
          <p className="notice is-error" role="alert">
            The reference could not be copied.
          </p>
        )}
      </section>
      <FullTextBlock detail={source} actions={false} />
    </div>
  );
}
