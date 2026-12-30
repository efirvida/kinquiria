import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode } from "react";
import { listOf } from "../../../i18n/list";
import { saySentence } from "../../../i18n/server-said";
import { goClaim, goFile, HREF } from "../../../route";
import { dollars } from "../../../ui/amounts";
import { Fold } from "../../../ui/Fold";
import { Icon } from "../../../ui/Icon";
import { clock } from "../../../ui/when";
import { useModels } from "../useModels";
import type { Concern, Holds, Report, Review, Round } from "./review-model";

/** The names of who sits on the panel, and what model plays each one. */
export function usePeople(review: Review) {
  const { t } = useLingui();
  const { nameOf } = useModels({});
  const known = new Map(review.reviewers.map((one) => [one.id, one]));
  return {
    name: (id: string) => {
      const name = known.get(id)?.name ?? id;
      // The ones that no person named: the record keeps them in English.
      const [general, number] = /^Reviewer(?: (\d+))?$/.exec(name) ?? [];
      return general === undefined
        ? name
        : number === undefined
          ? t`Reviewer`
          : t`Reviewer ${number}`;
    },
    model: (id: string) => {
      const by = known.get(id)?.by;
      return by === undefined ? "" : by.kind === "person" ? by.name : nameOf(by.model.id);
    },
    modelName: nameOf,
  };
}

/** The words a concern points at, and where they are, when they were found. */
export function PointsAt({ concern, round }: { concern: Concern; round: Round | undefined }) {
  const item = round?.frozen.find(({ id }) => id === concern.foundIn);
  const work = /\(([^()\s]+:[^()\s]+)\)$/.exec(item?.title ?? "")?.[1];
  let where: ReactNode = <Trans>These words were not found in what the reviewer read</Trans>;
  if (item !== undefined)
    where =
      item.role === "source" ? (
        work === undefined ? (
          item.title
        ) : (
          <a href={`${HREF.reader}?ref=${encodeURIComponent(work)}`}>{item.title}</a>
        )
      ) : /^C-\d+$/.test(item.title) ? (
        <a href={HREF.ledger} onClick={() => goClaim(item.title)}>
          {item.title}
        </a>
      ) : (
        <a href={HREF.files} onClick={() => goFile(item.title)}>
          {item.title}
        </a>
      );
  return (
    <>
      <blockquote className="quote">“{concern.pointsAt.text}”</blockquote>
      <p className="meta">{where}</p>
    </>
  );
}

/** What the concerns shown together say: one plainly, several each under the name of who raised it. */
export function Said({
  group,
  name,
  settles = false,
}: {
  group: readonly Concern[];
  name(id: string): string;
  settles?: boolean;
}) {
  const { t } = useLingui();
  const needed = (concern: Concern) =>
    settles && (
      <p>
        <Trans>
          <b>What would settle it:</b> {concern.settles}
        </Trans>
      </p>
    );
  if (group.length === 1)
    return group.map((concern) => (
      <Fragment key={concern.id}>
        <p>{concern.why}</p>
        {needed(concern)}
      </Fragment>
    ));
  return (
    <ul className="rp-said" aria-label={t`What each one says`}>
      {group.map((concern) => (
        <li key={concern.id}>
          <p>
            <b>{name(concern.raisedBy)}.</b> {concern.why}
          </p>
          {needed(concern)}
        </li>
      ))}
    </ul>
  );
}

