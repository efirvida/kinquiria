import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { go, useReviewTarget } from "../../route";
import { CHOSEN_SESSION, chooseSession } from "../../shell/useForYou";
import { Icon } from "../../ui/Icon";
import { Composer } from "./Composer";
import { NewSessionMenu } from "./NewSessionMenu";
import { ReviewPage } from "./review/ReviewPage";
import { setUpReview } from "./review/review-model";
import { SessionList } from "./SessionList";
import { SessionView } from "./SessionView";
import { StartPage } from "./StartPage";
import type { Mention } from "./types";
import { Unavailable } from "./Unavailable";
import type { ModelChoice } from "./useModels";

/** The Agent place: the sessions in the side panel, one conversation in the main area. */
export function AgentShell() {
  const { t } = useLingui();
  const bridge = useBridge();
  const status = useRequest("agent.status", {});
  const available = status.data?.available === true;
  const sessions = useRequest("agent.sessions", available ? {} : null);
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
  const [fresh, setFresh] = useState<{ onlyMySources: boolean }>();
  const [problem, setProblem] = useState<string>();

  const list = sessions.data?.sessions ?? [];
  const current =
    fresh !== undefined ? undefined : (list.find(({ id }) => id === chosen) ?? list.at(-1));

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
  const start = async (
    text: string,
    mentions: readonly Mention[],
    choice: ModelChoice | undefined,
  ): Promise<boolean> => {
    try {
      const { sessionId } = await bridge.request("agent.session.create", {
        kind: "research",
        ...choice,
        ...(fresh?.onlyMySources === true ? { grounded: {} } : {}),
      });
      await bridge.request("agent.prompt", { sessionId, text, mentions: [...mentions] });
      sessions.reload();
      chooseSession(sessionId);
      return true;
    } catch (failure) {
      setProblem(messageOf(failure));
      return false;
    }
  };

  let main = null;
  if (review !== undefined) main = <ReviewPage key={review} id={review} />;
  else if (status.data === undefined || (available && sessions.data === undefined)) {
    const error = status.error ?? sessions.error;
    main = (
      <p className="empty" role={error !== undefined ? "alert" : undefined}>
        {error ?? t`Checking the agent…`}
      </p>
    );
  } else if (!available) {
    main = (
      <>
        <Unavailable reason={status.data.reason ?? t`No agent is connected.`} />
        <div className="agent-split" />
        <Composer place="page" disabled reasonId="agent-reason" onSend={async () => false} />
      </>
    );
  } else if (current === undefined) {
    main = (
      <StartPage
        key={fresh?.onlyMySources === true ? "sources" : "all"}
        onlyMySources={fresh?.onlyMySources === true}
        onStart={start}
      />
    );
  } else {
    main = <SessionView key={current.id} session={current} />;
  }

  return (
    <>
      <aside className="sidepanel" aria-label={t`Agent side panel`}>
        <div className="panel-head">
          <h2 className="panel-title">
            <Trans>Agent</Trans>
          </h2>
        </div>
        {available && (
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
        )}
        <div className="panel-body">
          {problem !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {problem}
            </p>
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
