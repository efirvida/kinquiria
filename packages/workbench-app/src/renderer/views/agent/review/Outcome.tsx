import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useBridge } from "../../../bridge/bridge";
import { listOf } from "../../../i18n/list";
import { saySentence } from "../../../i18n/server-said";
import { goClaim, HREF } from "../../../route";
import { AgentButton, useHasModel } from "../../../ui/AgentModel";
import { Ask } from "../../../ui/Ask";
import { Icon } from "../../../ui/Icon";
import {
  DetailsFold,
  EvidenceFold,
  MinorFold,
  PointsAt,
  ReportsFold,
  Said,
  SharedError,
  usePeople,
} from "./pieces";
import type { Review } from "./review-model";
import { together } from "./together";

type Letter = NonNullable<Review["outcome"]>;
type OpenConcern = Letter["open"][number];

/** A concern that is still open, or several that say the same: each keeps who holds it and what the judges say of it. */
function StillOpen({
  group,
  review,
}: {
  group: readonly [OpenConcern, ...OpenConcern[]];
  review: Review;
}) {
  const { t } = useLingui();
  const { name } = usePeople(review);
  const [concern] = group;
  const raisers = group.map(({ raisedBy }) => raisedBy);
  const others = [...new Set(group.flatMap(({ heldBy }) => heldBy))]
    .filter((id) => !raisers.includes(id))
    .map(name);
  const by = listOf(raisers.map(name));
  const judgments = group.flatMap((one) => one.judgments);
  const judges = new Set(judgments.map(({ from }) => from)).size;
  const with_ = listOf(others);
  const count = review.reviewers.length - raisers.length;
  const positions = {
    concern_stands: ["s-refuted", t`The concern stands`],
    answer_supported: ["s-supported", t`The answer is supported`],
    cannot_be_settled: ["s-inconclusive", t`Cannot be settled`],
  } as const;
  const round = review.rounds.find(({ number }) => number === concern.round);
  return (
    <div className="card rp-open">
      <p className="row-title">{concern.title}</p>
      <p className="meta">
        {by}.{" "}
        {others.length > 0
          ? t`Also held by ${with_}.`
          : count > 0 &&
            group.every(({ said }) => said.length > 0) && (
              <Plural
                value={count}
                one="The other one does not hold it."
                _2="The other two do not hold it."
                _3="The other three do not hold it."
                _4="The other four do not hold it."
                other="The other # do not hold it."
              />
            )}
      </p>
      <PointsAt concern={concern} round={round} />
      <Said group={group} name={name} />
      {judgments.length > 0 && (
        <>
          <h3 className="rp-h3">
            <Plural
              value={judges}
              one="One judge read the reports, your answer and the evidence"
              _2="Two judges read the reports, your answer and the evidence"
              _3="Three judges read the reports, your answer and the evidence"
              other="# judges read the reports, your answer and the evidence"
            />
          </h3>
          <ul className="rp-list" aria-label={t`Judges`}>
            {group
              .flatMap(({ id, judgments: given }) => given.map((one) => ({ id, one })))
              .map(({ id, one }) => (
                <li key={`${id} ${one.from}`}>
                  <span className={`dot ${positions[one.position][0]}`} />
                  <span className="grow">
                    {positions[one.position][1]}
                    <span className="meta">
                      {one.reason}
                      {one.quote !== undefined && ` “${one.quote}”`}
                    </span>
                  </span>
                </li>
              ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** What is kept of the review in the ledger; the person says so (ADR-0079, "First version"). */
function Record({ review, act }: { review: Review; act: Act }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [left, setLeft] = useState(false);
  const { id, subject, recorded, outcome } = review;
  if (subject.kind !== "claim") return null;
  const claim = subject.id;
  const open = outcome?.open.length ?? 0;
  if (recorded !== undefined || left)
    return (
      <p className="saved-line is-answer" role="status">
        <Icon name={recorded === undefined ? "minus-circle" : "check-circle"} />
        <span>
          {recorded === undefined ? (
            <Trans>Rejected. The review stays in this session.</Trans>
          ) : (
            <Trans>
              Recorded on{" "}
              <a className="cite" href={HREF.ledger} onClick={() => goClaim(claim)}>
                {claim}
              </a>
              , with <Plural value={open} one="# concern open" other="# concerns open" />
            </Trans>
          )}
        </span>
      </p>
    );
  return (
    <section className="proposal" aria-labelledby="rp-record">
      <div className="proposal-head">
        <Icon name="sparkle" className="ico-agent" />
        <span className="label">{t`Agent proposes`}</span>
        <span className="what">{t`what to keep of this review`}</span>
        <span className="when" />
      </div>
      <h2 className="note-title" id="rp-record">
        {t`Record the review on ${claim}?`}
      </h2>
      <p className="note-body">
        <Trans>Every report is kept as its own check, also where they disagree.</Trans>{" "}
        {open > 0 && (
          <Plural
            value={open}
            one="The open concern stays on the claim until it is settled."
            other="The open concerns stay on the claim until they are settled."
          />
        )}
      </p>
      <div className="card-actions">
        <button
          className="btn btn-primary"
          type="button"
          onClick={() => void act(() => bridge.request("reviews.record", { id }))}
        >
          {t`Accept`}
        </button>
        <button className="btn" type="button" onClick={() => setLeft(true)}>
          {t`Reject`}
        </button>
      </div>
    </section>
  );
}

type Act = (work: () => Promise<unknown>) => Promise<boolean>;

/** What the panel leaves, like the letter of an editor: what is open and with whom, never a score (#outcome). */
export function Outcome({ review, act }: { review: Review; act: Act }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { name } = usePeople(review);
  const [asking, setAsking] = useState(false);
  const hasModel = useHasModel();
  const letter = review.outcome;
  if (letter === undefined) return null;
  const round = review.rounds.at(-1);
  const stillOpen = together(letter.open, review.subject.kind) as [OpenConcern, ...OpenConcern[]][];
  const wereSettled = together(letter.settled, review.subject.kind) as [
    Letter["settled"][number],
    ...Letter["settled"][number][],
  ][];
  const open = stillOpen.length;
  const settled = wereSettled.length;
  const agreed = {
    design: {
      yes: t`the design can answer the question`,
      partly: t`the design answers the question only in part`,
      no: t`the design cannot answer the question`,
      cannot_tell: t`it cannot be told whether the design answers the question`,
    },
    analysis: {
      yes: t`the analysis supports the conclusion`,
      partly: t`the analysis supports the conclusion only in part`,
      no: t`the analysis does not support the conclusion`,
      cannot_tell: t`it cannot be told whether the analysis supports the conclusion`,
    },
  };
  const both = listOf(letter.agreed.map(({ question, holds }) => agreed[question][holds]));
  const missing = {
    report: t`no report`,
    second_report: t`no answer to what you wrote`,
    judgments: t`no judgment`,
  };
  const judged = [
    ...letter.notJudged.map(({ text, from }) => ({ key: `${from} ${text}`, text })),
    ...letter.missing.map(({ from, what, reason }) => ({
      key: `${from} ${what}`,
      text: `${review.reviewers.some(({ id }) => id === from) ? name(from) : t`A judge`}: ${missing[what]}. ${reason}`,
    })),
  ];
  const said = review.revision?.reason;
  const reason = said && saySentence(said.text, said.values);
  return (
    <>
      <p>
        <b>
          {open === 0 ? (
            <Trans>No major concern is open.</Trans>
          ) : (
            <Plural
              value={open}
              one="One major concern is still open."
              _2="Two major concerns are still open."
              _3="Three major concerns are still open."
              other="# major concerns are still open."
            />
          )}
        </b>
        {settled > 0 && (
          <>
            {" "}
            <Plural
              value={settled}
              one="One was settled with your answers."
              _2="Two were settled with your answers."
              _3="Three were settled with your answers."
              other="# were settled with your answers."
            />
          </>
        )}
        {both !== "" && ` ${t`The reviewers agree that ${both}.`}`}
      </p>
      {open > 0 && (
        <section className="rp-block">
          <h2 className="rp-h">
            <Trans>Still open</Trans>
          </h2>
          {stillOpen.map((group) => (
            <StillOpen key={group[0].id} group={group} review={review} />
          ))}
        </section>
      )}
      {settled > 0 && (
        <section className="rp-block">
          <h2 className="rp-h">
            <Trans>Settled with your answers</Trans>
          </h2>
          <ul className="rows card">
            {wereSettled.map((group) => {
              const last = group.flatMap(
                ({ raisedBy, said }) => said.find(({ from }) => from === raisedBy) ?? [],
              );
              return (
                <li key={group[0].id}>
                  <div className="grow">
                    <p className="row-title">{group[0].title}</p>
                    {last.map(({ from, reason }) => (
                      <p key={from} className="meta">
                        “{reason}”
                      </p>
                    ))}
                  </div>
                  <span className="st is-on">
                    <Icon name="check-circle" />
                    {last.length > 0 && last.every(({ stance }) => stance === "changed_my_mind")
                      ? t`Changed their mind`
                      : t`Resolved`}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {judged.length > 0 && (
        <section className="rp-block">
          <h2 className="rp-h">
            <Trans>What nobody could judge</Trans>
          </h2>
          <ul className="rp-plain">
            {judged.map(({ key, text }) => (
              <li key={key}>{text}</li>
            ))}
          </ul>
        </section>
      )}
      <SharedError review={review} />
      <div className="ag-flow">
        <Record review={review} act={act} />
      </div>
      {open > 0 && hasModel && (
        <div className="msg-actions">
          <AgentButton
            className="btn btn-sm"
            disabled={review.revision?.allowed !== true}
            onClick={() => setAsking(true)}
          >
            <Icon name="refresh" />
            {t`Review again what is open…`}
          </AgentButton>
          {reason !== undefined && <span className="meta">{reason}</span>}
        </div>
      )}
      <MinorFold concerns={letter.minor} />
      <EvidenceFold round={round} opened={false} />
      <ReportsFold review={review} />
      <DetailsFold review={review} />
      {asking && (
        <Ask
          title={t`Review again what is open?`}
          note={t`The same reviewers see the open concerns, what changed since and your new answers.`}
          onCancel={() => setAsking(false)}
          actions={[
            { label: t`Cancel`, run: () => setAsking(false) },
            {
              label: t`Review again`,
              look: "primary",
              focus: true,
              run: () => {
                setAsking(false);
                void act(() => bridge.request("reviews.revise", { id: review.id }));
              },
            },
          ]}
        />
      )}
    </>
  );
}
