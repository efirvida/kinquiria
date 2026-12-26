import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { shortName } from "../../pdf/anchor";
import { passageHash, readerHref } from "../../pdf/target";
import { goNotebook, goReference, HREF } from "../../route";
import { AgentButton } from "../../ui/AgentModel";
import type { Card, MapEdge, MapNode } from "../../ui/canvas";
import { ProposalHead, SuggestionCheck } from "../../ui/Diff";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { baseName } from "../../ui/paths";
import { useReferences } from "../../ui/useReferences";
import { Decide } from "./nodes";
import { type MapCards, useReferenceLine } from "./useCards";
import type { SuggestedCard } from "./useSuggested";

/** The selected line: what it joins and the words on it (map-page.js `draw`). */
export function LineDetails({
  edge,
  cards,
  onWords,
  onDelete,
}: {
  edge: MapEdge;
  cards: MapCards;
  onWords(): void;
  onDelete(): void;
}) {
  const { t } = useLingui();
  const label = typeof edge.data?.edge.label === "string" ? edge.data.edge.label : "";
  return (
    <section className="ref-sec">
      <div className="ref-kind">
        <span className="chip">
          <Icon name="link" />
          <Trans>Line</Trans>
        </span>
      </div>
      <p>
        <b>{cards.nameOf(edge.source)}</b>
      </p>
      <p className="ref-line">{label || t`is connected to`}</p>
      <p>
        <b>{cards.nameOf(edge.target)}</b>
      </p>
      <div className="ref-actions">
        <button className="btn" type="button" onClick={onWords}>
          {label === "" ? <Trans>Add words</Trans> : <Trans>Change the words</Trans>}
        </button>
        <button className="btn btn-ghost" type="button" onClick={onDelete}>
          <Trans>Delete line</Trans>
        </button>
      </div>
    </section>
  );
}

/** A card the agent suggests (map-page.js, `d.kind === 'proposal'`): why, what it is based on, and the person's decision. */
export function SuggestedDetails({
  card: { proposalId, title, text, why, reference, page },
  failure,
}: {
  card: SuggestedCard;
  failure: string | undefined;
}) {
  const { t } = useLingui();
  const facts = useReferences(reference === undefined ? [] : [reference]).get(reference ?? "");
  const name = shortName(facts?.metadata, {
    title: facts?.metadata.title,
    name: reference,
  });
  return (
    <section className="proposal" aria-label={t`Suggested card`}>
      <ProposalHead>
        <Trans>Suggested card</Trans>
      </ProposalHead>
      <p>
        <b>{title}</b>
      </p>
      <p>{why ?? text}</p>
      {/* A reference the libraries do not have has no address to go to. */}
      {reference !== undefined && facts != null && (
        <p className="proposal-where">
          <a
            href={
              page === undefined
                ? readerHref({ ref: reference })
                : passageHash(readerHref({ ref: reference }), page, "")
            }
          >
            {page === undefined ? name : t`${name} · p. ${page}`}
          </a>
        </p>
      )}
      {failure !== undefined && (
        <SuggestionCheck icon="alert" warn>
          {failure}
        </SuggestionCheck>
      )}
      <div className="ref-actions">
        <Decide proposalId={proposalId} />
      </div>
    </section>
  );
}

/** A selected card that is neither a note nor a claim: text, a group, a reference, an image, a file or a link. */
export function CardDetails({
  node,
  card,
  cards,
  rows,
  onEdit,
  onAsk,
}: {
  node: MapNode;
  card: Card;
  cards: MapCards;
  rows(): readonly MenuRow[];
  onEdit(): void;
  onAsk(): void;
}) {
  const { t } = useLingui();
  const line = useReferenceLine();
  const { icon, label } = cards.kindOf(card);
  const facts = card.kind === "reference" ? cards.references.get(card.ref) : undefined;
  const pdf = facts?.files.find(({ kind }) => kind === "PDF");
  const embed = node.data.embed;
  const madeIn = embed?.kind === "image" || embed?.kind === "file" ? embed.madeIn : undefined;
  let under: ReactNode;
  let actions: ReactNode;
  switch (card.kind) {
    case "reference":
      under = facts === null ? t`Not in the project’s libraries.` : facts && line(facts);
      actions = facts != null && (
        <>
          {pdf !== undefined && (
            <a className="btn btn-primary" href={readerHref({ ref: card.ref })}>
              <Trans>Open PDF</Trans>
            </a>
          )}
          <a
            className="btn"
            href={HREF.library}
            onClick={(event) => {
              event.preventDefault();
              goReference(card.ref);
            }}
          >
            <Trans>Open in Library</Trans>
          </a>
        </>
      );
      break;
    case "text":
    case "group":
      under = card.kind === "text" && card.title !== undefined ? card.body : undefined;
      actions = (
        <>
          <button className="btn" type="button" onClick={onEdit}>
            <Trans>Edit</Trans>
          </button>
          <AgentButton className="btn" onClick={onAsk}>
            <Icon name="sparkle" className="ico-agent" />
            <Trans>Ask the agent</Trans>
          </AgentButton>
        </>
      );
      break;
    case "image":
    case "file":
    case "missing":
      under = card.path === baseName(card.path) ? undefined : card.path;
      actions = madeIn !== undefined && (
        <a
          className="btn"
          href={HREF.notebook}
          onClick={(event) => {
            event.preventDefault();
            goNotebook(madeIn);
          }}
        >
          <Trans>Open where it was made</Trans>
        </a>
      );
      break;
  }
  return (
    <section className="ref-sec">
      <div className="ref-kind">
        <span className="chip">
          <Icon name={icon} />
          {label}
        </span>
        <MenuButton
          className="btn btn-ghost btn-icon btn-sm"
          label={t`Card`}
          name={t`Card actions`}
          title={t`Card actions`}
          rows={rows}
        >
          <Icon name="more" />
        </MenuButton>
      </div>
      <h2 className="ref-title">{cards.nameOf(node.id)}</h2>
      {under && <p className="ref-line">{under}</p>}
      {actions && <div className="ref-actions">{actions}</div>}
    </section>
  );
}
