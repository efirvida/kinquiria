import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { useBridge, useRequest } from "../../../bridge/bridge";
import { listOf } from "../../../i18n/list";
import { saySentence } from "../../../i18n/server-said";
import { HREF } from "../../../route";
import { AgentButton, useAgentModel, useHasModel } from "../../../ui/AgentModel";
import { Icon } from "../../../ui/Icon";
import { MenuButton } from "../../../ui/Menu";
import { SharedError, usePeople } from "./pieces";
import { ReviewerDialog } from "./ReviewerDialog";
import { type Review, type Reviewer, type Subject, setUpReview, wayBack } from "./review-model";
import { useSubjects } from "./useSubjects";

type Act = (work: () => Promise<unknown>) => Promise<boolean>;
/** The panels being chosen now: one question to the model for each, however often the page is drawn. */
const choosing = new Set<string>();

/** "about 9 calls and 120,000 tokens", or from the least to the most. */
function useCost(review: Review): string | undefined {
  const { t, i18n } = useLingui();
  const { calls, tokens } = review.before ?? {};
  if (calls === undefined || tokens === undefined) return undefined;
  const say = (n: number) =>
    // An estimate from the length of the texts: two figures are all it is worth.
    Number(n.toPrecision(2)).toLocaleString(i18n.locale);
  const [least, most, from, to] = [calls.least, calls.most, say(tokens.least), say(tokens.most)];
  return calls.most === calls.least
    ? t`Calls to models: ${least}. About ${from} tokens.`
    : t`Calls to models: ${least} to ${most}. From ${from} to ${to} tokens.`;
}

/** What is reviewed: its sentence or its name, and what the reviewers are given with it. */
function WhatIsReviewed({ review, act }: { review: Review; act: Act }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const subjects = useSubjects();
  const { id, kind, title } = review.subject;
  const frozen = review.before?.frozen ?? [];
  const has = (role: string) => frozen.some((item) => item.role === role && item.given !== "not");
  const given = listOf([
    ...(has("data") ? [t`its data`] : []),
    ...(has("code") ? [t`its code`] : []),
    ...(has("source") ? [t`its sources`] : []),
  ]);
  const cut = listOf(frozen.filter((item) => item.given !== "whole").map((item) => item.title));
  const names = {
    claim: t`Claim ${id}`,
    manuscript: t`Manuscript ${id}`,
    data: t`Data ${id}`,
    calculation: t`Calculation ${id}`,
  };
  const name = names[kind];
  const change = (subject: Subject) =>
    void act(async () => {
      await setUpReview(bridge, subject);
      await bridge.request("reviews.discard", { id: review.id });
    });
  return (
    <div className="rp-block">
      <h2 className="rp-h">
        <Trans>What is reviewed</Trans>
      </h2>
      <p className="claim-statement">{title.replace(/\.$/, "")}.</p>
      <p className="meta">
        {given === "" ? `${name}.` : t`${name}, with ${given}.`}{" "}
        {cut !== "" && `${t`Not given whole: ${cut}.`} `}
        <MenuButton
          className="btn btn-ghost btn-sm"
          label={t`What is reviewed`}
          rows={() =>
            subjects.map((one) => ({
              label: one.label,
              radio: "end" as const,
              checked: one.subject.kind === kind && one.subject.id === id,
              run: () => change(one.subject),
            }))
          }
        >
          {t`Change…`}
        </MenuButton>
      </p>
      <RunFirst review={review} act={act} />
    </div>
  );
}

/** What runs again before anyone reads, and the case with a known result that runs with it (ADR-0079 decision 5). */
function RunFirst({ review, act }: { review: Review; act: Act }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { kind } = review.subject;
  const asks = kind === "claim" || kind === "calculation";
  const scripts = useRequest("scripts.list", asks ? {} : null);
  const notebooks = useRequest("notebook.list", asks ? {} : null);
  const { knownCase } = review;
  const names = listOf((review.before?.runs ?? []).filter((path) => path !== knownCase));
  const files = [...(scripts.data?.scripts ?? []), ...(notebooks.data?.notebooks ?? [])]
    .map(({ path }) => path)
    .filter((path) => path !== review.subject.id);
  const choose = (path: string) =>
    void act(() => bridge.request("reviews.edit", { id: review.id, knownCase: path }));
  return (
    <>
      {names !== "" && (
        <p className="meta">
          {t`Before anyone reads, this is run again in a copy of the project: ${names}.`}
        </p>
      )}
      {asks && files.length > 0 && (
        <p className="meta">
          {knownCase === undefined ? t`Known case: none.` : t`Known case: ${knownCase}.`}{" "}
          <MenuButton
            className="btn btn-ghost btn-sm"
            label={t`Known case`}
            rows={() => [
              {
                label: t`None`,
                radio: "end" as const,
                checked: knownCase === undefined,
                run: () => choose(""),
              },
              ...files.map((path) => ({
                label: path,
                radio: "end" as const,
                checked: path === knownCase,
                run: () => choose(path),
              })),
            ]}
          >
            {knownCase === undefined ? t`Choose…` : t`Change…`}
          </MenuButton>
          <br />
          {t`A script or a notebook that repeats a case whose result is known, and stops with an error when it does not come out.`}
        </p>
      )}
    </>
  );
}

