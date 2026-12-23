import { useState } from "react";
import { Icon } from "../../ui/Icon";
import { unavailable, unavailableBecause } from "../../ui/Unavailable";
import { kindLabel } from "./bibliometrics";
import { EnrichmentBlock } from "./Enrichment";
import { FullTextBlock } from "./FullTextBlock";
import { KeywordPicker } from "./KeywordPicker";
import { TypedChip, typedCaption } from "./TypedChip";
import type { SourceDetail } from "./types";

/** `sha256:3f9a1c4e…7d21`: the algorithm, the first eight digits and the last four. */
export function hashLabel(hash: string): string {
  const [algorithm, digest] = hash.includes(":") ? hash.split(":", 2) : ["sha256", hash];
  return `${algorithm} ${digest?.slice(0, 8)}…${digest?.slice(-4)}`;
}

export function ReferenceDetail({
  detail,
  error,
  onCopy,
}: {
  detail: SourceDetail | undefined;
  error: string | undefined;
  onCopy(text: string): void;
}) {
  const [open, setOpen] = useState(false);
  if (error !== undefined) {
    return (
      <p className="notice is-error" role="alert">
        <Icon name="alert" />
        {error}
      </p>
    );
  }
  if (detail === undefined) {
    return (
      <p className="empty">Select a reference and press Enter, or click it, to see it here.</p>
    );
  }
  const { metadata } = detail;
  const doi = metadata.identifiers.find((identifier) => identifier.scheme === "doi")?.value;
  const openAlex = metadata.identifiers.find(
    (identifier) => identifier.scheme === "openalex",
  )?.value;
  const arxiv = metadata.identifiers.find((identifier) => identifier.scheme === "arxiv")?.value;
  const copyButton = (label: string, value: string | undefined, absent: string) => (
    <button
      className="btn btn-ghost btn-icon btn-sm"
      type="button"
      aria-label={label}
      {...(value === undefined
        ? { "aria-disabled": true, title: unavailableBecause(absent) }
        : { title: label })}
      onClick={() => value !== undefined && onCopy(value)}
    >
      <Icon name="copy" />
    </button>
  );
  return (
    <>
      <section className="ref-sec" aria-labelledby="ref-title">
        <div className="ref-kind">
          <span className="chip">
            <Icon name="file-text" />
            {kindLabel(metadata.workKind ?? "unknown")}
          </span>
          <span className="meta">
            Added {metadata.added === undefined ? "—" : metadata.added.slice(0, 10)}
          </span>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="Copy citation"
            {...unavailable("Copy citation has no server method")}
          >
            <Icon name="quote" />
          </button>
        </div>
        <h2 className="ref-title" id="ref-title">
          {metadata.title}
        </h2>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup's author list is a div with role list */}
        <div className="authors" role="list" aria-label="Authors">
          {metadata.authors.map((author, index) => {
            const known = metadata.authorDetails?.[index];
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a name can repeat
              // biome-ignore lint/a11y/useSemanticElements: the mockup's author is a span with role listitem
              // biome-ignore lint/a11y/noNoninteractiveTabindex: the affiliation tooltip opens on focus
              <span
                className="author"
                role="listitem"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
                tabIndex={0}
                aria-describedby={`tip-a${index}`}
                // biome-ignore lint/suspicious/noArrayIndexKey: the same author can appear twice
                key={`${author}:${index}`}
              >
                {author}
                {known?.orcid !== undefined && (
                  <span role="img" aria-label="ORCID known">
                    <Icon name="orcid" className="orcid" />
                  </span>
                )}
                <span className="tip" role="tooltip" id={`tip-a${index}`}>
                  <b>{author}</b>
                  {known?.affiliations !== undefined && ` · ${known.affiliations.join("; ")}`}
                  <span className="orcid-id">
                    {known?.orcid !== undefined
                      ? `ORCID ${known.orcid}`
                      : known?.affiliations === undefined
                        ? "Affiliation and ORCID are not recorded"
                        : "No ORCID on record"}
                  </span>
                </span>
              </span>
            );
          })}
        </div>

        <dl className="ref-dl">
          <dt>Venue</dt>
          <dd>
            {metadata.venue === undefined ? (
              <span className="faint">none</span>
            ) : (
              <span className="trunc">{metadata.venue}</span>
            )}
          </dd>
          <dt>Year</dt>
          <dd className="tnum">
            {metadata.year === undefined ? (
              <span className="faint">none</span>
            ) : (
              [
                metadata.year,
                ...(metadata.volume === undefined ? [] : [`Vol. ${metadata.volume}`]),
                ...(metadata.pages === undefined
                  ? []
                  : [`pp. ${metadata.pages.replace("--", "–")}`]),
              ].join(" · ")
            )}
          </dd>
          <dt>DOI</dt>
          <dd>
            {doi === undefined ? (
              <span className="faint">none</span>
            ) : (
              <>
                <span className="id" title={doi}>
                  {doi}
                </span>
                {copyButton("Copy DOI", doi, "this reference has no DOI")}
              </>
            )}
            {metadata.typed?.fields.includes("doi") && <TypedChip typed={metadata.typed} />}
          </dd>
          <dt>Other IDs</dt>
          <dd>
            <span className="muted">OpenAlex</span>
            {openAlex === undefined ? (
              <span className="faint">none</span>
            ) : (
              <span className="id">{openAlex}</span>
            )}
            {copyButton("Copy OpenAlex id", openAlex, "this reference has no OpenAlex id")}
            <span className="muted">· arXiv</span>
            {arxiv === undefined ? (
              <span className="faint">none</span>
            ) : (
              <span className="id">{arxiv}</span>
            )}
          </dd>
          <dt>Cited by</dt>
          <dd className="tnum">
            {metadata.citedBy === undefined ? (
              <span className="trunc faint">—</span>
            ) : (
              <span className="trunc">
                <b>{metadata.citedBy.count}</b> · {metadata.citedBy.provider} ·{" "}
                {metadata.citedBy.asOf.slice(0, 10)}
              </span>
            )}
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label="Refresh citation counts"
              style={{ marginLeft: "auto" }}
              {...unavailable("Refreshing citation counts has no server method")}
            >
              <Icon name="refresh" />
            </button>
          </dd>
        </dl>
        {metadata.typed !== undefined && (
          <p className="note-caption">{typedCaption(metadata.typed)}</p>
        )}
      </section>

      <section className="ref-sec" aria-labelledby="abs-label">
        <h3 className="ref-label" id="abs-label">
          Abstract
        </h3>
        <p className={`abstract${open ? "" : " is-clamped"}`} id="abstract-text">
          {metadata.abstract}
        </p>
        <button
          className="btn btn-ghost btn-sm abstract-more"
          type="button"
          aria-expanded={open}
          aria-controls="abstract-text"
          {...(metadata.abstract === undefined
            ? { "aria-disabled": true, title: unavailableBecause("this reference has no abstract") }
            : {})}
          onClick={() => metadata.abstract !== undefined && setOpen(!open)}
        >
          {open ? "Show less" : "Show more"}
          <Icon name="chevron-down" />
        </button>
        <KeywordPicker
          key={detail.qualifiedRef}
          labels={metadata.keywords}
          libraryId={detail.libraryId}
          sourceId={detail.sourceId}
        />
      </section>

      <FullTextBlock detail={detail} />

      <EnrichmentBlock detail={detail} />

      <section className="ref-sec" aria-labelledby="notes-label">
        <div className="ref-label">
          <h3 id="notes-label" style={{ font: "inherit" }}>
            Notes on this reference
          </h3>
          <span className="count">—</span>
          <button
            className="btn btn-sm"
            type="button"
            {...unavailable("Notes on a reference have no server method")}
          >
            <Icon name="plus" />
            New note
          </button>
        </div>
        <ul className="note-list" />
        <p className="note-caption">
          Notes on a reference are not yet available: no server method.
        </p>
      </section>

      <section className="ref-sec" aria-labelledby="used-label">
        <h3 className="ref-label" id="used-label">
          Used in
        </h3>
        <dl className="ref-dl is-wide" style={{ marginTop: 2 }}>
          <dt>Claims</dt>
          <dd {...unavailable("Claim bindings have no server method")}>
            <span className="faint">—</span>
          </dd>
          <dt>Maps</dt>
          <dd {...unavailable("Where a reference is used in maps has no server method")}>
            <span className="faint">—</span>
          </dd>
          <dt>Manuscripts</dt>
          <dd {...unavailable("Where a reference is used in manuscripts has no server method")}>
            <span className="faint">—</span>
          </dd>
        </dl>
      </section>
    </>
  );
}
