import type { Methods } from "@gentle-science/workbench-server/protocol";
import { type ReactNode, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { Composer } from "../agent/Composer";
import { TraceItem } from "../agent/Conversation";
import { DialogCard } from "../agent/DialogCard";
import { isBusy } from "../agent/types";
import { Unavailable } from "../agent/Unavailable";
import { useConversation } from "../agent/useConversation";
import { useFollowEnd } from "../agent/useFollowEnd";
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
function SessionTranscript({ sessionId, children }: { sessionId: string; children: ReactNode }) {
  const bridge = useBridge();
  const conversation = useConversation(sessionId);
  const sessions = useRequest("agent.sessions", {});
  useEvent("agent.state", sessions.reload);
  const session = sessions.data?.sessions.find((item) => item.id === sessionId);
  const [error, setError] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);
  useFollowEnd(scroller, [conversation.items, conversation.dialogs]);
  const attempt = async (request: () => Promise<unknown>) => {
    try {
      await request();
      setError(undefined);
      return true;
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    }
  };
  return (
    <>
      <div className="dock-scroll" ref={scroller}>
        {children}
        {conversation.items.map((item) => (
          <TraceItem key={item.id} item={item} />
        ))}
        {conversation.dialogs.map((dialog) => (
          <DialogCard
            key={dialog.dialogId}
            dialog={dialog}
            busy={false}
            onAnswer={(answer) =>
              void attempt(async () => {
                await bridge.request("agent.dialog.answer", {
                  sessionId,
                  dialogId: dialog.dialogId,
                  answer,
                });
                conversation.reload();
              })
            }
          />
        ))}
        <Notice error={error ?? conversation.error ?? sessions.error} />
      </div>
      <Composer
        dock
        disabled={!session}
        working={session ? isBusy(session.state) : false}
        onSend={(text) => attempt(() => bridge.request("agent.prompt", { sessionId, text }))}
        onStop={() => undefined}
      />
    </>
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
  const coverage = new Map<string, { hits: number; missing: boolean }>();
  for (const query of run?.queries ?? [])
    for (const item of query.coverage) {
      const existing = coverage.get(item.provider);
      coverage.set(item.provider, {
        hits: (existing?.hits ?? 0) + (item.returned ?? 0),
        missing: !!existing?.missing || item.status === "inactive_no_key",
      });
    }
  const stages = (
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
          <dl className="stage-list">
            {[...coverage].map(([id, item]) => (
              <div className="stage-entry" key={id}>
                <dt>{providerNames.get(id) ?? id}</dt>
                <dd className={item.missing ? "warn" : undefined}>
                  {item.missing ? (
                    <>
                      <Icon name="alert" />
                      Skipped: no key. Add one in{" "}
                      <a href={HREF["settings-sources"]}>Settings, Data sources</a>.
                    </>
                  ) : (
                    `${item.hits} hits`
                  )}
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
              {results.filter((work) => work.library).length}. Nothing is imported until you choose.
            </dd>
          </dl>
        </Stage>
      </ol>
    </details>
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
            <Unavailable reason={status.data.reason ?? "No agent is connected."} />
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
