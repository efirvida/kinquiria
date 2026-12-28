import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type MouseEvent, type ReactNode, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { i18n } from "../../i18n/language";
import { listOf } from "../../i18n/list";
import { passageHref } from "../../pdf/target";
import { goFile, goNotebook, HREF } from "../../route";
import { Reason } from "../../ui/AgentModel";
import { DIMENSIONS, type Dimension, OUTCOME_DOT, OUTCOME_NAME } from "../../ui/claim-words";
import { copyText } from "../../ui/clipboard";
import { dateText, dayOf } from "../../ui/day";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { baseName } from "../../ui/paths";
import { relativeTime } from "../../ui/relativeTime";
import { setUpReview } from "../agent/review/review-model";
import { DraftTag } from "./ClaimsTable";
import { type ClaimDetail, RELATIONS, standing } from "./ledger-model";
import { useRelationNames } from "./useRelationNames";

type Evidence = ClaimDetail["evidence"][number];
type Finding = ClaimDetail["findingList"][number];
type Said = ClaimDetail["comments"][number];

/** How each relation is called in the class names of the mockup. */
const REL_CLASS = { supports: "for", refutes: "against", mentions: "mentions" } as const;

/** Two facts, never one: what Lean found, and whether a person says that the theorem states the claim (ADR-0085). */
function ProofState({
  line: { target, compared },
  onCompare,
}: {
  line: Evidence;
  onCompare(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { file = "", proof } = target;
  useEvent("proofs.changed", ({ path, state }) => {
    if (path === file) setChecking(state === "checking");
  });
  if (proof === undefined) return null;
  const { state, lean, through } = proof;
  if (state === "proved") {
    const by = compared?.byYou === true ? t`you` : compared?.by;
    const at = compared?.at === undefined ? "" : relativeTime(compared.at);
    return (
      <>
        <span className="st st-sm">
          <Icon name="check-circle" />
          {t`Proved, checked by Lean ${lean}`}
        </span>
        <span className={compared?.outcome === "fail" ? "st st-sm lg-bad" : "st st-sm"}>
          <Icon
            name={
              compared === undefined
                ? "info"
                : compared.outcome === "fail"
                  ? "alert"
                  : "check-circle"
            }
          />
          {compared === undefined
            ? t`Nobody has compared it with the claim yet`
            : compared.outcome === "fail"
              ? t`States something else: ${compared.reason}`
              : t`States what the claim says, by ${by}, ${at}`}
        </span>
        <div className="card-actions">
          <button className="btn btn-sm" type="button" onClick={onCompare}>
            {compared === undefined ? t`Compare with the claim…` : t`Compare again…`}
          </button>
        </div>
      </>
    );
  }
  const list = listOf(through ?? []);
  const words = {
    gap:
      through === undefined
        ? t`It has a gap: a line says “sorry”`
        : plural(through.length, {
            one: `Rests on a gap: ${list} is not proved`,
            other: `Rests on a gap: ${list} are not proved`,
          }),
    assumes: t`It rests on something its file takes as true`,
    changed: t`The theorem changed since it was checked`,
    other: t`It is proved, and it states something else than when it was added`,
    refused: t`Lean does not accept its file`,
    lost: t`The theorem is not in its file any more`,
  }[state];
  const check = async () => {
    setFailure(undefined);
    setChecking(true);
    try {
      await bridge.request("proofs.check", { path: file });
    } catch (refusal) {
      setChecking(false);
      setFailure(messageOf(refusal));
    }
  };
  return (
    <>
      <span className="st st-sm lg-bad">
        <Icon name="alert" />
        {words}
      </span>
      {state === "changed" &&
        (checking ? (
          <p className="meta" role="status">{t`Lean checks the file…`}</p>
        ) : (
          <div className="card-actions">
            <button className="btn btn-sm" type="button" onClick={() => void check()}>
              {t`Check again`}
            </button>
          </div>
        ))}
      {failure !== undefined && (
        <p className="meta" role="alert">
          <Reason text={failure} />
        </p>
      )}
    </>
  );
}

function EvidenceItem({ line, onCompare }: { line: Evidence; onCompare(): void }) {
  const { t } = useLingui();
  const { target, page, quote, validity } = line;
  const name = target.title ?? target.id;
  const href =
    target.ref === undefined ? undefined : passageHref(target.ref, Number(page), quote ?? "");
  return (
    <div className="lg-ev">
      {quote !== undefined && <blockquote className="quote">“{quote}”</blockquote>}
      {target.notebook !== undefined ? (
        <a
          href={HREF.notebook}
          onClick={(event) => {
            event.preventDefault();
            goNotebook(target.notebook as string);
          }}
        >
          {t`Your result: ${name}`}
        </a>
      ) : target.file !== undefined ? (
        <a href={HREF.files} onClick={() => goFile(target.file as string)}>
          {target.proof === undefined ? t`Your result: ${name}` : t`Your proof: ${name}`}
        </a>
      ) : href === undefined ? (
        <span>{t`Your result: ${name}`}</span>
      ) : (
        <a href={href}>{name}</a>
      )}
      {target.proof !== undefined && <span className="meta">, {target.file}</span>}
      {target.from !== undefined && <span className="meta">, {target.from}</span>}
      {page !== undefined && <span className="meta">, {t`page ${page}`}</span>}
      {target.retracted === true && (
        <span className="st st-sm lg-bad">
          <Icon name="minus-circle" />
          {t`Retracted`}
        </span>
      )}
      <ProofState line={line} onCompare={onCompare} />
      {target.proof === undefined &&
        (validity.outcome === "fail" || validity.outcome === "inconclusive") && (
          <span className="st st-sm lg-bad" title={validity.reason}>
            <Icon name="alert" />
            {t`Not found`}
          </span>
        )}
      {target.estimate === true && (
        <span className="st st-sm" title={t`Its numbers were read from a figure, not measured.`}>
          <Icon name="info" />
          {t`Estimated`}
        </span>
      )}
      {target.newer !== undefined && (
        <p className="meta">{t`There is a newer one: ${target.newer}`}</p>
      )}
      {target.oldData !== undefined && (
        <p className="meta">{t`Made with an earlier version of ${listOf(target.oldData)}`}</p>
      )}
    </div>
  );
}

function EvidenceList({
  claim,
  onCompare,
}: {
  claim: ClaimDetail;
  onCompare(evidence: string): void;
}) {
  const { t } = useLingui();
  const label = useRelationNames();
  return RELATIONS.map((relation) => {
    const lines = claim.evidence.filter((line) => line.relation === relation);
    if (lines.length === 0 && relation === "mentions") return null;
    // Nothing against says something only when somebody looked for it.
    const searches = relation === "refutes" ? claim.searches : [];
    const none =
      relation !== "refutes"
        ? t`none recorded`
        : searches.length === 0
          ? t`none, nobody looked for it yet`
          : t`none found`;
    return (
      <div key={relation}>
        <h3 className={`lg-rel is-${REL_CLASS[relation]}`}>
          {label[relation]}
          <span className={lines.length === 0 ? "meta" : "meta tnum"}>
            {lines.length === 0 ? none : lines.length}
          </span>
        </h3>
        {lines.map((line) => (
          <EvidenceItem key={line.id} line={line} onCompare={() => onCompare(line.id)} />
        ))}
        {searches.map(({ id, by, byYou, at, where }) => {
          const who = byYou === true ? t`you` : by;
          return (
            <p
              key={id}
              className="meta"
            >{t`Looked for by ${who}, ${relativeTime(at)}: ${where}`}</p>
          );
        })}
      </div>
    );
  });
}

/** What the plan of the study has to do with a claim, as the person said (ADR-0092). */
function InPlan({ plan, onPlan }: { plan: NonNullable<ClaimDetail["plan"]>; onPlan(): void }) {
  const { expects, since = "", late } = plan;
  const open = (event: MouseEvent) => {
    event.preventDefault();
    onPlan();
  };
  return (
    <>
      <p className="lg-scope">
        {plan.is === "found" ? (
          <Trans>
            <b>Found on the way</b> it was not in the{" "}
            <a href={HREF.ledger} onClick={open}>
              plan
            </a>
          </Trans>
        ) : (
          <Trans>
            <b>Planned</b> “{expects}”, in the{" "}
            <a href={HREF.ledger} onClick={open}>
              plan
            </a>{" "}
            since {dayOf(since)}
          </Trans>
        )}
      </p>
      {late === true && (
        <p className="st st-sm lg-bad">
          <Icon name="alert" />
          <Trans>A result it rests on was kept before that.</Trans>
        </p>
      )}
    </>
  );
}

const shortDay = (at: string): string => dateText(new Date(at));

function CheckRow({
  claim,
  dimension,
  busy,
  onLook,
}: {
  claim: ClaimDetail;
  dimension: (typeof DIMENSIONS)[number];
  busy: boolean;
  onLook(): void;
}) {
  const { t } = useLingui();
  const outcome = claim.states[dimension.id];
  const { now, before } = standing(claim, dimension.id as Dimension);
  const head = (
    <>
      <span className={`dot ${OUTCOME_DOT[outcome]}`} />
      <span className="grow">{i18n._(dimension.name)}</span>
      <span className="lg-out">{i18n._(OUTCOME_NAME[outcome])}</span>
    </>
  );
  if (now === undefined || outcome === "not_run") return <li className="lg-check">{head}</li>;
  const when = now.at === undefined ? "" : `, ${relativeTime(now.at)}`;
  const who =
    now.byYou === true
      ? t`You`
      : now.exposure === "mechanical" && dimension.id === "locator-validity"
        ? t`The application, by comparing the text`
        : now.byAgent
          ? now.exposure === "blind"
            ? t`The agent, after a separate reading`
            : t`The agent`
          : now.by;
  const facts: [string, string | undefined][] = [
    [t`Why`, now.reason],
    [t`Limits`, now.limitations.join(" ") || undefined],
    [t`Who`, `${who}${when}`],
    [
      t`Saw`,
      now.exposure === "mechanical" || now.byYou === true
        ? undefined
        : now.exposure === "blind"
          ? t`Only the claim and its evidence`
          : t`Also the reasons given before`,
    ],
    [t`On`, t`version ${now.revision ?? claim.revision}`],
    [
      t`Before`,
      before === undefined
        ? undefined
        : [
            i18n._(OUTCOME_NAME[before.outcome]),
            before.revision === undefined ? undefined : t`version ${before.revision}`,
            before.at === undefined ? undefined : shortDay(before.at),
          ]
            .filter((part) => part !== undefined)
            .join(", "),
    ],
  ];
  return (
    <li>
      <details>
        <summary className="lg-check">{head}</summary>
        <dl className="lg-dl">
          {facts.map(
            ([name, value]) =>
              value !== undefined && (
                <div key={name} style={{ display: "contents" }}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
        {now.older === true && (
          <div className="card-actions">
            <button className="btn btn-sm" type="button" disabled={busy} onClick={onLook}>
              {t`Check again`}
            </button>
          </div>
        )}
      </details>
    </li>
  );
}

const STEP = { open: "circle-dot", addressed: "circle-half", confirmed: "check-circle" } as const;

/** One thing that was said about the claim, and where it stands. */
function Comment({
  who,
  status,
  text,
  step,
  children,
}: {
  who: string;
  status: Finding["status"];
  text: string;
  step?: string | undefined;
  /** What can be done with it. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const word = { open: t`Open`, addressed: t`Answered`, confirmed: t`Closed` }[status];
  return (
    <article className="lg-finding" aria-label={t`Comment by ${who}, ${word.toLowerCase()}`}>
      <div className="lg-f-top">
        <b>{who}</b>
        <span className={`st st-sm lg-st-${status}`}>
          <Icon name={STEP[status]} />
          {word}
        </span>
      </div>
      <p>{text}</p>
      {step !== undefined && <p className="meta">{step}</p>}
      {children && <div className="card-actions">{children}</div>}
    </article>
  );
}

/** What a failed check says about the claim: open, answered by a later version, or closed by another check of it. */
function FailedCheck({ finding, onEdit }: { finding: Finding; onEdit(): void }) {
  const { t } = useLingui();
  const who = finding.byYou === true ? t`You` : finding.byAgent ? t`The agent` : finding.by;
  const { raisedOn, confirmedOn, at } = finding;
  const step =
    finding.status === "confirmed" && confirmedOn !== undefined
      ? t`checked again in version ${confirmedOn}`
      : finding.status === "addressed" && raisedOn !== undefined
        ? t`said of version ${raisedOn}, which has changed since`
        : at === undefined
          ? undefined
          : relativeTime(at);
  return (
    <Comment who={who} status={finding.status} text={finding.reason} step={step}>
      {finding.status === "open" && (
        <button className="btn btn-sm btn-ghost" type="button" onClick={onEdit}>
          {t`Edit the claim…`}
        </button>
      )}
    </Comment>
  );
}

/** What a person said: they answer it, close it, and open it again. */
function PersonComment({
  comment,
  busy,
  onMark,
  onEdit,
}: {
  comment: Said;
  busy: boolean;
  onMark(status: Said["status"]): void;
  onEdit(): void;
}) {
  const { t } = useLingui();
  const mark = (status: Said["status"], label: string, ghost = false) => (
    <button
      className={`btn btn-sm${ghost ? " btn-ghost" : ""}`}
      type="button"
      disabled={busy}
      onClick={() => onMark(status)}
    >
      {label}
    </button>
  );
  return (
    <Comment
      who={comment.byYou === true ? t`You` : comment.by}
      status={
        ({ open: "open", answered: "addressed", closed: "confirmed" } as const)[comment.status]
      }
      text={comment.text}
      step={relativeTime(comment.at)}
    >
      {comment.status === "open" ? (
        <>
          {mark("answered", t`Mark as answered`)}
          <button className="btn btn-sm btn-ghost" type="button" onClick={onEdit}>
            {t`Edit the claim…`}
          </button>
        </>
      ) : (
        <>
          {comment.status === "answered" && mark("closed", t`Close`)}
          {mark("open", t`Open again`, true)}
        </>
      )}
    </Comment>
  );
}

/** The line under the comments where the person writes one. */
function SayBox({ busy, onSay }: { busy: boolean; onSay(text: string): Promise<boolean> }) {
  const { t } = useLingui();
  const [text, setText] = useState("");
  const say = async () => {
    if (text.trim() !== "" && !busy && (await onSay(text))) setText("");
  };
  return (
    <div className="lg-say">
      <label className="sr-only" htmlFor="say">
        {t`Comment on this claim`}
      </label>
      <input
        className="input"
        id="say"
        maxLength={2000}
        placeholder={t`Comment on this claim`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") void say();
        }}
      />
      <button className="btn btn-sm" type="button" onClick={() => void say()}>
        {t`Add`}
      </button>
    </div>
  );
}

function UsedIn({ id }: { id: string }) {
  const { t } = useLingui();
  const uses = useRequest("ledger.claim.uses", { id }).data;
  const rows = [
    ...(uses?.manuscripts ?? []).map(({ path, places }) => {
      const name = baseName(path);
      return {
        path,
        text: plural(places, { one: `${name}, # place`, other: `${name}, # places` }),
      };
    }),
    ...(uses?.maps ?? []).map((path) => {
      const name = baseName(path).replace(/\.canvas$/, "");
      return { path, text: t`${name}, map` };
    }),
  ];
  return (
    <Fold
      label={t`Used in`}
      end={<span className="meta">{rows.length === 0 ? t`nowhere yet` : rows.length}</span>}
    >
      <ul className="lg-hist">
        {rows.map(({ path, text }) => (
          <li key={path} title={path}>
            {text}
          </li>
        ))}
      </ul>
    </Fold>
  );
}

function History({ claim }: { claim: ClaimDetail }) {
  const { t } = useLingui();
  const versions = [...claim.versions].reverse().map(({ revision, by, byYou, at }) => {
    const who = byYou === true ? t`you` : by;
    const when = relativeTime(at);
    return {
      key: String(revision),
      text:
        revision > 1
          ? t`Version ${revision}: the text or its limits changed, ${when}`
          : t`Accepted by ${who}, version 1, ${when}`,
    };
  });
  const made =
    claim.status !== "draft"
      ? undefined
      : claim.drafter === undefined
        ? t`Written by you`
        : claim.stagedAt === undefined
          ? t`Drafted by the agent`
          : t`Drafted by the agent, ${relativeTime(claim.stagedAt)}`;
  return (
    <Fold label={t`History`} end={<span className="meta">{t`version ${claim.revision}`}</span>}>
      <ol className="lg-hist">
        {versions.map(({ key, text }) => (
          <li key={key}>{text}</li>
        ))}
        {made !== undefined && <li>{made}</li>}
      </ol>
    </Fold>
  );
}

/**
 * One claim in the dock (ledger.html, Details): its sentence, what a draft waits for, its evidence for and against, its
 * four checks and what was said about it. A claim has no overall verdict (ADR-0001).
 */
export function ClaimPanel({
  claim,
  onEdit,
  onCompare,
  onCheck,
  onSearched,
  onNote,
  onRetract,
  onSay,
  onPlan,
}: {
  claim: ClaimDetail;
  onEdit(): void;
  /** A piece of evidence that is a theorem, to be read beside the claim. */
  onCompare(evidence: string): void;
  onCheck(): void;
  /** The person says that they looked for what is against it. */
  onSearched(): void;
  onNote(): void;
  /** The person says that a source of the claim was retracted. */
  onRetract(ref: string): void;
  /** What was done, for the line over the list. */
  onSay(text: string): void;
  onPlan(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { id } = claim;
  const act = async (request: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setFailure(undefined);
    try {
      await request();
      return true;
    } catch (error) {
      setFailure(messageOf(error));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const look = () =>
    void act(async () => {
      const { looked, missing } = await bridge.request("ledger.claim.look", { id });
      if (missing > 0)
        onSay(
          plural(missing, {
            one: "# passage was not looked for: its PDF is not in the library.",
            other: "# passages were not looked for: their PDFs are not in the library.",
          }),
        );
      else if (looked > 0) onSay(t`The passages of ${id} were looked for again.`);
    });
  const drafted = claim.status === "draft";
  const byAgent = claim.drafter !== undefined;
  const cited = claim.evidence.find(({ target }) => target.ref !== undefined && !target.retracted);
  // A claim enters the record with a passage that was found in its source (ADR-0006).
  const found = claim.states["locator-validity"] === "pass";
  const { open, total } = claim.findings;
  return (
    <>
      <section aria-label={t`Statement`}>
        <div className="lg-top">
          <span className="mono">{id}</span>
          <DraftTag claim={claim} />
          <span className="grow" />
          <MenuButton
            label={t`Claim options`}
            rows={[
              { label: t`Edit…`, icon: "pencil", run: onEdit },
              { label: t`Add evidence…`, icon: "quote", run: onEdit },
              { label: t`Make a note`, icon: "comment", run: onNote },
              { label: t`Copy the text`, icon: "copy", run: () => void copyText(claim.text) },
              ...(cited?.target.ref === undefined
                ? []
                : [
                    "-" as const,
                    {
                      label: t`A source was retracted…`,
                      icon: "minus-circle" as const,
                      run: () => onRetract(cited.target.ref as string),
                    },
                  ]),
            ]}
          />
        </div>
        <h2 className="claim-statement">{claim.text.replace(/\.$/, "")}.</h2>
        {claim.scope !== undefined && (
          <p className="lg-scope">
            <b>{t`Applies to`}</b> {claim.scope}
          </p>
        )}
        {claim.falseIf !== undefined && (
          <p className="lg-scope">
            <b>{t`False if`}</b> {claim.falseIf}
          </p>
        )}
        {claim.plan !== undefined && <InPlan plan={claim.plan} onPlan={onPlan} />}
      </section>
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          <Reason text={failure} />
        </p>
      )}
      {drafted && (
        <section className={byAgent ? "proposal" : "card"} aria-label={t`Draft`}>
          {byAgent && (
            <div className="proposal-head">
              <Icon name="sparkle" className="ico-agent" />
              <span className="label">{t`Agent proposes`}</span>
              <span className="what">{t`this claim`}</span>
            </div>
          )}
          <p className="lg-draft-note">
            {t`Once accepted, with your name, you can cite it in a manuscript. Its checks stay as they are.`}
          </p>
          <div className="card-actions">
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy || !found}
              title={
                found
                  ? undefined
                  : claim.evidence.length === 0
                    ? t`It needs a passage that was found in its source first.`
                    : t`Every passage has to be found in its source first.`
              }
              onClick={() => void act(() => bridge.request("ledger.claim.accept", { id }))}
            >
              {t`Accept`}
            </button>
            <button
              className="btn"
              type="button"
              disabled={busy}
              onClick={() => void act(() => bridge.request("ledger.claim.discard", { id }))}
            >
              {byAgent ? t`Reject` : t`Discard`}
            </button>
          </div>
        </section>
      )}
      <section aria-label={t`Evidence`}>
        <h2 className="ref-label">{t`Evidence`}</h2>
        <EvidenceList claim={claim} onCompare={onCompare} />
      </section>
      <section aria-label={t`Checks`}>
        <div className="lg-sec">
          <h2 className="ref-label">{t`Checks`}</h2>
          <MenuButton
            label={t`Check`}
            className="btn btn-sm"
            rows={[
              {
                label: t`Look for the passages again`,
                icon: "search",
                ...(claim.evidence.length === 0
                  ? { reason: t`The claim has no passages.` }
                  : { run: look }),
              },
              {
                label: t`Record what you checked…`,
                icon: "pencil",
                ...(drafted
                  ? { reason: t`Accept the draft first: a check is recorded on a claim.` }
                  : { run: onCheck }),
              },
              { label: t`Record a search against it…`, icon: "target", run: onSearched },
              {
                label: t`Have it reviewed…`,
                icon: "sparkle",
                agent: true,
                run: () => void act(() => setUpReview(bridge, { kind: "claim", id })),
              },
            ]}
          >
            {t`Check`}
            <Icon name="chevron-down" size="sm" />
          </MenuButton>
        </div>
        <ul className="lg-checks" aria-label={t`Checks`}>
          {DIMENSIONS.map((dimension) => (
            <CheckRow
              key={dimension.id}
              claim={claim}
              dimension={dimension}
              busy={busy}
              onLook={look}
            />
          ))}
        </ul>
      </section>
      <div className="lg-folds">
        <Fold
          label={t`Comments`}
          end={
            <span className="meta">
              {total === 0 ? t`none` : open === 0 ? total : t`${total} · ${open} open`}
            </span>
          }
        >
          {claim.findingList.map((finding) => (
            <FailedCheck key={finding.id} finding={finding} onEdit={onEdit} />
          ))}
          {claim.comments.map((comment) => (
            <PersonComment
              key={comment.id}
              comment={comment}
              busy={busy}
              onEdit={onEdit}
              onMark={(status) =>
                void act(() =>
                  bridge.request("ledger.claim.comment.mark", { id, comment: comment.id, status }),
                )
              }
            />
          ))}
          <SayBox
            busy={busy}
            onSay={(text) => act(() => bridge.request("ledger.claim.comment", { id, text }))}
          />
        </Fold>
        <UsedIn id={id} />
        <History claim={claim} />
      </div>
    </>
  );
}