/** What was looked at before anyone gave an opinion: it is nobody's opinion, and nobody can vote it away. */
export function EvidenceFold({ round, opened }: { round: Round | undefined; opened: boolean }) {
  const { t } = useLingui();
  const all = round?.evidence ?? [];
  if (all.length === 0) return null;
  const count = (outcome: string) => all.filter((one) => one.outcome === outcome).length;
  const [passed, failed, open] = [count("passed"), count("failed"), count("not_checked")];
  const words = {
    passed: ["s-supported", t`Passed`],
    failed: ["s-refuted", t`Failed`],
    not_checked: ["s-notrun", t`Not checked`],
  } as const;
  const said = [
    t`${passed} passed`,
    t`${failed} failed`,
    ...(open === 0 ? [] : [t`${open} not checked`]),
  ].join(", ");
  return (
    <Fold
      label={t`Checked before anyone gave an opinion`}
      end={<span className="meta">{said}</span>}
      opened={opened}
    >
      <ul className="rp-list" aria-label={t`Checks`}>
        {all.map((one) => (
          <li key={one.id}>
            <span className={`dot ${words[one.outcome][0]}`} />
            <span className="grow">
              {one.said === undefined
                ? one.what
                : saySentence(one.said.what.text, one.said.what.values)}
              <span className="meta">
                {one.said === undefined
                  ? one.how
                  : one.said.how.map(({ text, values }) => saySentence(text, values)).join(" ")}
              </span>
            </span>
            <span>{words[one.outcome][1]}</span>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

function ReportText({ report }: { report: Report }) {
  const { t } = useLingui();
  const holds: Record<Holds, string> = {
    yes: t`Yes.`,
    partly: t`Partly.`,
    no: t`No.`,
    cannot_tell: t`It cannot be told.`,
  };
  const lines = [
    [t`What is claimed.`, report.claimed],
    [t`Can the design answer it?`, `${holds[report.design.holds]} ${report.design.text}`],
    [t`Does the analysis support it?`, `${holds[report.analysis.holds]} ${report.analysis.text}`],
    [t`Other explanations.`, report.otherExplanations],
    [t`What is missing.`, report.missing],
    [t`What must be done.`, report.needed],
  ] as const;
  return (
    <div className="rp-text">
      {lines.map(([head, text]) => (
        <p key={head}>
          <b>{head}</b> {text}
        </p>
      ))}
    </div>
  );
}

/** The reports, whole and one by one: nothing is averaged. */
export function ReportsFold({ review }: { review: Review }) {
  const { t } = useLingui();
  const { name } = usePeople(review);
  const reports = review.reports ?? [];
  if (reports.length === 0) return null;
  return (
    <Fold
      label={
        <Plural
          value={reports.length}
          one="The report"
          _2="The two reports"
          _3="The three reports"
          _4="The four reports"
          _5="The five reports"
          other="The # reports"
        />
      }
      end={
        <span className="meta">{reports.length === 1 ? t`complete` : t`complete, one by one`}</span>
      }
    >
      {reports.map(({ from, content }) => (
        <Fold key={from} className="ref-fold rp-report" label={name(from)}>
          <ReportText report={content} />
        </Fold>
      ))}
    </Fold>
  );
}

export function MinorFold({ concerns }: { concerns: readonly Concern[] }) {
  const { t } = useLingui();
  const minor = concerns.filter(({ weight }) => weight === "minor");
  const count = minor.length;
  if (count === 0) return null;
  return (
    <Fold
      label={t`Minor concerns`}
      end={<span className="meta">{t`${count}, no answer needed`}</span>}
    >
      <ul className="rp-list">
        {minor.map((one) => (
          <li key={one.id}>
            <span className="grow">{one.title}</span>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

/** What was read, by whom, and what it has cost so far. */
export function DetailsFold({ review }: { review: Review }) {
  const { t, i18n } = useLingui();
  const { model } = usePeople(review);
  const round = review.rounds.at(-1);
  if (round === undefined) return null;
  const subject = listOf(
    round.frozen.filter(({ role }) => role === "subject").map(({ title }) => title),
  );
  const at = new Date(round.startedAt);
  const day = at.toLocaleDateString(i18n.locale, { day: "numeric", month: "short" });
  const time = clock(at);
  const read = round.frozen.filter(({ given }) => given !== "not");
  const others = read.filter(({ role }) => role !== "subject").map(({ title }) => title);
  const partial = round.frozen.filter(({ given }) => given !== "whole");
  const tokens = review.used.tokens.toLocaleString(i18n.locale);
  const cost = review.used.cost === undefined ? undefined : dollars(review.used.cost, i18n.locale);
  return (
    <Fold label={t`Details`} end={<span className="meta">{t`models, versions, cost`}</span>}>
      <dl className="ab-dl">
        <dt>
          <Trans>Subject</Trans>
        </dt>
        <dd>{t`${subject}, frozen ${day} at ${time}`}</dd>
        <dt>
          <Trans>Read by</Trans>
        </dt>
        <dd>
          {review.reviewers.map((one) => (
            <span key={one.id}>
              {one.name}: {model(one.id)}
              <br />
            </span>
          ))}
        </dd>
        <dt>
          <Trans>Saw</Trans>
        </dt>
        <dd>
          {others.length === 0 ? t`The subject.` : t`The subject, and ${listOf(others)}.`}{" "}
          <Trans>Not the agent's reasons, and not the other reports.</Trans>
          {partial.map(({ id, title, reason }) => (
            <span key={id}>
              <br />
              {title}: {reason ?? t`not whole`}
            </span>
          ))}
        </dd>
        <dt>
          <Trans>Cost so far</Trans>
        </dt>
        <dd>{cost === undefined ? t`${tokens} tokens` : t`about ${cost}, ${tokens} tokens`}</dd>
      </dl>
    </Fold>
  );
}

/** How many models take part, in words, and what their agreement does not prove (ADR-0079 decision 11). */
export function SharedError({ review }: { review: Review }) {
  const { t } = useLingui();
  const { reviewers, people, families, shared } = review.participation;
  const played = reviewers - people;
  if (played === 0) return null;
  return (
    <p className="callout is-tight">
      <Icon name="info" />
      <span>
        {played === 1 ? (
          t`One reviewer, a model. It is one opinion.`
        ) : (
          <>
            <Trans>
              <Plural
                value={played}
                _2="Two reviewers"
                _3="Three reviewers"
                _4="Four reviewers"
                _5="Five reviewers"
                other="# reviewers"
              />{" "}
              from <Plural value={families} one="# family" other="# families" /> of models. They can
              share the same mistakes: when they agree it is not proof.
            </Trans>
            {shared.map(({ family, reviewers: played }) => {
              const names = listOf(played);
              const count = played.length;
              return (
                <span key={family}>
                  {" "}
                  {t`${names} are the same family of models, ${family}, not ${count} experts.`}
                </span>
              );
            })}
          </>
        )}
      </span>
    </p>
  );
}
