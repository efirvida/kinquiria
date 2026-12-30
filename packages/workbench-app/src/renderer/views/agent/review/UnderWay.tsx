import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { Icon } from "../../../ui/Icon";
import { DetailsFold, EvidenceFold, usePeople } from "./pieces";
import { type Part, partsOf, type Review } from "./review-model";

/** "4 min": how long somebody has been reading, or took. */
function Time({ part, startedAt }: { part: Part; startedAt: string }) {
  const { t } = useLingui();
  const [now, setNow] = useState(() => Date.now());
  const reading = part.state === "reading";
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [reading]);
  const from = Date.parse(part.since ?? startedAt);
  const to = reading ? now : Date.parse(part.at ?? "");
  const minutes = Math.max(1, Math.round((to - from) / 60_000));
  return (
    <span className="meta tnum rp-time">{Number.isNaN(minutes) ? "" : t`${minutes} min`}</span>
  );
}

/** The panel is reading: who has handed in and who has not; the person can go on with something else (#running). */
export function UnderWay({ review }: { review: Review }) {
  const { t } = useLingui();
  const people = usePeople(review);
  const round = review.rounds.at(-1);
  const parts = partsOf(review);
  const judging = review.step === "judges";
  const count = parts.length;
  const again = review.rounds.length > 1;
  const words = {
    waiting: t`Waiting`,
    reading: t`Reading`,
    done: judging ? t`Judgment ready` : t`Report ready`,
    missing: t`Missing`,
  };
  return (
    <>
      {review.step !== "cancelled" && (review.running || review.resumable === undefined) && (
        <p>
          {review.step === "evidence" && again ? (
            <Trans>
              You can go on working. The calculation is running again in a copy of the project, and
              then you answer what is still open.
            </Trans>
          ) : review.step === "evidence" ? (
            <Trans>
              You can go on working. The calculation is running again in a copy of the project, and
              they begin to read when it ends.
            </Trans>
          ) : judging ? (
            <Trans>
              You can go on working. When the judges have finished you will find it in{" "}
              <b>For you</b>.
            </Trans>
          ) : review.step === "second_reports" ? (
            <Trans>
              You can go on working. When everybody has read your answers you will find it in{" "}
              <b>For you</b>.
            </Trans>
          ) : (
            <Trans>
              You can go on working. When{" "}
              <Plural
                value={count}
                one="the report is"
                _2="the two reports are"
                _3="the three reports are"
                _4="the four reports are"
                _5="the five reports are"
                other="the # reports are"
              />{" "}
              ready you will find it in <b>For you</b>.
            </Trans>
          )}
        </p>
      )}
      {parts.length > 0 && (
        <ul className="rows card" aria-label={judging ? t`Judges` : t`Reviewers`}>
          {parts.map((part, at) => {
            const reviewer = review.reviewers.find(({ id }) => id === part.from);
            const judge = review.judges.find(({ id }) => id === part.from);
            const number = at + 1;
            return (
              <li key={part.from}>
                <div className="grow">
                  <p className="row-title">
                    {reviewer === undefined ? t`Judge ${number}` : people.name(reviewer.id)}
                  </p>
                  <p className="meta">
                    {part.reason ??
                      reviewer?.knows ??
                      (judge === undefined ? "" : people.modelName(judge.model.id))}
                  </p>
                </div>
                {part.state === "reading" ? (
                  <span className="sess-run">
                    <span className="adot" aria-hidden="true" />
                    {words.reading}
                  </span>
                ) : (
                  <span className={`st${part.state === "done" ? " is-on" : ""}`}>
                    {part.state === "done" && <Icon name="check-circle" />}
                    {words[part.state]}
                  </span>
                )}
                <Time part={part} startedAt={round?.startedAt ?? review.createdAt} />
              </li>
            );
          })}
        </ul>
      )}
      <EvidenceFold round={round} opened />
      <DetailsFold review={review} />
    </>
  );
}
