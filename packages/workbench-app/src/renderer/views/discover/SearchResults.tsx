import { Icon, type IconName } from "../../ui/Icon";
import { StatusLabel, type Tone } from "../../ui/StatusLabel";
import type { Found, Outcome, Provider, Search, SearchState } from "./types";

const OUTCOME: Record<Outcome["status"], { tone: Tone; icon: IconName; words: string }> = {
  ok: { tone: "on", icon: "check-circle", words: "Answered" },
  offline: { tone: "off", icon: "link-off", words: "Offline" },
  inactive_no_key: { tone: "warn", icon: "key", words: "Inactive: no key" },
  error: { tone: "error", icon: "alert", words: "Error" },
};

const count = (result: Search, status: Outcome["status"]) =>
  result.perProvider.filter((each) => each.status === status).length;

/** The one summary line, with denominators. */
export function SearchSummary({
  state,
  selected,
  total,
  noKey,
}: {
  state: SearchState;
  selected: number;
  total: number;
  noKey: number;
}) {
  if (state.state === "running") return <>Searching…</>;
  if (state.state === "failed") return <>Search failed</>;
  if (state.state === "idle") {
    return (
      <>
        Not searched yet · <b>{selected}</b> of <b>{total}</b> providers selected
        {noKey > 0 && (
          <>
            {" "}
            · <b>{noKey}</b> without a key
          </>
        )}
      </>
    );
  }
  const { result } = state;
  const offline = count(result, "offline");
  const skipped = count(result, "inactive_no_key");
  const failed = count(result, "error");
  return (
    <>
      <b>{result.results.length}</b> found · <b>{count(result, "ok")}</b> of{" "}
      <b>{result.perProvider.length}</b> providers answered
      {offline > 0 && (
        <>
          {" "}
          · <b>{offline}</b> offline
        </>
      )}
      {skipped > 0 && (
        <>
          {" "}
          · <b>{skipped}</b> inactive, no key
        </>
      )}
      {failed > 0 && (
        <>
          {" "}
          · <b>{failed}</b> failed
        </>
      )}
    </>
  );
}

function ProviderStatus({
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
              {providers.find((provider) => provider.id === outcome.id)?.name ?? outcome.id}
            </span>
            <StatusLabel tone={shown.tone} icon={shown.icon}>
              {outcome.status === "ok" ? `${outcome.count ?? 0} found` : shown.words}
            </StatusLabel>
            {outcome.reason !== undefined && <span className="meta">{outcome.reason}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function Works({ works, providers }: { works: readonly Found[]; providers: readonly Provider[] }) {
  return (
    <table className="table dc" aria-label="Works found">
      <colgroup>
        <col />
        <col className="col-library" />
        <col className="col-found-id" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Title</th>
          <th scope="col">Provider</th>
          <th scope="col">Identifier</th>
        </tr>
      </thead>
      <tbody>
        {works.map((work, index) => (
          <tr key={`${work.provider}:${work.providerId ?? index}`}>
            <td className="title-cell">
              <span className="cell-title clamp2" title={work.title}>
                {work.title ?? "Untitled"}
              </span>
              <span className="meta-line">
                {[work.year, work.authors?.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}
              </span>
            </td>
            <td>
              {providers.find((provider) => provider.id === work.provider)?.name ?? work.provider}
            </td>
            <td>{work.doi ?? work.arxiv ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function SearchResults({
  state,
  providers,
}: {
  state: SearchState;
  providers: readonly Provider[];
}) {
  switch (state.state) {
    case "idle":
      return <p className="empty">Nothing searched yet.</p>;
    case "running":
      return <p className="empty">Searching…</p>;
    case "failed":
      return (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {state.error}
        </p>
      );
    case "done": {
      const { result } = state;
      return (
        <>
          {result.status === "offline" && (
            <p className="notice">
              <Icon name="link-off" />
              <span>
                <strong>Offline: no network grant</strong>. No provider was asked; each reports why.
              </span>
            </p>
          )}
          {result.status === "ok" &&
            (result.results.length > 0 ? (
              <Works works={result.results} providers={providers} />
            ) : (
              <p className="empty">The providers that answered found nothing for this query.</p>
            ))}
          <ProviderStatus outcomes={result.perProvider} providers={providers} />
        </>
      );
    }
  }
}
