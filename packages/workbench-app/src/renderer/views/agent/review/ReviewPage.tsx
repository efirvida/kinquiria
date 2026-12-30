import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../../bridge/bridge";
import { AgentButton, NeedsModel, Reason } from "../../../ui/AgentModel";
import { Failure } from "../../../ui/Failure";
import { Icon } from "../../../ui/Icon";
import { clock } from "../../../ui/when";
import { Answers } from "./Answers";
import { Draft } from "./Draft";
import { Outcome } from "./Outcome";
import { isUnderWay, partsOf, type Review, shortOf, wayBack } from "./review-model";
import { UnderWay } from "./UnderWay";

/** What the page says under its title: what is reviewed, and where the review is. */
function useWhere(review: Review | undefined): string {
  const { t, i18n } = useLingui();
  if (review === undefined) return "";
  if (review.step === "draft") return t`Nothing starts until you say so.`;
  const what = shortOf(review.subject);
  const parts = partsOf(review);
  const ready = parts.filter(({ state }) => state === "done").length;
  const all = parts.length;
  const at = new Date(review.rounds.at(-1)?.finishedAt ?? review.updatedAt);
  const time = clock(at);
  const day = at.toLocaleDateString(i18n.locale, { day: "numeric", month: "short" });
  const today = at.toDateString() === new Date().toDateString();
  switch (review.step) {
    case "evidence":
      return t`${what} · Making the checks that need no opinion`;
    case "reports":
      return t`${what} · ${ready} of ${all} reports ready`;
    case "answers":
      return t`${what} · Waiting for your answers`;
    case "second_reports":
      return t`${what} · ${ready} of ${all} second reports ready`;
    case "judges":
      return t`${what} · ${ready} of ${all} judges ready`;
    case "cancelled":
      return t`${what} · Cancelled`;
    case "finished":
      return today ? t`${what} · Finished today, ${time}` : t`${what} · Finished ${day}, ${time}`;
  }
}

/** The review of an important result by a panel, one moment at a time (reviewer-panel.html, ADR-0079). */
export function ReviewPage({ id }: { id: string }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { data: review, error, reload } = useRequest("reviews.get", { id });
  useEvent("review.changed", (changed) => {
    if (changed.id === id) reload();
  });
  const [failure, setFailure] = useState<string>();
  const act = async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      setFailure(undefined);
      return true;
    } catch (problem) {
      setFailure(messageOf(problem));
      return false;
    }
  };
  const back = wayBack(id);
  const backTo =
    back.place === "files"
      ? t`Back to Files`
      : back.place === "ledger"
        ? t`Back to Claims`
        : t`Back to the session`;
  let body: ReactNode = null;
  if (review?.step === "draft") body = <Draft review={review} act={act} />;
  else if (review?.step === "answers")
    body = <Answers key={review.rounds.length} review={review} act={act} />;
  else if (review?.step === "finished") body = <Outcome review={review} act={act} />;
  else if (review !== undefined) body = <UnderWay review={review} />;
  return (
    <section className="session" aria-labelledby="rp-title">
      <header className="s-head">
        <div className="col rv-col">
          <div className="s-row">
            <a
              className="btn btn-ghost btn-icon btn-sm"
              href={back.href}
              aria-label={backTo}
              title={backTo}
            >
              <Icon name="arrow-left" />
            </a>
            <div className="s-title-wrap">
              <h1 className="s-title" id="rp-title">
                {review?.step === "draft" ? t`Have it reviewed` : t`Reviewer panel`}
              </h1>
              <p className="s-sub" id="rp-sub">
                {useWhere(review)}
              </p>
            </div>
          </div>
        </div>
      </header>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard */}
      <section className="convo" tabIndex={0} aria-label={t`Review`}>
        <div className="col rv-col">
          <div className="rp-view">
            {(failure ?? error) !== undefined && (
              <Failure>
                <Reason text={failure ?? error} />
              </Failure>
            )}
            {review?.resumable !== undefined && !review.running && (
              <div className="notice" role="status">
                <Icon name="info" />
                <span className="grow">
                  {review.resumable === "interrupted" ? (
                    <Trans>The application was closed while they were reading.</Trans>
                  ) : (
                    <Trans>Somebody did not hand in what was asked.</Trans>
                  )}
                </span>
                <AgentButton
                  className="btn btn-sm"
                  onClick={() => void act(() => bridge.request("reviews.resume", { id }))}
                >
                  {review.resumable === "interrupted" ? t`Go on` : t`Ask again`}
                </AgentButton>
              </div>
            )}
            {review !== undefined && review.step !== "finished" && review.step !== "cancelled" && (
              <NeedsModel />
            )}
            {body}
            {review !== undefined && !isUnderWay(review.step) && review.running && (
              <p className="meta" role="status">
                <Trans>Working</Trans>
              </p>
            )}
          </div>
        </div>
      </section>
    </section>
  );
}
