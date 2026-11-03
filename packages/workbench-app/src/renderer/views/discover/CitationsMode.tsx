import { Fragment, type ReactNode, useState } from "react";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import type { CitationsView } from "./citations-store";
import { type Found, NO_LIBRARY } from "./types";
import type { Citations } from "./useCitations";

type Provider = CitationsView["providers"][number];
const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ");
const clock = (iso: string) => iso.slice(11, 16);
const authorsOf = (work: Found) =>
  (work.authors?.length ?? 0) > 2
    ? `${work.authors?.[0]} et al.`
    : (work.authors?.join(", ") ?? "");
const THRESHOLD = (view: CitationsView) => `older than ${view.thresholdHours} hours`;

/** The provider lines of the snapshot: what each provider did the last time, and why not when it did nothing. */
function providerLines(view: CitationsView): {
  summary: string;
  lines: { text: string; warn?: true }[];
} {
  const openalex = view.providers.find((p) => p.id === "openalex");
  const others = view.providers.filter((p) => p.id !== "openalex");
  const notAsked = others.map((p) => ({
    text: `${p.name}: not asked, ${p.detail ?? "no reason given"}`,
  }));
  if (view.blocked === "no-doi")
    return {
      summary: "Providers: none asked · no DOI in the library",
      lines: [{ text: "No provider was asked: no article in the library has a DOI." }],
    };
  if (view.blocked === "no-grant")
    return {
      summary: "Providers: none asked · no network grant",
      lines: [{ text: "No provider was asked: this build has no network grant." }],
    };
  if (view.blocked === "no-key" && view.asOf === null)
    return {
      summary: "Providers: none asked · OpenAlex needs a key",
      lines: [{ text: "No provider was asked: OpenAlex refuses requests without an API key." }],
    };
  const when = view.asOf ? clock(view.asOf) : "";
  const line = (p: Provider | undefined): { text: string; warn?: true } => {
    if (p === undefined) return { text: "OpenAlex: not asked" };
    if (view.stale && view.failedAt)
      return {
        text: `${p.name}: refresh failed ${clock(view.failedAt)}, ${view.failedReason ?? "failed"}`,
        warn: true,
      };
    if (p.status === "out_of_budget")
      return {
        text: `${p.name}: out of budget, ${p.requests ?? 0} of ${p.budget ?? 0} requests used`,
        warn: true,
      };
    if (p.status === "failed")
      return { text: `${p.name}: failed ${when}, ${p.detail ?? "no reason given"}`, warn: true };
    return {
      text: `${p.name} read ${when} for ${view.asked - (p.failed ?? 0)} DOIs${p.failed ? ` · ${p.failed} not read` : ""}`,
    };
  };
  const failed = view.stale || openalex?.status === "failed" ? 1 : 0;
  const out = openalex?.status === "out_of_budget";
  const read = openalex?.status === "read" && !view.stale ? 1 : 0;
  return {
    summary: `Providers: ${read} read · ${out ? "1 out of budget" : `${failed} failed`}`,
    lines: [line(openalex), ...notAsked],
  };
}

/** The note under the snapshot line: why the refresh cannot run, or why the stored snapshot is stale. */
function noteOf(view: CitationsView): string | undefined {
  if (view.stale && view.failedAt && view.asOf)
    return `The last refresh failed at ${clock(view.failedAt)}: ${view.failedReason ?? "it failed"}. The snapshot of ${stamp(view.asOf)} stays visible and is marked stale.`;
  switch (view.blocked) {
    case "no-grant":
      return "Needs a network grant. This build cannot ask the providers, so the snapshot cannot be refreshed. The stored snapshot stays readable.";
    case "no-key":
      return "OpenAlex needs an API key and refuses keyless requests, so nothing was asked. Add your OpenAlex key in Settings, Data sources, then refresh.";
    case "budget": {
      const p = view.providers.find((item) => item.id === "openalex");
      return `OpenAlex is out of budget: the last refresh used ${p?.requests ?? view.requests} of ${p?.budget ?? view.budget} requests. Raise the request budget in Settings, Data sources, then refresh.`;
    }
    default:
      return undefined;
  }
}

