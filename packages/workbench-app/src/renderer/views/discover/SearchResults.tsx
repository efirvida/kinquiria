import { Icon, type IconName } from "../../ui/Icon";
import { StatusLabel, type Tone } from "../../ui/StatusLabel";
import { unavailable } from "../../ui/Unavailable";
import { type Found, NO_LIBRARY, type Outcome, type Provider, type Search } from "./types";

const OUTCOME: Record<Outcome["status"], { tone: Tone; icon: IconName; words: string }> = {
  ok: { tone: "on", icon: "check-circle", words: "Answered" },
  offline: { tone: "off", icon: "link-off", words: "Offline" },
  inactive_no_key: { tone: "warn", icon: "key", words: "Inactive: no key" },
  error: { tone: "error", icon: "alert", words: "Error" },
};
export function ProviderStatus({
  outcomes,
  providers,
}: {
  outcomes: readonly Outcome[];
  providers: readonly Provider[];
}) {
  return (
    <ul className="pstat" aria-label="Provider status">
      {outcomes.map((outcome) => {
        const shown = OUTCOME[outcome.status];
        return (
          <li key={outcome.id}>
            <span className="pname">
              {providers.find((p) => p.id === outcome.id)?.name ?? outcome.id}
            </span>
            <StatusLabel tone={shown.tone} icon={shown.icon}>
              {outcome.status === "ok" ? `${outcome.count ?? 0} found` : shown.words}
            </StatusLabel>
            {outcome.reason && <span className="meta">{outcome.reason}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function Relevance({ work }: { work: Found }) {
  const rel = work.relevance;
  const words =
    rel.verdict === "relevant"
      ? "Relevant"
      : rel.verdict === "not_relevant"
        ? "Not relevant"
        : rel.verdict === "unclear"
          ? "Unclear"
          : "Not assessed";
  const agent = rel.by === "agent";
  const icon: IconName = agent
    ? "sparkle"
    : rel.verdict === "relevant"
      ? "check-circle"
      : rel.verdict === "not_relevant"
        ? "ban"
        : rel.verdict === "unclear"
          ? "help-circle"
          : "circle-dashed";
  return (
    <span
      className={`rel-main${agent ? "" : rel.verdict === "relevant" ? " is-relevant" : " is-neutral"}`}
      title={
        agent
          ? `Proposed by the agent, ${rel.packet === "with_abstract" ? "with abstract" : "titles only"}`
          : rel.reason
      }
    >
      <Icon name={icon} className={agent ? "ico-agent" : ""} />
      {words}
      {agent && <span className="sr-only"> proposed by agent</span>}
      {rel.by === "person" && <span className="rel-you">you</span>}
    </span>
  );
}

export function ResultSummary({
  works,
  seeds,
  sources = false,
}: {
  works: readonly Found[];
  seeds: number;
  sources?: boolean;
}) {
  const count = (verdict: string) => works.filter((w) => w.relevance.verdict === verdict).length;
  const accepted = works.filter((w) => w.reached?.accepted).length;
  return (
    <>
      {sources ? (
        <>
          <b>{works.length}</b> candidates, ranked by how many of your {seeds} seeds link to them ·{" "}
        </>
      ) : (
        <>
          <b>{works.length}</b> found ·{" "}
        </>
      )}
      <b>{count("relevant")}</b> relevant
      {sources ? (
        <>
          {" "}
          (<b>{accepted}</b> accepted)
        </>
      ) : null}{" "}
      · <b>{count("not_relevant")}</b> not relevant{sources ? "" : " (skipped on import, listed)"} ·{" "}
      <b>{count("unclear")}</b> unclear · <b>{works.filter((w) => !w.relevance.verdict).length}</b>{" "}
      not assessed
    </>
  );
}

/** The providers that returned a work, by name: where it was found. */
export const providersOf = (work: Found, names: ReadonlyMap<string, string>): string =>
  [...new Set(work.foundBy.map((found) => names.get(found.provider) ?? found.provider))].join(", ");

export function Results({
  works,
  selected,
  onSelect,
  onImport,
  onSkip,
  busy,
  sources = false,
  destination,
  providerNames,
  hidden = [],
  showHidden = false,
}: {
  hidden?: Search["hidden"];
  showHidden?: boolean;
  works: readonly Found[];
  selected: string | undefined;
  onSelect(key: string): void;
  onImport(work: Found): void;
  onSkip(work: Found): void;
  busy: ReadonlySet<string>;
  sources?: boolean;
  destination: string;
  providerNames: ReadonlyMap<string, string>;
}) {
  return (
    <div className="table-scroll">
      <table
        className="table is-two-line dc"
        aria-label={sources ? "Expansion candidates" : "Search results"}
      >
        <colgroup>
          <col />
          {sources && <col className="disc-seeds" />}
          <col className="disc-relevance" />
          <col className="disc-actions" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{sources ? "Candidate" : "Title"}</th>
            {sources && (
              <th scope="col" title="How many of your seeds link to it">
                Seeds
              </th>
            )}
            <th scope="col" title="Relevance to the question">
              Relevance
            </th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {works.map((work) => {
            const skipped = work.relevance.verdict === "not_relevant";
            const accepted = sources && work.reached?.accepted;
            return (
              <tr
                key={work.key}
                data-id={work.key}
                className={skipped ? "is-skipped" : undefined}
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
                    {[work.year, work.venue, providersOf(work, providerNames)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </td>
                {sources && (
                  <td>
                    <span
                      className="seed"
                      title={`Cited by ${work.reached?.citedBy ?? 0} of your seeds; cites ${work.reached?.cites ?? 0} of your seeds`}
                    >
                      {!!work.reached?.citedBy && (
                        <span className="seed-n">
                          <b>{work.reached.citedBy}</b> cite it
                        </span>
                      )}
                      {!!work.reached?.cites && (
                        <span className={`seed-n${work.reached.citedBy ? " is-2" : ""}`}>
                          <b>{work.reached.cites}</b> cited by it
                        </span>
                      )}
                    </span>
                  </td>
                )}
                <td>
                  <Relevance work={work} />
                </td>
                <td>
                  <span className="act-cell">
                    {skipped ? (
                      <span className="st st-sm is-off" title="Skipped on acquisition and listed">
                        <Icon name="ban" />
                        Skipped
                      </span>
                    ) : accepted || (!sources && work.library) ? (
                      <span className="st st-sm is-on">
                        <Icon name={accepted ? "check-circle" : "check"} />
                        {accepted ? "Accepted" : "In library"}
                      </span>
                    ) : (
                      <>
                        <button
                          className={`btn btn-sm${work.relevance.verdict === "relevant" ? " btn-primary" : ""}`}
                          type="button"
                          {...(!destination ? unavailable(NO_LIBRARY) : {})}
                          disabled={busy.has(work.key)}
                          aria-busy={busy.has(work.key)}
                          title={
                            !destination
                              ? `${NO_LIBRARY}: not yet available`
                              : sources
                                ? "Accept as a seed for the next round"
                                : undefined
                          }
                          onClick={() => {
                            if (destination) onImport(work);
                          }}
                        >
                          <Icon
                            name={busy.has(work.key) ? "refresh" : sources ? "check" : "download"}
                          />
                          {busy.has(work.key)
                            ? sources
                              ? "Accepting…"
                              : "Importing…"
                            : sources
                              ? "Accept"
                              : "Import"}
                        </button>
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          type="button"
                          aria-label="Skip"
                          title="Skip"
                          disabled={busy.has(work.key)}
                          onClick={() => onSkip(work)}
                        >
                          <Icon name="x" />
                        </button>
                      </>
                    )}
                  </span>
                </td>
              </tr>
            );
          })}
          {hidden.map((work) => (
            <tr
              key={`${work.provider}:${work.doi}`}
              className="is-skipped is-invalid"
              tabIndex={0}
              hidden={!showHidden}
            >
              <td>
                <span className="cell-lead">
                  <span className="cell-title" title={work.title}>
                    {work.title ?? "Untitled"}
                  </span>
                </span>
                <span className="cell-meta">
                  {[
                    work.year,
                    work.venue,
                    providerNames.get(work.provider) ?? work.provider,
                    `DOI ${work.doi}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </td>
              {sources && <td />}
              <td>
                <span className="rel-main is-neutral">
                  <Icon name="circle-dashed" />
                  Not assessed
                </span>
              </td>
              <td>
                <span className="act-cell">
                  <span
                    className="st st-sm is-off"
                    title="The DOI is not registered, so the work cannot be imported"
                  >
                    <Icon name="alert" />
                    DOI not found
                  </span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
