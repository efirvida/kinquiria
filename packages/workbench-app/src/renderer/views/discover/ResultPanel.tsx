import { type ReactNode, useState } from "react";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { KeywordPicker } from "../library/KeywordPicker";
import { useCitationsPublished } from "./citations-store";
import type { DiscoverHandle } from "./DiscoverContainer";
import { useDiscoverSelection } from "./selection";
import { type Found, NO_LIBRARY } from "./types";

const words = { relevant: "Relevant", not_relevant: "Not relevant", unclear: "Unclear" } as const;
type Judgment = NonNullable<Found["relevance"]["proposal"]>;
function JudgmentBlock({
  judgment,
  person = false,
}: {
  judgment: Partial<Judgment>;
  person?: boolean;
}) {
  const verdict = judgment.verdict;
  return (
    <div className={`rel-block${person ? " is-you" : ""}`}>
      <div className="rel-block-head">
        <Icon name={person ? "user" : "sparkle"} />
        {person ? "Your judgment" : "Proposed by the agent"}
      </div>
      <p className="rel-verdict">
        <Icon
          name={
            !person
              ? "sparkle"
              : verdict === "relevant"
                ? "check-circle"
                : verdict === "unclear"
                  ? "help-circle"
                  : "ban"
          }
          className={!person ? "ico-agent" : ""}
        />
        {verdict && words[verdict]}
      </p>
      <p className="rel-reason">{judgment.reason}</p>
      <dl className="rel-dl">
        <dt>Decided by</dt>
        <dd>{person ? "you" : `agent · ${judgment.model ?? ""}`}</dd>
        {!person && (
          <>
            <dt>Packet</dt>
            <dd>
              <b>{judgment.packet === "titles_only" ? "titles only" : "with abstract"}</b>
            </dd>
          </>
        )}
        <dt>Date</dt>
        <dd className="tnum">{judgment.ts?.replace("T", " ").replace(/\.\d+Z$/, "")}</dd>
      </dl>
    </div>
  );
}

const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
const safeLink = (url: string | undefined): string | undefined =>
  url !== undefined && /^https?:\/\//i.test(url) ? url : undefined;

