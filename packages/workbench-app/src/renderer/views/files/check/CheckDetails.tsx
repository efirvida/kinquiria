import { Trans, useLingui } from "@lingui/react/macro";
import { messageOf, useBridge } from "../../../bridge/bridge";
import { goClaim } from "../../../route";
import { AgentButton, NeedsModel } from "../../../ui/AgentModel";
import { Icon } from "../../../ui/Icon";
import type { HostApi } from "../../../viewers/types";
import { goReview, setUpReview } from "../../agent/review/review-model";
import type { Asking } from "./CheckPage";
import type { CheckState } from "./useCheck";
import { type Finding, type Passage, SECTION_NAMES, sumOf, wordsOf } from "./words";

/** What a finding rests on: its passages, its arithmetic, and what the person can do with it. */
export function CheckDetails({
  state,
  onAsk,
  openAt,
  leaveFor,
}: {
  state: CheckState;
  onAsk(asking: Asking): void;
  openAt: HostApi["openAt"];
  leaveFor: HostApi["leaveFor"];
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { view, place } = state;
  const check = view?.check;
  const section = check?.sections.find(({ findings }) =>
    findings.some(({ id }) => id === place.picked),
  );
  const finding = section?.findings.find(({ id }) => id === place.picked);
  if (check === undefined || section === undefined || finding === undefined)
    return (
      <div className="dock-scroll">
        <div className="fx-empty">
          <Icon name="list-checks" />
          <p>
            <Trans>Open a check and select a finding to see its passages and its arithmetic.</Trans>
          </p>
        </div>
      </div>
    );
  const { title, body = [] } = wordsOf(finding);
  const sum = sumOf(finding);
  const at = finding.passages.find((one) => one.path !== undefined && one.line !== undefined);
  const { aside } = finding;
  const readOnly = place.earlier !== undefined;
  const claim = finding.kind.startsWith("claim_") ? finding.values.id : undefined;
  return (
    <div className="dock-scroll">
      <p className="meta">{t(SECTION_NAMES[section.id])}</p>
      <p className="fx-title">{title}</p>
      {finding.passages.map((passage, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two passages can have the same words
        <Quoted passage={passage} key={index} />
      ))}
      {sum !== undefined && <div className="sum">{sum}</div>}
      {body
        .filter((line) => line !== "")
        .map((line) => (
          <p key={line}>{line}</p>
        ))}
      {aside !== undefined && (
        <p className="meta">
          <Trans>
            Set aside by {aside.by}: {aside.reason}
          </Trans>
        </p>
      )}
      {finding.kind === "claim_unreviewed" && !readOnly && <NeedsModel />}
      <div className="det-actions">
        {at !== undefined && (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => openAt(at.path as string, at.line as number)}
          >
            <Trans>Show in the text</Trans>
          </button>
        )}
        {claim !== undefined && (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => leaveFor(t`Claims`, () => goClaim(claim))}
          >
            <Trans>Open in Claims</Trans>
          </button>
        )}
        {finding.kind === "claim_unreviewed" && claim !== undefined && !readOnly && (
          <AgentButton
            className="btn btn-sm"
            onClick={() =>
              leaveFor(
                t`Agent`,
                () =>
                  void setUpReview(bridge, { kind: "claim", id: claim }).catch((error: unknown) =>
                    state.fail(messageOf(error)),
                  ),
              )
            }
          >
            <Trans>Have it reviewed…</Trans>
          </AgentButton>
        )}
        {section.id === "review" && check.review !== undefined && (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => leaveFor(t`Agent`, () => goReview(check.review as string))}
          >
            <Trans>Open the review</Trans>
          </button>
        )}
        {section.id === "list" && check.list !== undefined && !readOnly && (
          <ItemActions finding={finding} list={check.list.id} state={state} onAsk={onAsk} />
        )}
        {finding.state === "look" && section.id !== "list" && !readOnly && aside === undefined && (
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onClick={() => onAsk({ kind: "aside", finding })}
          >
            <Trans>Set aside…</Trans>
          </button>
        )}
        {aside !== undefined && !readOnly && (
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onClick={() => void state.act("submission.aside", { finding: finding.id })}
          >
            <Trans>Bring it back</Trans>
          </button>
        )}
      </div>
    </div>
  );
}

function Quoted({ passage }: { passage: Passage }) {
  const { t } = useLingui();
  const { quote, path, line, from } = passage;
  const at =
    from ?? (path === undefined ? "" : line === undefined ? path : t`${path}, line ${line}`);
  return (
    <>
      <blockquote className="quote">{quote}</blockquote>
      {at !== "" && <p className="meta">{at}</p>}
    </>
  );
}

/** What the person says of an item of the checklist. Nothing counts as present until they say it. */
function ItemActions({
  finding,
  list,
  state,
  onAsk,
}: {
  finding: Finding;
  list: string;
  state: CheckState;
  onAsk(asking: Asking): void;
}) {
  const { t } = useLingui();
  const { kind, values } = finding;
  const say = (now: "present" | "partial" | "missing" | "none") =>
    void state.act("submission.item", { list, item: Number(values.number), state: now });
  const button = (label: string, run: () => void, first = false) => (
    <button
      className={`btn btn-sm${first ? "" : " btn-ghost"}`}
      type="button"
      disabled={state.busy !== undefined}
      onClick={run}
    >
      {label}
    </button>
  );
  const open = kind === "item_unlooked" || kind === "item_missing" || kind === "item_lost";
  return (
    <>
      {kind === "item_suggested" && button(t`It answers the item`, () => say("present"), true)}
      {kind === "item_suggested" && button(t`It answers a part`, () => say("partial"))}
      {kind === "item_suggested" && button(t`It does not answer it`, () => say("none"))}
      {kind === "item_present" && button(t`It answers only a part`, () => say("partial"))}
      {kind === "item_partial" && button(t`It answers all of it`, () => say("present"))}
      {kind !== "item_na" &&
        button(
          open ? t`Point at the passage…` : t`Point at another passage…`,
          () => onAsk({ kind: "point", finding }),
          open,
        )}
      {kind === "item_unlooked" && button(t`Nothing answers it`, () => say("missing"))}
      {open && button(t`Does not apply…`, () => onAsk({ kind: "na", finding }))}
      {(kind === "item_na" || (kind === "item_missing" && values.found !== "model")) &&
        button(t`Take this answer back`, () => say("none"))}
    </>
  );
}