export function CitationsMode({
  citations,
  works,
  selected,
  onSelect,
  onImport,
  busy,
  destination,
  error,
}: {
  citations: Citations;
  works: readonly Found[];
  selected: string | undefined;
  onSelect(key: string): void;
  onImport(work: Found): void;
  busy: ReadonlySet<string>;
  destination: string;
  error: ReactNode;
}) {
  const view = citations.data;
  const [descending, setDescending] = useState(true);
  if (!view)
    return (
      <section className="cit" id="cit" aria-label="Works that cite your library">
        <div className="res-bar" role="status">
          <span className="res-line">
            <span id="cit-counts">
              {citations.error ?? (destination ? "Reading the snapshot…" : NO_LIBRARY)}
            </span>
          </span>
        </div>
      </section>
    );
  const noDoi = view.blocked === "no-doi";
  const count = (work: Found) => work.citing?.cites.length ?? 0;
  const rows = [...works].sort((a, b) => (descending ? count(b) - count(a) : count(a) - count(b)));
  const prov = providerLines(view);
  const note = noteOf(view);
  const names = new Map(view.providers.map((p) => [p.id, p.name]));
  const off = view.blocked !== undefined;
  return (
    <section className="cit" id="cit" aria-label="Works that cite your library">
      <div className="res-bar" role="status">
        <span className="res-line">
          <span id="cit-counts">
            {noDoi ? (
              <>
                <b>0</b> of your articles with a DOI · <b>{view.withoutDoi}</b> without a DOI are
                not asked
              </>
            ) : (
              <>
                <b>{view.cited}</b> of your <b>{view.asked}</b> articles with a DOI are cited by a
                work here · <b>{view.asked - view.cited}</b> have none yet ·{" "}
                <b>{view.withoutDoi}</b> without a DOI are not asked · <b>{view.works.length}</b>{" "}
                citing works
              </>
            )}
          </span>
          <button
            className="btn btn-sm"
            type="button"
            id="cit-refresh"
            disabled={off}
            aria-busy={citations.refreshing || undefined}
            {...(off ? { "aria-disabled": true, title: view.blockedReason } : {})}
            onClick={() => void citations.refresh()}
          >
            <Icon name="refresh" />
            {citations.refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </span>
        <span className="res-line">
          <Icon name="clock" />
          <span id="cit-asof">
            {view.stale && view.asOf && view.failedAt ? (
              <>
                Snapshot read <b className="tnum">{stamp(view.asOf)}</b> · last refresh failed{" "}
                <b className="tnum">{stamp(view.failedAt)}</b>
              </>
            ) : view.asOf ? (
              <>
                As of <b className="tnum">{stamp(view.asOf)}</b> · refreshed when opened if the
                snapshot is {THRESHOLD(view)}
              </>
            ) : (
              <>No snapshot yet · refreshed when opened if the snapshot is {THRESHOLD(view)}</>
            )}
          </span>
          {view.stale && (
            <span className="st st-sm is-error" id="cit-stale">
              <Icon name="alert" />
              Stale
            </span>
          )}
        </span>
        <details className="report-prov" id="cit-prov">
          <summary>
            <Icon name="chevron-right" className="twisty" />
            <span id="cit-prov-sum">{prov.summary}</span>
          </summary>
          <ul id="cit-prov-list">
            {prov.lines.map((line) => (
              <li key={line.text} className={line.warn ? "warn" : undefined}>
                {line.warn && <Icon name="alert" />}
                {line.text}
              </li>
            ))}
          </ul>
        </details>
        {note && (
          <p className="cit-note is-warn" id="cit-note">
            <Icon name="alert" />
            <span id="cit-note-text">{note}</span>
          </p>
        )}
      </div>
      {error}
      {!noDoi && (
        <div className="table-scroll" id="cit-table-wrap">
          <table className="table is-two-line dc" aria-label="Citing works" id="cit-table">
            <colgroup>
              <col />
              <col style={{ width: 150 }} />
              <col style={{ width: 150 }} />
              <col style={{ width: 132 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Work</th>
                <th
                  scope="col"
                  aria-sort={descending ? "descending" : "ascending"}
                  title="How many of the library’s articles this work cites"
                >
                  <button
                    className="th-sort"
                    type="button"
                    id="cit-sort"
                    onClick={() => setDescending(!descending)}
                  >
                    Cites in library
                    <Icon name="sort" />
                  </button>
                </th>
                <th scope="col">Provider</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody id="cit-rows">
              {rows.map((work) => {
                const n = count(work);
                const working = busy.has(work.key);
                return (
                  <tr
                    key={work.key}
                    data-id={work.key}
                    data-cites={n}
                    aria-selected={selected === work.key}
                    tabIndex={0}
                    onClick={(e) => {
                      if (!(e.target as HTMLElement).closest("button, a")) onSelect(work.key);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.target === e.currentTarget) {
                        e.preventDefault();
                        onSelect(work.key);
                      }
                    }}
                  >
                    <td>
                      <span className="cell-lead">
                        <span className="cell-title" title={work.title}>
                          {work.title ?? "Untitled"}
                        </span>
                      </span>
                      <span className="cell-meta">
                        {[authorsOf(work), work.year, work.venue].filter(Boolean).join(" · ")}
                      </span>
                    </td>
                    <td>
                      <span className="seed" title={`Cites ${n} of your articles`}>
                        <span className="seed-n">
                          <b>{n}</b> of your articles
                        </span>
                      </span>
                    </td>
                    <td>
                      <span className="meta">
                        {(work.providers ?? []).map((id) => names.get(id) ?? id).join(", ")}
                      </span>
                    </td>
                    <td>
                      <span className="act-cell">
                        {work.library ? (
                          <span className="st st-sm is-on">
                            <Icon name="check" />
                            In library
                          </span>
                        ) : (
                          <button
                            className="btn btn-sm"
                            type="button"
                            disabled={working}
                            aria-busy={working || undefined}
                            {...(!destination ? unavailable(NO_LIBRARY) : {})}
                            onClick={() => {
                              if (destination) onImport(work);
                            }}
                          >
                            <Icon name={working ? "refresh" : "download"} />
                            {working ? "Importing…" : "Import"}
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {noDoi && (
        <p className="cit-note is-warn" id="cit-empty">
          <Icon name="alert" />
          No article in the library has a DOI to ask about. Add a DOI to an article, then refresh.
        </p>
      )}
    </section>
  );
}

function Stage({
  n,
  title,
  summary,
  open,
  children,
}: {
  n: number;
  title: string;
  summary: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <li>
      <details open={open}>
        <summary>
          <Icon name="chevron-right" className="twisty" />
          <span className="stage-n">{n}</span>
          <b>{title}</b>
          <span className="rd-sum">{summary}</span>
        </summary>
        {children}
      </details>
    </li>
  );
}

/** The Agent tab in Citations: how the last refresh went, stage by stage. */
export function CitationsStages({ view }: { view: CitationsView | undefined }) {
  const sum = view ? view.works.reduce((n, work) => n + (work.citing?.cites.length ?? 0), 0) : 0;
  return (
    <details className="rd" id="run-details" open>
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <span className="rd-title">Last refresh: stages</span>
        {view?.asOf && <span className="end tnum">{clock(view.asOf)}</span>}
      </summary>
      <ol className="rd-list">
        <Stage n={1} title="Read DOIs" summary={`${view?.asked ?? 0} asked`} open>
          <dl className="stage-list">
            <dt>Asked</dt>
            <dd>{view?.asked ?? 0} articles with a DOI</dd>
            <dt>Not asked</dt>
            <dd>{view?.withoutDoi ?? 0} articles without a DOI</dd>
          </dl>
        </Stage>
        <Stage n={2} title="Ask providers" summary="citing works, per source" open>
          <dl className="stage-list">
            {view?.providers.map((p) => (
              <Fragment key={p.id}>
                <dt>{p.name}</dt>
                <dd
                  className={
                    p.status === "out_of_budget" || p.status === "failed" ? "warn" : undefined
                  }
                >
                  {p.status === "not_asked"
                    ? `not asked: ${p.detail ?? "no reason given"}`
                    : `${p.requests ?? 0} requests · ${p.requests ?? 0} of ${p.budget ?? 0} budget${p.failed ? ` · ${p.failed} not read` : ""}`}
                </dd>
              </Fragment>
            ))}
          </dl>
        </Stage>
        <Stage n={3} title="Merge" summary={`${view?.works.length ?? 0} citing works`}>
          <dl className="stage-list">
            <dt>Merged</dt>
            <dd>
              {view?.works.length ?? 0} unique after {Math.max(0, sum - (view?.works.length ?? 0))}{" "}
              duplicates
            </dd>
            <dt>Counted</dt>
            <dd>how many of your articles each work cites, from the DOIs it lists</dd>
            {!!view?.capped && (
              <>
                <dt>Left out</dt>
                <dd>
                  {view.capped} more citing works beyond the cap of the most cited per article
                </dd>
              </>
            )}
          </dl>
        </Stage>
        <Stage n={4} title="Results" summary={`${view?.works.length ?? 0} listed`}>
          <dl className="stage-list">
            <dt>Imported</dt>
            <dd>
              {view?.works.filter((work) => work.library).length ?? 0}. Nothing is imported until
              you choose.
            </dd>
          </dl>
        </Stage>
      </ol>
    </details>
  );
}
