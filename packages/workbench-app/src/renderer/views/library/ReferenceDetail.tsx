import { Icon } from "../../ui/Icon";
import { StatusLabel } from "../../ui/StatusLabel";
import { FullTextAction } from "./FullTextAction";
import { SEARCHABLE } from "./LibraryTable";
import type { SourceDetail } from "./types";

const day = (stamp: string | undefined) => (stamp === undefined ? undefined : stamp.slice(0, 10));

const kb = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** `sha256:3f9a1c4e…7d21`: the algorithm, the first eight digits and the last four. */
export function hashLabel(hash: string): string {
  const [algorithm, digest] = hash.includes(":") ? hash.split(":", 2) : ["sha256", hash];
  return `${algorithm} ${digest?.slice(0, 8)}…${digest?.slice(-4)}`;
}

/** "Imported from papers/a.pdf · import I-0007 · 2026-10-25", leaving out what is not recorded. */
export function originLine(fullText: NonNullable<SourceDetail["fullText"]>): string {
  const parts = [
    fullText.retrievedFrom === undefined ? undefined : `Imported from ${fullText.retrievedFrom}`,
    fullText.importId === undefined ? undefined : `import ${fullText.importId}`,
    day(fullText.importedAt),
  ].filter((part) => part !== undefined);
  return parts.join(" · ");
}

export function ReferenceDetail({
  detail,
  error,
  copied,
  onCopy,
}: {
  detail: SourceDetail | undefined;
  error: string | undefined;
  copied: string | undefined;
  onCopy(ref: string): void;
}) {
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
  const { metadata, fullText, provenance } = detail;
  const searchable = SEARCHABLE[detail.searchable];
  return (
    <>
      <section className="ref-sec" aria-labelledby="ref-title">
        <h2 className="ref-title" id="ref-title">
          {metadata.title}
        </h2>
        {metadata.authors.length > 0 && (
          <ul className="authors" aria-label="Authors">
            {metadata.authors.map((author) => (
              <li className="author" key={author}>
                {author}
              </li>
            ))}
          </ul>
        )}
        <dl className="ref-dl is-wide">
          <dt>Reference</dt>
          <dd>
            <span className="id">{detail.qualifiedRef}</span>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label={`Copy the qualified reference ${detail.qualifiedRef}`}
              title="Copy the qualified reference"
              onClick={() => onCopy(detail.qualifiedRef)}
            >
              <Icon name="copy" />
            </button>
            {copied === detail.qualifiedRef && <span className="meta">Copied</span>}
          </dd>
          <dt>Library</dt>
          <dd>
            <span
              className="chip lib-chip"
              title={`${detail.libraryName} · id ${detail.libraryId}`}
            >
              <Icon name="library" />
              {detail.libraryName}
            </span>
          </dd>
          {metadata.venue !== undefined && (
            <>
              <dt>Venue</dt>
              <dd>
                <span className="trunc">{metadata.venue}</span>
              </dd>
            </>
          )}
          {metadata.year !== undefined && (
            <>
              <dt>Year</dt>
              <dd className="tnum">{metadata.year}</dd>
            </>
          )}
          {metadata.identifiers.map((identifier) => (
            <div className="ref-dl-row" key={`${identifier.scheme}:${identifier.value}`}>
              <dt>{identifier.scheme.toUpperCase()}</dt>
              <dd>
                <span className="id">{identifier.value}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {metadata.abstract !== undefined && (
        <section className="ref-sec" aria-labelledby="abs-label">
          <h3 className="ref-label" id="abs-label">
            Abstract
          </h3>
          <p className="abstract">{metadata.abstract}</p>
          {metadata.keywords.length > 0 && (
            <ul className="keywords" aria-label="Keywords">
              {metadata.keywords.map((keyword) => (
                <li className="chip" key={keyword}>
                  {keyword}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="ref-sec" aria-labelledby="ft-label">
        <div className="ref-block">
          <div className="ref-block-head">
            <h3 className="name" id="ft-label">
              Full text
            </h3>
            {fullText === null ? (
              <span className="chip">No PDF attached</span>
            ) : (
              <span className="chip">
                <Icon name="paperclip" />
                PDF attached
              </span>
            )}
          </div>
          {fullText !== null && originLine(fullText) !== "" && (
            <p className="origin">{originLine(fullText)}</p>
          )}
          <div className="search-row">
            <span id="search-label">Searchable</span>
            <StatusLabel tone={searchable.tone} icon={searchable.icon}>
              {searchable.words}
            </StatusLabel>
          </div>
          {fullText === null && (
            <FullTextAction libraryId={detail.libraryId} sourceId={detail.sourceId} />
          )}
          {fullText !== null && (
            <div className="ref-block-meta">
              <span className="hash" title={fullText.byteHash}>
                {hashLabel(fullText.byteHash)}
              </span>
              <span>{kb(fullText.bytes)}</span>
            </div>
          )}
        </div>
      </section>

      <section className="ref-sec" aria-labelledby="prov-label">
        <h3 className="ref-label" id="prov-label">
          Provenance
        </h3>
        <dl className="ref-dl is-wide">
          <dt>Source</dt>
          <dd>
            <span className="id">{provenance.sourceId}</span>
          </dd>
          <dt>Versions</dt>
          <dd>{provenance.versions.map((version) => version.versionKind).join(", ") || "none"}</dd>
          <dt>Asserted</dt>
          <dd>
            {provenance.assertions.length === 0
              ? "none"
              : `${provenance.assertions.length} ${provenance.assertions.length === 1 ? "assertion" : "assertions"}`}
          </dd>
          <dt>Imports</dt>
          <dd>{provenance.importIds.join(", ") || "none"}</dd>
        </dl>
        {provenance.assertions.length > 0 && (
          <ul className="prov-list" aria-label="Assertions">
            {provenance.assertions.map((assertion) => (
              <li key={`${assertion.scheme}:${assertion.value}:${assertion.origin}`}>
                <code>
                  {assertion.scheme} {assertion.value}
                </code>
                <span className="meta"> · {assertion.origin}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
