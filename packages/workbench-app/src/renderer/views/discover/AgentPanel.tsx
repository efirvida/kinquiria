import type { Methods } from "@kinquiria/workbench-server/protocol";
import { type ReactNode, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Unavailable, unavailable } from "../../ui/Unavailable";
import { Composer } from "../agent/Composer";
import { TraceItem } from "../agent/Conversation";
import { DialogCard } from "../agent/DialogCard";
import { SessionTranscript } from "../agent/SessionTranscript";
import { isBusy } from "../agent/types";
import { Unavailable as AgentUnavailable } from "../agent/Unavailable";
import { useConversation } from "../agent/useConversation";
import { useFollowEnd } from "../agent/useFollowEnd";
import { CitationsStages } from "./CitationsMode";
import { useCitationsPublished } from "./citations-store";
import { Notice } from "./controls";

type Run = Methods["discover.run"]["result"];
function TypedPlan({ text }: { text: string }) {
  let offset = 0;
  return (
    <>
      {text.split(/(\b(?:AND|OR|NOT)\b|[()])/).map((part) => {
        const key = `${offset}-${part}`;
        offset += part.length;
        if (/^(AND|OR|NOT)$/.test(part))
          return (
            <span key={key} className="op">
              {part}
            </span>
          );
        if (/^[()]$/.test(part))
          return (
            <span key={key} className="opt">
              {part}
            </span>
          );
        return part;
      })}
    </>
  );
}
const num = (n: number) => n.toLocaleString("en-US");
type Counts = {
  requested: number | undefined;
  returned: number | undefined;
  kept: number | undefined;
  omitted: number | undefined;
  total: number | undefined;
  /** False when any query's provider did not state its total. */
  stated: boolean;
};
const NOT_RECORDED = (
  <>
    <span aria-hidden="true">—</span>
    <span className="sr-only">not recorded</span>
  </>
);
const sum = (a: number | undefined, b: number | undefined) =>
  a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0);