/** Choosing what is reviewed, how thoroughly and by whom; nothing is asked of a reviewer yet (reviewer-panel.html#new). */
export function Draft({ review, act }: { review: Review; act: Act }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const models = useRequest("routing.get", { scope: "project" });
  const { name, model } = usePeople(review);
  const cost = useCost(review);
  const { id, level, reviewers, before } = review;
  const [working, setWorking] = useState(false);
  /** The model is asked for a panel, which takes seconds: the level can be another one meanwhile. */
  const [proposing, setProposing] = useState(false);
  const busy = working || proposing;
  const [asked, setAsked] = useState<Reviewer | "new">();
  const doing = async (work: () => Promise<unknown>) => {
    setWorking(true);
    const done = await act(work);
    setWorking(false);
    return done;
  };
  // A panel is suggested for the subject when there is nobody in it: one question to the agent's model.
  const suggest = async () => {
    if (choosing.has(id)) return;
    choosing.add(id);
    setProposing(true);
    await act(() => bridge.request("reviews.propose", { id }));
    choosing.delete(id);
    setProposing(false);
  };
  const agent = useAgentModel();
  const hasModel = useHasModel();
  const alone = level === "panel" && reviewers.length === 0;
  const wanted = useRef(alone);
  useEffect(() => {
    if (agent.state !== "ready") return;
    if (alone && wanted.current) void suggest();
    wanted.current = !alone;
  });
  const save = (list: readonly (Omit<Reviewer, "id"> & { id?: string })[]) =>
    bridge.request("reviews.edit", { id, reviewers: [...list] });
  const readers = reviewers.length;
  const levels = [
    ["second_look", t`Second look`, t`One reviewer. It is one opinion.`],
    [
      "review",
      t`Review`,
      <Plural
        key="review"
        value={level === "review" ? readers : 2}
        _2="Two reviewers on the same questions."
        other="# reviewers on the same questions."
      />,
    ],
    ["panel", t`Panel`, t`Several specialists, your answer, and judges.`],
  ] as const;
  const problem = before?.problem;
  return (
    <>
      <WhatIsReviewed review={review} act={act} />
      <div className="rp-block">
        <h2 className="rp-h" id="rp-level">
          <Trans>How thoroughly</Trans>
        </h2>
        <div className="rp-levels" role="radiogroup" aria-labelledby="rp-level">
          {levels.map(([value, head, what]) => (
            <label key={value} className="choice">
              <input
                type="radio"
                name="rp-level"
                value={value}
                checked={level === value}
                disabled={working}
                onChange={() =>
                  void doing(() => bridge.request("reviews.edit", { id, level: value }))
                }
              />
              <span>
                <b>{head}</b>
                <span className="meta">
                  {what}
                  {level === value && cost !== undefined && ` ${cost}`}
                </span>
              </span>
            </label>
          ))}
        </div>
      </div>
      {level === "panel" && (hasModel || readers > 0) && (
        <div className="rp-block" id="rp-who">
          <h2 className="rp-h">
            <Trans>Who reads it</Trans>
          </h2>
          <p className="meta">
            <Trans>
              Suggested for this subject. Each one reads everything and writes a report, without
              seeing the others.
            </Trans>
          </p>
          {alone && agent.state === "ready" && (
            <p className="meta" role="status">
              {busy ? t`Choosing who reads it…` : t`Nobody was suggested.`}
            </p>
          )}
          {readers > 0 && (
            <ul className="rows card" aria-label={t`Reviewers`} id="rp-people">
              {reviewers.map((one) => (
                <li key={one.id}>
                  <div className="grow">
                    <p className="row-title">{one.name}</p>
                    <p className="meta">
                      {one.knows.replace(/\.$/, "")} · {model(one.id)}
                    </p>
                  </div>
                  <div className="acts">
                    <AgentButton
                      className="btn btn-ghost btn-icon btn-sm"
                      aria-label={t`Edit ${name(one.id)}`}
                      title={t`Edit`}
                      disabled={busy}
                      onClick={() => setAsked(one)}
                    >
                      <Icon name="pencil" />
                    </AgentButton>
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      type="button"
                      aria-label={t`Remove ${name(one.id)}`}
                      title={t`Remove`}
                      disabled={busy}
                      onClick={() => {
                        wanted.current = false;
                        void doing(() => save(reviewers.filter((other) => other.id !== one.id)));
                      }}
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="msg-actions">
            <AgentButton
              className="btn btn-sm"
              disabled={busy || readers >= 5}
              title={readers >= 5 ? t`A panel has five reviewers at most.` : undefined}
              onClick={() => setAsked("new")}
            >
              <Icon name="plus" />
              {t`Add a speciality…`}
            </AgentButton>
          </div>
        </div>
      )}
      <SharedError review={review} />
      {problem !== undefined && !busy && (
        <p className="meta" id="rp-problem">
          {saySentence(problem.text, problem.values)}
        </p>
      )}
      <div className="msg-actions rp-end">
        <AgentButton
          className="btn btn-primary"
          id="rp-start"
          disabled={busy || problem !== undefined}
          aria-describedby={problem === undefined ? undefined : "rp-problem"}
          onClick={() => void doing(() => bridge.request("reviews.start", { id }))}
        >
          {t`Start the review`}
        </AgentButton>
        <a
          className="btn"
          href={wayBack(id).href}
          onClick={() => void act(() => bridge.request("reviews.discard", { id }))}
        >
          {t`Cancel`}
        </a>
      </div>
      {asked !== undefined && (
        <ReviewerDialog
          reviewer={asked === "new" ? undefined : asked}
          models={models.data?.rows.find(({ kind }) => kind === "reviewing")?.models.value ?? []}
          onCancel={() => setAsked(undefined)}
          onSave={async (next) => {
            await save(
              asked === "new"
                ? [...reviewers, next]
                : reviewers.map((one) => (one.id === asked.id ? { ...next, id: one.id } : one)),
            );
            setAsked(undefined);
          }}
        />
      )}
    </>
  );
}
