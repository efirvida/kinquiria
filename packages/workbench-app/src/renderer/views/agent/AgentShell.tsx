import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { go, takePendingAsk, useReviewTarget } from "../../route";
import { CHOSEN_SESSION, chooseSession } from "../../shell/useForYou";
import { Reason, useAgentConnected, useAgentModel } from "../../ui/AgentModel";
import { Failure } from "../../ui/Failure";
import { NewSessionMenu } from "./NewSessionMenu";
import { ReviewPage } from "./review/ReviewPage";
import { setUpReview } from "./review/review-model";
import { SessionList } from "./SessionList";
import { SessionView } from "./SessionView";
import { StartPage } from "./StartPage";
import type { MessageExtras } from "./types";
import type { ModelChoice } from "./useModels";

/** The Agent place: the sessions in the side panel, one conversation in the main area. */
export function AgentShell() {
  const { t } = useLingui();
  const bridge = useBridge();
  const agent = useAgentModel();
  const connected = useAgentConnected();
  const sessions = useRequest("agent.sessions", connected ? {} : null);
  useEvent("agent.state", sessions.reload);
  useEvent("agent.sessions.changed", sessions.reload);
  // The scope or the counts of a grounded session changed: its header says so.
  useEvent("agent.scope", sessions.reload);
  useEvent("discover.changed", sessions.reload);
  const reviews = useRequest("reviews.list", {});
  useEvent("review.changed", reviews.reload);
  const review = useReviewTarget();
  const [chosen, setChosen] = useState(() => sessionStorage.getItem(CHOSEN_SESSION) ?? undefined);
  /** A new session is being written: whether it will answer only from the person's sources. */
  const [fresh, setFresh] = useState<{ onlyMySources: boolean; question?: string } | undefined>(
    () => {
      const question = takePendingAsk();
      return question === undefined ? undefined : { onlyMySources: false, question };
    },
  );
  const [problem, setProblem] = useState<string>();

  const list = sessions.data?.sessions ?? [];
  const found = list.find(({ id }) => id === chosen);
  const current = fresh !== undefined ? undefined : (found ?? list.at(-1));
  /** The chosen session that a whole reading of the list did not have: it was deleted. */
  const [gone, setGone] = useState<string>();
  // One that has just been started is not in the list yet, and another in its place would be taken for it.
  const awaited =
    fresh === undefined &&
    chosen !== undefined &&
    found === undefined &&
    chosen !== gone &&
    sessions.error === undefined;
  /** The session started here, and what to do when the list has it. */
  const started = useRef<{ readonly id: string; readonly listed: () => void }>(undefined);
  const { data, loading, error: unread } = sessions;
  useEffect(() => {
    const has = (id: string) => data?.sessions.some((one) => one.id === id) === true;
    const own = started.current;
    if (own !== undefined && (has(own.id) || unread !== undefined)) {
      started.current = undefined;
      own.listed();
    }
    if (!loading && data !== undefined)
      setGone(chosen === undefined || has(chosen) ? undefined : chosen);
  }, [data, loading, unread, chosen]);

  // Another place can choose the session too: the search box and the "For you" list.
  useEffect(() => {
    const onChosen = (event: Event) => {
      setChosen((event as CustomEvent<string>).detail);
      go("agent");
      setFresh(undefined);
      setProblem(undefined);
    };
    window.addEventListener("kinquiria-session", onChosen);
    return () => window.removeEventListener("kinquiria-session", onChosen);
  }, []);
  useEffect(() => {
    const onAsk = () => {
      const question = takePendingAsk();
      if (question === undefined) return;
      setFresh({ onlyMySources: false, question });
      setProblem(undefined);
    };
    window.addEventListener("kinquiria-ask", onAsk);
    return () => window.removeEventListener("kinquiria-ask", onAsk);
  }, []);
  const start = async (
    text: string,
    extras: MessageExtras,
    choice: ModelChoice | undefined,
    onlyMySources: boolean,
  ): Promise<boolean> => {
    try {
      const { sessionId } = await bridge.request("agent.session.create", {
        kind: "research",
        ...choice,
        ...(onlyMySources ? { grounded: {} } : {}),
      });
      await bridge.request("agent.prompt", { sessionId, text, ...extras });
      // The page of the question stays until its session can be shown.
      await new Promise<void>((listed) => {
        started.current = { id: sessionId, listed };
        sessions.reload();
      });
      chooseSession(sessionId);
      return true;
    } catch (failure) {
      setProblem(messageOf(failure));
      return false;
    }
  };

  let main = null;
  if (review !== undefined) main = <ReviewPage key={review} id={review} />;
  else if (agent.state === "unknown" || (connected && (sessions.data === undefined || awaited))) {
    const { error } = sessions;
    main = (
      <p className="empty" role={error !== undefined ? "alert" : undefined}>
        {error ?? t`Checking the agent…`}
      </p>
    );
  } else if (current === undefined) {
    main = (
      <StartPage
        key={fresh?.onlyMySources === true ? "sources" : `all ${fresh?.question ?? ""}`}
        onlyMySources={fresh?.onlyMySources === true}
        question={fresh?.question}
        onStart={start}
      />
    );
  } else {
    main = (
      <SessionView
        key={current.id}
        session={current}
        sessions={sessions.data?.sessions ?? []}
        onBranch={(id) => {
          sessions.reload();
          chooseSession(id);
        }}
      />
    );
  }

  return (
    <>
      <aside className="sidepanel" aria-label={t`Agent side panel`}>
        <div className="panel-head">
          <h2 className="panel-title">
            <Trans>Agent</Trans>
          </h2>
        </div>
        <NewSessionMenu
          onNew={(onlyMySources) => {
            setFresh({ onlyMySources });
            go("agent");
          }}
          onReview={(subject) =>
            void setUpReview(bridge, subject).then(
              () => setProblem(undefined),
              (failure) => setProblem(messageOf(failure)),
            )
          }
        />
        <div className="panel-body">
          {problem !== undefined && (
            <Failure>
              <Reason text={problem} />
            </Failure>
          )}
          <SessionList
            sessions={list}
            reviews={reviews.data?.reviews ?? []}
            selected={review ?? current?.id}
            onSelect={chooseSession}
          />
        </div>
      </aside>
      <main
        className="agent-main"
        aria-label={review === undefined ? t`Agent session` : t`Reviewer panel`}
      >
        {main}
      </main>
    </>
  );
}