/** Per provider, what each query asked, got, kept and left out, added over the run's queries (discover.html `.prov-table`). */
function ProviderTable({ rows }: { rows: readonly [string, Counts][] }) {
  return (
    <table className="prov-table" aria-label="Works per provider">
      <thead>
        <tr>
          <th scope="col">Provider</th>
          <th scope="col" title="What the search asked this provider for">
            Requested
          </th>
          <th scope="col" title="Records the provider sent and the library could read">
            Returned
          </th>
          <th scope="col" title="Records kept as results">
            Kept
          </th>
          <th scope="col" title="Returned minus kept">
            Omitted
          </th>
          <th scope="col" title="Works that match in all, when the provider states it">
            Total
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, c]) => (
          <tr key={name}>
            <th scope="row" className="is-name">
              {name}
            </th>
            {[c.requested, c.returned, c.kept, c.omitted].map((value, index) => (
              <td
                // biome-ignore lint/suspicious/noArrayIndexKey: four fixed columns
                key={index}
                className={value === undefined ? "is-none" : undefined}
              >
                {value === undefined ? NOT_RECORDED : num(value)}
              </td>
            ))}
            {c.total !== undefined && c.stated ? (
              <td>{num(c.total)}</td>
            ) : (
              <td className="is-none" title="This provider does not state a total">
                <span aria-hidden="true">—</span>
                <span className="sr-only">not stated</span>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Stage({
  n,
  title,
  summary,
  children,
}: {
  n: number;
  title: string;
  summary: string;
  children: ReactNode;
}) {
  return (
    <li>
      <details open={n === 1}>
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
type Criteria = Methods["discover.session"]["result"];
const YEARS = (c: Criteria) =>
  c.yearFrom !== undefined && c.yearTo !== undefined
    ? `${c.yearFrom} to ${c.yearTo}`
    : c.yearFrom !== undefined
      ? `from ${c.yearFrom}`
      : c.yearTo !== undefined
        ? `to ${c.yearTo}`
        : "Not set";

/** What the person set when asking, read-only (discover.html `#run-criteria`). */
function SessionCriteria({
  read,
  providerNames,
}: {
  read: { data: Criteria | undefined; error: string | undefined };
  providerNames: ReadonlyMap<string, string>;
}) {
  const c = read.data;
  const limit = c?.screenLimit;
  const used = c?.screened ?? 0;
  const names = (ids: readonly string[]) => ids.map((id) => providerNames.get(id) ?? id).join(", ");
  return (
    <details className="rd" id="run-criteria" open>
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <span className="rd-title">This session's criteria</span>
        {c && (
          <span className="end tnum">
            {limit ? `${num(used)} of ${num(limit)} screened` : `${num(used)} screened`}
          </span>
        )}
      </summary>
      {c ? (
        <dl className="stage-list">
          <dt>Include</dt>
          <dd className="is-text">{c.include ?? "Not set"}</dd>
          <dt>Exclude</dt>
          <dd className="is-text">{c.exclude ?? "Not set"}</dd>
          <dt>Screen limit</dt>
          <dd className="is-text">
            {limit ? (
              <>
                <span>
                  <b>{num(used)}</b> of <b>{num(limit)}</b> works screened ·{" "}
                  {num(Math.max(0, limit - used))} left
                </span>
                <span
                  className="progress"
                  role="progressbar"
                  aria-label="Screen limit used"
                  aria-valuemin={0}
                  aria-valuemax={limit}
                  aria-valuenow={Math.min(used, limit)}
                  aria-valuetext={`${num(used)} of ${num(limit)} works screened`}
                >
                  <span style={{ width: `${Math.min(100, (100 * used) / limit)}%` }} />
                </span>
              </>
            ) : (
              <span>
                <b>{num(used)}</b> works screened · no limit
              </span>
            )}
          </dd>
          <dt>Providers</dt>
          <dd>{c.providers?.length ? names(c.providers) : "Not set"}</dd>
          <dt>Years</dt>
          <dd>{YEARS(c)}</dd>
        </dl>
      ) : (
        read.error !== undefined && (
          <Unavailable title="This session's criteria">{read.error}</Unavailable>
        )
      )}
      <p className="sess-note">
        <Icon name="lock" />
        <span className="meta">
          Set when you asked the question. They apply to every run of this session and cannot be
          changed here.
        </span>
      </p>
    </details>
  );
}
export function AgentPanel({
  data,
  detailsOpen,
  onDetails,
  onLoad,
  sessionId,
  providerNames,
}: {
  data: Run | undefined;
  detailsOpen: boolean;
  onDetails(open: boolean): void;
  onLoad(runId: string, n: number): void;
  sessionId: string | undefined;
  providerNames: ReadonlyMap<string, string>;
}) {
  const status = useRequest("agent.status", {});
  const sessions = useRequest("agent.sessions", sessionId ? {} : null);
  useEvent("agent.state", sessions.reload);
  const session = sessions.data?.sessions.find((item) => item.id === sessionId);
  const run = data?.run;
  const results = data?.results ?? [];
  const proposals = results
    .map((work) => (work.relevance.by === "agent" ? work.relevance : work.relevance.proposal))
    .filter((item) => item !== undefined);
  const coverage = new Map<string, { hits: number; missing: boolean; counts: Counts }>();
  for (const query of run?.queries ?? [])
    for (const item of query.coverage) {
      const existing = coverage.get(item.provider);
      const before = existing?.counts;
      coverage.set(item.provider, {
        hits: (existing?.hits ?? 0) + (item.returned ?? 0),
        missing: !!existing?.missing || item.status === "inactive_no_key",
        counts: {
          requested: sum(before?.requested, item.requested),
          returned: sum(before?.returned, item.returned),
          kept: sum(before?.kept, item.kept),
          omitted: sum(before?.omitted, item.omitted),
          total: sum(before?.total, item.total),
          stated: (before?.stated ?? true) && item.total !== undefined,
        },
      });
    }
  const answered = [...coverage].filter(([, item]) => !item.missing);
  const skipped = [...coverage].filter(([, item]) => item.missing);
  const sessionCriteria = useRequest("discover.session", sessionId ? { sessionId } : null);
  useEvent("discover.changed", sessionCriteria.reload);
  useEvent("agent.state", sessionCriteria.reload);
  const citations = useCitationsPublished();
  const stages = citations.active ? (
    <CitationsStages view={citations.view} />
  ) : (
    <>
      {sessionId && <SessionCriteria read={sessionCriteria} providerNames={providerNames} />}
      <details
        className="rd"
        id="run-details"
        open={detailsOpen}
        onToggle={(event) => onDetails(event.currentTarget.open)}
      >
        <summary>
          <Icon name="chevron-right" className="twisty" />
          <span className="rd-title">Last run: stages</span>
        </summary>
        <ol className="rd-list">
          <Stage n={1} title="Plan queries" summary={`${run?.queries.length ?? 0} queries`}>
            <ol className="plan">
              {run?.queries.map((query, index) => (
                <li key={query.query}>
                  <span className="plan-n">Q{index + 1}</span>
                  <div className="plan-q">
                    <TypedPlan text={query.query} />
                  </div>
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    onClick={() => onLoad(run.id, index + 1)}
                  >
                    <Icon name="pencil" />
                    Edit in builder
                  </button>
                </li>
              ))}
            </ol>
          </Stage>
          <Stage n={2} title="Search providers" summary={`${run?.hits ?? 0} hits`}>
            {answered.length > 0 && (
              <ProviderTable
                rows={answered.map(([id, item]) => [providerNames.get(id) ?? id, item.counts])}
              />
            )}
            {run?.doiChecks ? (
              <p className="rd-doi">
                <Icon name="check-circle" />
                <span>
                  <b>DOI checks</b> · {num(run.doiChecks.requested)} requested ·{" "}
                  {num(run.doiChecks.checked)} checked · {num(run.doiChecks.cached)} cached ·{" "}
                  {num(run.doiChecks.skipped)} skipped · {num(run.doiChecks.unverified)} unverified
                </span>
              </p>
            ) : (
              run && <Unavailable title="DOI checks">This run did not record them.</Unavailable>
            )}
            <dl className="stage-list">
              {skipped.map(([id]) => (
                <div className="stage-entry" key={id}>
                  <dt>{providerNames.get(id) ?? id}</dt>
                  <dd className="warn">
                    <Icon name="alert" />
                    Skipped: no key. Add one in{" "}
                    <a href={HREF["settings-sources"]}>Settings, Data sources</a>.
                  </dd>
                </div>
              ))}
              <dt>Merged</dt>
              <dd>
                {run?.found ?? 0} unique after {Math.max(0, (run?.hits ?? 0) - (run?.found ?? 0))}{" "}
                duplicates
              </dd>
            </dl>
          </Stage>
          <Stage
            n={3}
            title="Screen relevance"
            summary={`${run?.screened ?? 0} of ${run?.found ?? 0}`}
          >
            <dl className="stage-list">
              <dt>Proposed</dt>
              <dd>
                {proposals.filter((p) => p.verdict === "relevant").length} relevant ·{" "}
                {proposals.filter((p) => p.verdict === "not_relevant").length} not relevant ·{" "}
                {proposals.filter((p) => p.verdict === "unclear").length} unclear
              </dd>
              <dt>Not assessed</dt>
              <dd>{run?.notAssessed ?? 0}</dd>
              <dt>Packet</dt>
              <dd>
                of the {proposals.length} assessed: titles-only for{" "}
                {proposals.filter((p) => p.packet === "titles_only").length}, with abstract for{" "}
                {proposals.filter((p) => p.packet === "with_abstract").length}
              </dd>
              <dt>Decided by</dt>
              <dd>agent · {run?.model}. Proposals only.</dd>
            </dl>
          </Stage>
          <Stage n={4} title="Results" summary={`${run?.found ?? 0} listed`}>
            <dl className="stage-list">
              <dt>Imported</dt>
              <dd>
                {results.filter((work) => work.library).length}. Nothing is imported until you
                choose.
              </dd>
            </dl>
          </Stage>
        </ol>
      </details>
    </>
  );
  return (
    <>
      <div className="dock-head">
        <h2>Discover</h2>
        <span className="chip chip-agent">
          <Icon name={session?.state === "working" ? "sparkle" : "check"} />
          {session?.state === "working"
            ? "Running"
            : session?.state === "needs_you"
              ? "Needs you"
              : session?.state === "error"
                ? "Error"
                : "Finished"}
        </span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Session options"
          {...unavailable("Session options menu is not defined in the mockup")}
        >
          <Icon name="more" />
        </button>
      </div>
      {sessionId ? (
        <SessionTranscript sessionId={sessionId}>{stages}</SessionTranscript>
      ) : (
        <div className="dock-scroll">
          {stages}
          {status.data?.available === false ? (
            <AgentUnavailable reason={status.data.reason ?? "No agent is connected."} />
          ) : (
            <p className="empty">Start a new session to write to the agent.</p>
          )}
        </div>
      )}
      {!sessionId && (
        <Composer
          dock
          disabled
          {...(status.data?.available ? { hint: "Start a new session first." } : {})}
          reasonId="agent-reason"
          working={false}
          onSend={async () => false}
          onStop={() => undefined}
        />
      )}
    </>
  );
}