/** Everything the provider said about the work, with nothing left out that it said. */
function Details({ work }: { work: Found }) {
  const d = work.details ?? {};
  const rows: [string, ReactNode][] = [];
  const add = (label: string, value: ReactNode | undefined | false) => {
    if (value !== undefined && value !== false && value !== "") rows.push([label, value]);
  };
  /** The value as text, with a link beside it whose name does not depend on the value. */
  const opening = (text: string, url: string | undefined, label: string) => (
    <>
      {text}
      {url !== undefined && (
        <a
          className="btn btn-ghost btn-icon btn-sm"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          title={label}
        >
          <Icon name="external" />
        </a>
      )}
    </>
  );
  add("DOI", work.doi && opening(work.doi, `https://doi.org/${work.doi}`, "Open DOI in browser"));
  add(
    "arXiv",
    work.arxiv && opening(work.arxiv, `https://arxiv.org/abs/${work.arxiv}`, "Open on arXiv"),
  );
  add("Link", safeLink(d.url) && opening(host(d.url as string), d.url, "Open the provider’s page"));
  add("Venue", work.venue);
  add("Year", work.year);
  add("Publisher", d.publisher);
  add("Volume", d.volume);
  add("Pages", d.pages);
  add("ISSN", d.issn);
  add("Type", [d.entryType, d.sourceType].filter(Boolean).join(" · "));
  add("Language", d.language);
  add("Cited by", d.citations === undefined ? undefined : String(d.citations));
  add("Length", d.pageCount === undefined ? undefined : `${d.pageCount} pages`);
  add("Retracted", d.retracted === true ? "Yes: this work was retracted" : undefined);
  add("Subjects", d.subjects?.join(" · "));
  add("Fields", d.fieldsOfStudy?.join(" · "));
  add("Funders", d.funders?.join(" · "));
  add("Provider id", d.providerId);
  return (
    <section className="ref-sec" aria-labelledby="rs-det">
      <h3 className="ref-label" id="rs-det">
        Details
      </h3>
      <dl className="ref-dl is-wide" id="rs-dl">
        {rows.map(([label, value]) => (
          <div className="ref-dl-row" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="meta" id="rs-doi-note" hidden={work.doiStatus !== "unverified"}>
        <Icon name="alert" />
        The DOI registry did not answer: its DOI is not verified.
      </p>
      {d.authors !== undefined && (
        <ul className="meta authors-detail" aria-label="Authors with their ORCID and affiliations">
          {d.authors.map((author) => (
            <li key={author.name}>
              <b>{author.name}</b>
              {author.orcid && safeLink(author.orcid) && (
                <>
                  {" · "}
                  <a href={author.orcid} target="_blank" rel="noopener noreferrer">
                    ORCID
                  </a>
                </>
              )}
              {author.affiliations && ` · ${author.affiliations.join("; ")}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Whether a copy of the full text is known to be open, and where it would come from. */
function Access({ work }: { work: Found }) {
  const urls = work.access.pdfUrls.filter((url) => safeLink(url) !== undefined);
  return (
    <section className="ref-sec" aria-labelledby="rs-ft">
      <h3 className="ref-label" id="rs-ft">
        Full text
      </h3>
      {work.access.open ? (
        <>
          <p className="meta">
            <Icon name="check" /> An open copy is known
            {work.library ? "" : ". Import the work to get it"}.
          </p>
          {urls.length > 0 && (
            <ul className="meta" aria-label="Open copies">
              {urls.map((url) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    {host(url)}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="meta">No open copy is known from the providers.</p>
      )}
      {work.library && (
        <p className="meta">It is in your library: open its reference there to get the file.</p>
      )}
    </section>
  );
}

/** The Result tab in Citations: one citing work, the library articles it cites, and the one action. */
function CitingResult({
  work,
  handle,
  canImport,
  working,
  providerNames,
}: {
  work: Found | undefined;
  handle: DiscoverHandle | null;
  canImport: boolean;
  working: boolean;
  providerNames: ReadonlyMap<string, string>;
}) {
  const [more, setMore] = useState(false);
  const inLibrary = !!work?.library;
  const cites = work?.citing?.cites ?? [];
  const provider = work?.providers?.[0];
  const name = (id: string) => providerNames.get(id) ?? (id === "openalex" ? "OpenAlex" : id);
  const rows: [string, ReactNode][] = [];
  if (work?.doi)
    rows.push([
      "DOI",
      <>
        {work.doi}
        <a
          className="btn btn-ghost btn-icon btn-sm"
          href={`https://doi.org/${work.doi}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open DOI in browser"
          title="Open DOI in browser"
        >
          <Icon name="external" />
        </a>
      </>,
    ]);
  if (work?.venue) rows.push(["Venue", work.venue]);
  if (work?.year) rows.push(["Year", work.year]);
  if (work?.details?.citations !== undefined)
    rows.push(["Cited by", `${work.details.citations}${provider ? ` · ${name(provider)}` : ""}`]);
  return (
    <>
      <div className="dock-head">
        <h2>Result</h2>
        <span className={`st st-sm ${inLibrary ? "is-on" : "is-off"}`} id="rs-lib">
          <Icon name={inLibrary ? "check" : "circle-dashed"} />
          {inLibrary ? "In library" : "Not in library"}
        </span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="More actions"
          {...unavailable("More actions menu is not defined in the mockup")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll ref-scroll" id="rs-body">
        <section className="ref-sec" aria-labelledby="rs-title">
          <h3 className="ref-title" id="rs-title">
            {work?.title}
          </h3>
          <p className="meta" id="rs-meta" style={{ marginTop: 4 }}>
            {[work?.authors?.join(", "), work?.venue, work?.year].filter(Boolean).join(" · ")}
          </p>
          <p
            className={`abstract${work?.abstract && !more ? " is-clamped" : ""}`}
            id="rs-abs"
            style={{ marginTop: 8 }}
          >
            {work?.abstract ?? "No abstract from the providers."}
          </p>
          <p className="meta" id="rs-abs-by">
            {work?.abstract && provider ? `Abstract from ${name(provider)}` : ""}
          </p>
          {work?.abstract && (
            <button
              className="btn btn-ghost btn-sm abstract-more"
              type="button"
              id="rs-more"
              aria-expanded={more}
              aria-controls="rs-abs"
              onClick={() => setMore(!more)}
            >
              {more ? "Show less" : "Show more"}
              <Icon name="chevron-down" size="sm" />
            </button>
          )}
        </section>
        <section className="ref-sec" aria-labelledby="rs-cites">
          <h3 className="ref-label" id="rs-cites">
            Cites in your library <span className="count">{cites.length}</span>
          </h3>
          <ul className="cit-cites" aria-label="Library articles this work cites">
            {cites.map((article) => (
              <li key={article.sourceId}>
                <span className="cit-article">{article.title}</span>
                {article.doi && <span className="meta mono">{article.doi}</span>}
              </li>
            ))}
          </ul>
        </section>
        <section className="ref-sec" aria-labelledby="rs-det">
          <h3 className="ref-label" id="rs-det">
            Details
          </h3>
          <dl className="ref-dl is-wide" id="rs-dl">
            {rows.map(([label, value]) => (
              <div className="ref-dl-row" key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="ref-sec" aria-labelledby="rs-q">
          <h3 className="ref-label" id="rs-q">
            Found by
          </h3>
          <p className="meta" id="rs-found">
            {(work?.providers ?? []).map(name).join(" and ")} · from the DOIs of {cites.length} of
            your articles.
          </p>
        </section>
      </div>
      <div className="dock-foot" id="rs-foot">
        <button
          className="btn btn-primary"
          type="button"
          id="rs-import"
          disabled={!work || inLibrary || working}
          aria-busy={working || undefined}
          {...(!canImport ? unavailable(NO_LIBRARY) : {})}
          onClick={() => {
            if (work && canImport) void handle?.importWork(work.key);
          }}
        >
          <Icon name={working ? "refresh" : "download"} />
          {working ? "Importing…" : "Import"}
        </button>
        <span className="grow" />
        <span className="meta" id="rs-foot-note">
          {inLibrary ? "Already in the library." : "Nothing is imported until you choose."}
        </span>
      </div>
    </>
  );
}

export function ResultPanel({
  handle,
  canImport,
  queries,
  providerNames,
}: {
  handle: DiscoverHandle | null;
  /** False when no library in the path accepts imports. */
  canImport: boolean;
  queries: number;
  providerNames: ReadonlyMap<string, string>;
}) {
  const selection = useDiscoverSelection();
  const work = selection.works.find((item) => item.key === selection.selected);
  const relevance = work?.relevance;
  const proposal = relevance?.by === "agent" ? relevance : relevance?.proposal;
  const person = relevance?.by === "person";
  const inLibrary = !!work?.library;
  const found = work?.foundBy[0];
  const [more, setMore] = useState(false);
  const working = work !== undefined && selection.busy.has(work.key);
  const citations = useCitationsPublished();
  if (citations.active && citations.view?.blocked === "no-doi")
    return (
      <>
        <div className="dock-head">
          <h2>Result</h2>
          <span className="st st-sm is-off" id="rs-lib">
            <Icon name="circle-dashed" />
            Not in library
          </span>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="More actions"
            {...unavailable("More actions menu is not defined in the mockup")}
          >
            <Icon name="more" />
          </button>
        </div>
        <div className="dock-scroll" id="rs-empty">
          <p className="cit-note is-warn">
            <Icon name="alert" />
            <span>No citing work to show. No article in the library has a DOI to ask about.</span>
          </p>
        </div>
      </>
    );
  if (citations.active && (work?.citing || citations.view))
    return (
      <CitingResult
        work={work?.citing ? work : undefined}
        handle={handle}
        canImport={canImport}
        working={working}
        providerNames={providerNames}
      />
    );
  return (
    <>
      <div className="dock-head">
        <h2>Result</h2>
        <span className={`st st-sm ${inLibrary ? "is-on" : "is-off"}`} id="rs-lib">
          <Icon name={inLibrary ? "check" : "circle-dashed"} />
          {inLibrary ? "In library" : "Not in library"}
        </span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="More actions"
          {...unavailable("More actions menu is not defined in the mockup")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll ref-scroll">
        <section className="ref-sec" aria-labelledby="rs-title">
          <h3 className="ref-title" id="rs-title">
            {work?.title}
          </h3>
          <p className="meta" id="rs-meta">
            {[work?.authors?.join(", "), work?.venue, work?.year].filter(Boolean).join(" · ")}
          </p>
          <p className={`abstract${work?.abstract && !more ? " is-clamped" : ""}`} id="rs-abs">
            {work?.abstract ??
              (proposal?.packet === "titles_only"
                ? "No abstract from the providers; the agent saw the title only."
                : "No abstract from the providers.")}
          </p>
          {work?.abstract && (
            <button
              className="btn btn-ghost btn-sm abstract-more"
              type="button"
              aria-expanded={more}
              aria-controls="rs-abs"
              onClick={() => setMore(!more)}
            >
              {more ? "Show less" : "Show more"}
              <Icon name="chevron-down" size="sm" />
            </button>
          )}
        </section>
        <section className="ref-sec" aria-labelledby="kw-label">
          <h3 className="ref-label" id="kw-label">
            Keywords
          </h3>
          <KeywordPicker
            key={work?.key ?? "empty"}
            labels={work?.details?.keywords ?? []}
            discover
            {...(work?.library
              ? { libraryId: work.library.libraryId, sourceId: work.library.sourceId }
              : {})}
            {...(work ? { workKey: work.key } : {})}
          />
        </section>
        {work && <Details work={work} />}
        {work && <Access work={work} />}
        <section className="ref-sec" aria-labelledby="rs-rel">
          <h3 className="ref-label" id="rs-rel">
            Relevance to the question
          </h3>
          <div id="rs-relblock">
            {person && <JudgmentBlock judgment={relevance} person />}
            {proposal && <JudgmentBlock judgment={proposal} />}
            {!person && !proposal && (
              <div className="rel-block is-none">
                <p className="rel-reason">
                  No judgment yet. Judge it below, or ask the agent to screen it.
                </p>
              </div>
            )}
            {proposal && (
              <p className="meta proposal-note">
                Nothing is decided until you do. Your judgment replaces the proposal and is kept
                beside it.
              </p>
            )}
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup is a div with role group; a fieldset would change its look */}
          <div className="rel-decide" role="group" aria-label="Your judgment">
            <span className="field-label">Your judgment</span>
            <div className="seg">
              {(["relevant", "not_relevant", "unclear"] as const).map((verdict) => (
                <button
                  key={verdict}
                  type="button"
                  disabled={!work}
                  aria-pressed={person && relevance.verdict === verdict}
                  onClick={() => work && void handle?.judge(work.key, verdict)}
                >
                  {words[verdict]}
                </button>
              ))}
            </div>
          </div>
        </section>
        <section className="ref-sec" aria-labelledby="rs-q">
          <h3 className="ref-label" id="rs-q">
            {work?.reached ? "Reached by" : "Found by"}
          </h3>
          <p className="meta" id="rs-found">
            {work?.reached
              ? `${work.reached.citedBy ? `Cited by ${work.reached.citedBy} of your seeds` : `Cites ${work.reached.cites} of your seeds`} · depth ${work.reached.depth}. Reaching it is not relevance.`
              : found
                ? (work?.foundBy ?? [])
                    .map(
                      (item) =>
                        `Query ${item.query} of ${queries} · ${providerNames.get(item.provider) ?? item.provider}`,
                    )
                    .join("; ")
                : ""}
          </p>
        </section>
      </div>
      <div className="dock-foot">
        <button
          className="btn btn-primary"
          type="button"
          id="rs-import"
          disabled={!work || inLibrary || working}
          aria-busy={working}
          {...(!canImport ? unavailable(NO_LIBRARY) : {})}
          onClick={() => {
            if (work && canImport) void handle?.importWork(work.key);
          }}
        >
          <Icon name={working ? "refresh" : work?.reached ? "check" : "download"} />
          {working
            ? work?.reached
              ? "Accepting…"
              : "Importing…"
            : work?.reached
              ? "Accept as seed"
              : "Import"}
        </button>
        <button
          className="btn"
          type="button"
          disabled={!work || working}
          onClick={() => work && void handle?.judge(work.key, "not_relevant")}
        >
          Skip
        </button>
        <span className="grow" />
        {!work?.reached && relevance?.by === "agent" && proposal?.packet === "titles_only" && (
          <button
            className="btn btn-ghost btn-ask"
            type="button"
            id="rs-reassess"
            disabled={!work || working}
            onClick={() => work && void handle?.reassess(work.key)}
          >
            <Icon name="sparkle" />
            Re-assess with abstract
          </button>
        )}
      </div>
    </>
  );
}
