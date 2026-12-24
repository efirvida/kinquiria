import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { i18n } from "../../i18n/language";
import { DIMENSIONS, type Dimension, OUTCOME_DOT, OUTCOME_NAME } from "../../ui/claim-words";
import { copyText } from "../../ui/clipboard";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/MenuButton";
import { baseName } from "../../ui/paths";
import { relativeTime } from "../../ui/relativeTime";
import { setUpReview } from "../agent/review/review-model";
import { passageHash, readerHref } from "../reader/target";
import { DraftTag } from "./ClaimsTable";
import { type ClaimDetail, standing } from "./ledger-model";

type Evidence = ClaimDetail["evidence"][number];
type Finding = ClaimDetail["findingList"][number];

const RELATIONS = ["supports", "refutes", "mentions"] as const;
/** How each relation is called in the class names of the mockup. */
const REL_CLASS = { supports: "for", refutes: "against", mentions: "mentions" } as const;

function EvidenceItem({ line }: { line: Evidence }) {
  const { t } = useLingui();
  const { target, page, quote } = line;
  const name = target.title ?? target.id;
  const href =
    target.ref === undefined
      ? undefined
      : page !== undefined && /^\d+$/.test(page)
        ? passageHash(readerHref({ ref: target.ref }), Number(page), quote ?? "")
        : readerHref({ ref: target.ref });
  return (
    <div className="lg-ev">
      {quote !== undefined && <blockquote className="quote">“{quote}”</blockquote>}
      {href === undefined ? <span>{t`Your result: ${name}`}</span> : <a href={href}>{name}</a>}
      {page !== undefined && <span className="meta">, {t`page ${page}`}</span>}
      {target.retracted === true && (
        <span className="st st-sm lg-bad">
          <Icon name="minus-circle" />
          {t`Retracted`}
        </span>
      )}
    </div>
  );
}

function EvidenceList({ claim }: { claim: ClaimDetail }) {
  const { t } = useLingui();
  const label = { supports: t`For`, refutes: t`Against`, mentions: t`Only mentions it` };
  return RELATIONS.map((relation) => {
    const lines = claim.evidence.filter((line) => line.relation === relation);
    if (lines.length === 0 && relation === "mentions") return null;
    return (
      <div key={relation}>
        <h3 className={`lg-rel is-${REL_CLASS[relation]}`}>
          {label[relation]}
          <span className={lines.length === 0 ? "meta" : "meta tnum"}>
            {lines.length === 0 ? t`none recorded` : lines.length}
          </span>
        </h3>
        {lines.map((line) => (
          <EvidenceItem key={line.id} line={line} />
        ))}
      </div>
    );
  });
}

const shortDay = (at: string): string =>
  new Date(at).toLocaleDateString(i18n.locale === "es" ? "es" : "en-GB", {
    day: "numeric",
    month: "long",
  });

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

/** What a failed check says about the claim: open, answered by a later version, or closed by another check of it. */
function Comment({ finding, onEdit }: { finding: Finding; onEdit(): void }) {
  const { t } = useLingui();
  const words = { open: t`Open`, addressed: t`Answered`, confirmed: t`Closed` };
  const word = words[finding.status];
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
    <article className="lg-finding" aria-label={t`Comment by ${who}, ${word.toLowerCase()}`}>
      <div className="lg-f-top">
        <b>{who}</b>
        <span className={`st st-sm lg-st-${finding.status}`}>
          <Icon name={STEP[finding.status]} />
          {word}
        </span>
      </div>
      <p>{finding.reason}</p>
      {step !== undefined && <p className="meta">{step}</p>}
      {finding.status === "open" && (
        <div className="card-actions">
          <button className="btn btn-sm btn-ghost" type="button" onClick={onEdit}>
            {t`Edit the claim…`}
          </button>
        </div>
      )}
    </article>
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
  onCheck,
  onNote,
  onRetract,
  onSay,
}: {
  claim: ClaimDetail;
  onEdit(): void;
  onCheck(): void;
  onNote(): void;
  /** The person says that a source of the claim was retracted. */
  onRetract(ref: string): void;
  /** What was done, for the line over the list. */
  onSay(text: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { id } = claim;
  const act = async (request: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(undefined);
    try {
      await request();
    } catch (error) {
      setFailure(messageOf(error));
    }
    setBusy(false);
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
  const models = useRequest("agent.status", {}).data?.available !== false;
  const drafted = claim.status === "draft";
  const byAgent = claim.drafter !== undefined;
  const cited = claim.evidence.find(({ target }) => target.ref !== undefined && !target.retracted);
  // A claim enters the record with a passage that was found in its source (ADR-0006).
  const found = claim.states["locator-validity"] === "pass";
  const open = claim.findingList.filter(({ status }) => status === "open").length;
  const total = claim.findingList.length;
  return (
    <>
      <section aria-label={t`Statement`}>
        <div className="lg-top">
          <span className="mono">{id}</span>
          <DraftTag claim={claim} />
          <span className="grow" />
          <MenuButton
            plain
            label={t`Claim options`}
            items={[
              { label: t`Edit…`, icon: "pencil", run: onEdit },
              { label: t`Make a note`, icon: "comment", run: onNote },
              { label: t`Copy the text`, icon: "copy", run: () => void copyText(claim.text) },
              ...(cited?.target.ref === undefined
                ? []
                : [
                    {
                      label: t`A source was retracted…`,
                      icon: "minus-circle" as const,
                      before: true,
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
      </section>
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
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
              title={found ? undefined : t`It needs a passage that was found in its source first.`}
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
        <EvidenceList claim={claim} />
      </section>
      <section aria-label={t`Checks`}>
        <div className="lg-sec">
          <h2 className="ref-label">{t`Checks`}</h2>
          <MenuButton
            plain
            label={t`Check`}
            className="btn btn-sm"
            items={[
              {
                label: t`Look for the passages again`,
                icon: "search",
                ...(claim.evidence.length === 0
                  ? { blocked: t`The claim has no passages.` }
                  : { run: look }),
              },
              {
                label: t`Record what you checked…`,
                icon: "pencil",
                ...(drafted
                  ? { blocked: t`Accept the draft first: a check is recorded on a claim.` }
                  : { run: onCheck }),
              },
              {
                label: t`Have it reviewed…`,
                icon: "sparkle",
                ...(models
                  ? { run: () => void act(() => setUpReview(bridge, { kind: "claim", id })) }
                  : { blocked: t`No model is connected.` }),
              },
              ...(models
                ? []
                : [{ label: t`No model is connected. The rest works without one.`, note: true }]),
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
            <Comment key={finding.id} finding={finding} onEdit={onEdit} />
          ))}
        </Fold>
        <UsedIn id={id} />
        <History claim={claim} />
      </div>
    </>
  );
}
