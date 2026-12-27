import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Reason } from "../../ui/AgentModel";
import { Asking } from "../../ui/Asking";
import { dayOf } from "../../ui/day";
import { Icon } from "../../ui/Icon";
import { type DockTab, LedgerDock } from "./LedgerDock";
import {
  answersIn,
  BLANK,
  isBlank,
  type NamedClaim,
  type Plan,
  type PlanAnswers,
  type PlanVersion,
} from "./study-plan-model";

/** How long after the last key the draft is kept. */
const SAVE_MS = 600;

type AnswerId = keyof PlanAnswers;
interface Ask {
  readonly id: AnswerId;
  readonly asks: string;
  readonly help?: string;
  readonly rows: number;
}
/** The six questions, in the order they are read. */
function useAsks(): readonly Ask[] {
  const { t } = useLingui();
  return [
    {
      id: "question",
      asks: t`What do you want to find out?`,
      help: t`One question that the study can answer.`,
      rows: 2,
    },
    {
      id: "expects",
      asks: t`What do you expect to find?`,
      help: t`One thing on each line. Each claim can say later which one it answers.`,
      rows: 4,
    },
    {
      id: "measures",
      asks: t`What do you measure, and how many?`,
      help: t`The outcome, its unit, and how many specimens, people or runs.`,
      rows: 3,
    },
    {
      id: "analysis",
      asks: t`How will you analyse it?`,
      help: t`The model or the test, and what is compared with what.`,
      rows: 3,
    },
    {
      id: "excludes",
      asks: t`What will you leave out, and why?`,
      help: t`The rule to drop a measurement, written before you see it.`,
      rows: 2,
    },
    { id: "wrong", asks: t`What would show that you are wrong?`, rows: 2 },
  ];
}

function PlanForm({
  answers,
  onAnswers,
}: {
  answers: PlanAnswers;
  onAnswers(next: PlanAnswers): void;
}) {
  return useAsks().map(({ id, asks, help, rows }) => (
    <div className="sp-q" key={id}>
      <label className="field-label" htmlFor={`sp-${id}`}>
        {asks}
      </label>
      <textarea
        className="textarea"
        id={`sp-${id}`}
        rows={rows}
        value={id === "expects" ? answers.expects.join("\n") : answers[id]}
        onChange={({ target: { value } }) =>
          onAnswers({ ...answers, [id]: id === "expects" ? value.split("\n") : value })
        }
      />
      {help !== undefined && <p className="field-help">{help}</p>}
    </div>
  ));
}

function ClaimLink({ claim, onOpen }: { claim: NamedClaim; onOpen(id: string): void }) {
  return (
    <a
      className="mono"
      href={HREF.ledger}
      title={claim.text}
      onClick={(event) => {
        event.preventDefault();
        onOpen(claim.id);
      }}
    >
      {claim.id}
    </a>
  );
}

function FixedPlan({ version, onOpen }: { version: PlanVersion; onOpen(id: string): void }) {
  const { t } = useLingui();
  const none = <p className="sp-none">{t`Not said.`}</p>;
  return useAsks().map(({ id, asks }) => (
    <section className="sp-q" aria-label={asks} key={id}>
      <h2>{asks}</h2>
      {id !== "expects" ? (
        version[id] === "" ? (
          none
        ) : (
          <p>{version[id]}</p>
        )
      ) : version.expects.length === 0 ? (
        none
      ) : (
        <ul className="sp-expects">
          {version.expects.map((one) => (
            <li key={one.id}>
              {one.text}
              <span className="meta">
                {one.claims.length === 0
                  ? t`No claim yet`
                  : one.claims.map((claim, at) => (
                      <span key={claim.id}>
                        {at > 0 && ", "}
                        <ClaimLink claim={claim} onOpen={onOpen} />
                      </span>
                    ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  ));
}

/** The versions of the plan, and the claims that do not follow from it. */
function PlanPanel({
  plan,
  shown,
  onShow,
  onOpen,
}: {
  plan: Plan;
  shown: number | undefined;
  onShow(version: number): void;
  onOpen(id: string): void;
}) {
  const { t } = useLingui();
  const { versions, found, unsaid } = plan;
  if (versions.length === 0)
    return (
      <p className="lg-nothing">
        {t`Fix the plan to see here its versions and the claims that were not in it.`}
      </p>
    );
  const claims = (title: string, list: readonly NamedClaim[]) =>
    list.length > 0 && (
      <section aria-label={title}>
        <h2 className="ref-label">{title}</h2>
        <ul className="sp-side">
          {list.map((claim) => (
            <li key={claim.id}>
              <ClaimLink claim={claim} onOpen={onOpen} /> {claim.text}
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <>
      <section aria-label={t`Versions`}>
        <h2 className="ref-label">{t`Versions`}</h2>
        <ul className="sp-side">
          {versions.map(({ version, at, by, byYou, reason }) => {
            const who = byYou === true ? t`you` : by;
            return (
              <li key={version}>
                <div className="lg-sec">
                  <span>
                    {t`Version ${version}`}
                    <span className="meta">, {t`${dayOf(at)}, by ${who}`}</span>
                  </span>
                  {version !== shown && (
                    <button
                      className="btn btn-sm btn-ghost"
                      type="button"
                      aria-label={t`See version ${version}`}
                      onClick={() => onShow(version)}
                    >
                      {t`See`}
                    </button>
                  )}
                </div>
                {reason !== undefined && <p>{reason}</p>}
              </li>
            );
          })}
        </ul>
      </section>
      {claims(t`Found on the way`, found)}
      {claims(t`Claims that do not say it`, unsaid)}
    </>
  );
}

/** Asks before the plan is fixed, and says what is already kept. */
function FixPlan({
  results,
  onFix,
  onCancel,
}: {
  results: number;
  onFix(): Promise<unknown>;
  onCancel(): void;
}) {
  const { t } = useLingui();
  return (
    <Asking
      title={t`Fix the plan?`}
      note={t`It is kept as it is now, with the date and your name. You can still change it later: each version stays, with the reason of the change.`}
      go={t`Fix the plan`}
      onCancel={onCancel}
      onGo={onFix}
    >
      {results > 0 && (
        <p className="notice">
          <Icon name="info" />
          <span>
            {results === 1
              ? t`1 of your results is already kept. The plan will say so.`
              : t`${results} of your results are already kept. The plan will say so.`}
          </span>
        </p>
      )}
    </Asking>
  );
}

/** What was kept before a version was fixed: the first one is the plan, and each later one is named. */
function KeptBefore({ version: { version, results } }: { version: PlanVersion }) {
  const { t } = useLingui();
  if (results === 0) return null;
  const said =
    version === 1
      ? results === 1
        ? t`1 of your results was kept before this plan was fixed.`
        : t`${results} of your results were kept before this plan was fixed.`
      : results === 1
        ? t`1 of your results was kept before version ${version} was fixed.`
        : t`${results} of your results were kept before version ${version} was fixed.`;
  return (
    <p className="notice">
      <Icon name="info" />
      <span>{said}</span>
    </p>
  );
}

/** Keeps the draft a moment after the last key, and at once when the page is left. */
function useDraft(onWritten: (next: PlanAnswers) => void) {
  const bridge = useBridge();
  const [saved, setSaved] = useState(true);
  const [failure, setFailure] = useState<string>();
  const waiting = useRef<PlanAnswers>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const plan = waiting.current;
    waiting.current = undefined;
    if (plan === undefined) return;
    try {
      await bridge.request("plan.save", { plan });
      setFailure(undefined);
      if (waiting.current === undefined) setSaved(true);
    } catch (error) {
      setFailure(messageOf(error));
    }
  }, [bridge]);
  useEffect(() => () => void flush(), [flush]);
  return {
    saved,
    failure,
    write(next: PlanAnswers) {
      onWritten(next);
      setSaved(false);
      waiting.current = next;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_MS);
    },
    /** What is still waiting is not written after the plan was fixed. */
    drop() {
      clearTimeout(timer.current);
      waiting.current = undefined;
    },
  };
}

interface Drawn {
  readonly standing: string;
  readonly action?: ReactNode;
  readonly body: ReactNode;
}
/** The frame of the page: where the plan stands, the one thing to do with it, and the plan. */
function PlanFrame({ standing, action, body }: Drawn) {
  const { t } = useLingui();
  return (
    <main className="main lg-main" aria-label={t`Study plan`}>
      <h1 className="sr-only">{t`Study plan`}</h1>
      <div className="toolbar" role="toolbar" aria-label={t`Study plan actions`}>
        <span className="meta" role="status">
          {standing}
        </span>
        <span className="grow" />
        {action}
      </div>
      <section
        className="table-scroll sp-scroll"
        aria-label={t`Study plan`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        tabIndex={0}
      >
        <div className="sp">{body}</div>
      </section>
    </main>
  );
}

function DraftPlan({
  plan,
  written,
  onWritten,
}: {
  plan: Plan;
  written: PlanAnswers | undefined;
  onWritten(next: PlanAnswers): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const draft = useDraft(onWritten);
  const answers = written ?? plan.draft ?? BLANK;
  const [asking, setAsking] = useState(false);
  const { saved, failure } = draft;
  return (
    <>
      <PlanFrame
        standing={isBlank(answers) ? t`Not written yet` : saved ? t`Draft, saved` : t`Draft`}
        action={
          <button
            className="btn btn-sm btn-primary"
            type="button"
            disabled={answers.question.trim() === ""}
            onClick={() => setAsking(true)}
          >
            {t`Fix the plan…`}
          </button>
        }
        body={
          <>
            {failure !== undefined && (
              <p className="notice is-error" role="alert">
                <Icon name="alert" />
                <Reason text={failure} />
              </p>
            )}
            <p className="sp-lead">
              {t`Write it before you look at the data. Later, each claim can say whether you planned to look for it or found it on the way.`}
            </p>
            <PlanForm answers={answers} onAnswers={draft.write} />
          </>
        }
      />
      {asking && (
        <FixPlan
          results={plan.results}
          onCancel={() => setAsking(false)}
          onFix={async () => {
            await bridge.request("plan.fix", { plan: answers });
            draft.drop();
          }}
        />
      )}
    </>
  );
}

function ChangePlan({ version, onDone }: { version: PlanVersion; onDone(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [answers, setAnswers] = useState<PlanAnswers>(() => answersIn(version));
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const why = useRef<HTMLInputElement>(null);
  const next = version.version + 1;
  useEffect(() => document.getElementById("sp-question")?.focus(), []);
  const save = async () => {
    if (reason.trim() === "") return why.current?.focus();
    setBusy(true);
    setFailure(undefined);
    try {
      await bridge.request("plan.fix", { plan: answers, reason });
      onDone();
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
    }
  };
  return (
    <PlanFrame
      standing={t`Changing version ${version.version}`}
      body={
        <>
          <PlanForm answers={answers} onAnswers={setAnswers} />
          <div className="sp-q">
            <label className="field-label" htmlFor="sp-why">
              {t`Why does the plan change?`}
            </label>
            <input
              className="input"
              id="sp-why"
              ref={why}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          {failure !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              <Reason text={failure} />
            </p>
          )}
          <div className="sp-acts">
            <button className="btn" type="button" onClick={onDone}>
              {t`Cancel`}
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => void save()}
            >
              {t`Fix version ${next}`}
            </button>
          </div>
        </>
      }
    />
  );
}

/**
 * The plan of the study (study-plan.html, ADR-0092): six questions answered before the data are looked at, fixed with a date.
 * A fixed plan is never written over, and the page judges nothing: it says what was kept before, and which claims follow.
 */
export function StudyPlan({
  plan,
  failure,
  written,
  onWritten,
  onOpenClaim,
}: {
  plan: Plan | undefined;
  failure: string | undefined;
  /** What was typed since the plan was read: it is not lost when the person looks at another list. */
  written: PlanAnswers | undefined;
  onWritten(next: PlanAnswers): void;
  onOpenClaim(id: string): void;
}) {
  const { t } = useLingui();
  const [dock, setDock] = useState<DockTab>("claim");
  const [seen, setSeen] = useState<number>();
  const [changing, setChanging] = useState(false);
  const newest = plan?.versions[0];
  const shown = plan?.versions.find(({ version }) => version === seen) ?? newest;
  const old = shown !== newest;
  return (
    <>
      {plan === undefined ? (
        <PlanFrame
          standing={failure === undefined ? t`Loading…` : ""}
          body={
            failure !== undefined && (
              <p className="notice is-error" role="alert">
                <Icon name="alert" />
                <Reason text={failure} />
              </p>
            )
          }
        />
      ) : shown === undefined ? (
        <DraftPlan plan={plan} written={written} onWritten={onWritten} />
      ) : changing ? (
        <ChangePlan version={shown} onDone={() => setChanging(false)} />
      ) : (
        <PlanFrame
          standing={
            plan.versions.length === 1
              ? t`Fixed on ${dayOf(shown.at)}`
              : t`Version ${shown.version}, fixed on ${dayOf(shown.at)}`
          }
          action={
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => (old ? setSeen(undefined) : setChanging(true))}
            >
              {old ? t`See the current plan` : t`Change the plan…`}
            </button>
          }
          body={
            <>
              <KeptBefore version={shown} />
              <FixedPlan version={shown} onOpen={onOpenClaim} />
            </>
          }
        />
      )}
      <LedgerDock
        name={t`About the plan`}
        about={t`the study plan`}
        context={
          plan === undefined ? undefined : "About the plan of the study (study_plan reads it)"
        }
        hint={t`Ask me about this plan: what is not said yet, or which claims do not follow from it.`}
        shown={dock}
        onShow={setDock}
      >
        {plan !== undefined && (
          <PlanPanel
            plan={plan}
            shown={shown?.version}
            onShow={(version) => {
              setChanging(false);
              setSeen(version === newest?.version ? undefined : version);
            }}
            onOpen={onOpenClaim}
          />
        )}
      </LedgerDock>
    </>
  );
}
