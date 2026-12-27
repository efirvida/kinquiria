import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useRequest } from "../../bridge/bridge";
import { goClaim, goFile } from "../../route";
import { ClaimChip } from "../../ui/ClaimChip";
import { TableCells, TableFoot } from "../../ui/ComparedTable";
import { progressOf } from "../../ui/claim-words";
import { Icon } from "../../ui/Icon";
import { ProjectImage } from "../../ui/ProjectImage";
import { shortDay } from "../../ui/relativeTime";
import { useClaims } from "../notes/useClaims";
import type { AnswerText } from "./types";

type Named = NonNullable<AnswerText["records"]>[number];
type Card = Methods["results.card"]["result"];

const day = (at: string) => shortDay(new Date(at));

function CardFrame({
  name,
  icon,
  head,
  open,
  children,
}: {
  name: string;
  icon: "target" | "table" | "bar-chart";
  head: ReactNode;
  open: { readonly href: string; go(): void };
  children: ReactNode;
}) {
  return (
    <section className="ag-card" aria-label={name}>
      <div className="ag-card-head">
        <Icon name={icon} />
        {head}
        <span className="grow" />
        <a className="btn btn-ghost btn-sm" href={open.href} onClick={open.go}>
          <Trans>Open</Trans>
        </a>
      </div>
      {children}
    </section>
  );
}

/** A claim in a sentence, with its checks; its id where the project has none with it. */
export function ClaimName({ id }: { id: string }) {
  const claim = useClaims().get(id);
  return claim === undefined ? (
    id
  ) : (
    <ClaimChip id={id} states={claim.states} onClick={() => goClaim(id)} />
  );
}

function ClaimCard({ id }: { id: string }) {
  const { t } = useLingui();
  const claim = useClaims().get(id);
  if (claim === undefined) return <p className="msg-body">{id}</p>;
  const { done } = progressOf(claim.states);
  return (
    <CardFrame
      name={t`Claim ${id}`}
      icon="target"
      head={
        <>
          <ClaimChip id={id} states={claim.states} onClick={() => goClaim(id)} />
          <span className="meta">
            <Trans>{done} of 4 checks done</Trans>
          </span>
        </>
      }
      open={{ href: "#/ledger", go: () => goClaim(id) }}
    >
      <p className="ag-card-text">{claim.text}</p>
    </CardFrame>
  );
}

function Problem({ of }: { of: NonNullable<Card["problem"]> }) {
  return (
    <p className="ag-card-foot">
      {of === "missing" ? (
        <Trans>Its file is missing.</Trans>
      ) : of === "changed" ? (
        <Trans>Its file changed since it was kept, so it is not shown.</Trans>
      ) : of === "too_large" ? (
        <Trans>Its file is too large to show here.</Trans>
      ) : (
        <Trans>Its file cannot be read as a table.</Trans>
      )}
    </p>
  );
}

function ResultCard({ id, newer, name }: { id: string; newer?: string | undefined; name: string }) {
  const { t } = useLingui();
  const { data: card } = useRequest("results.card", newer === undefined ? { id } : { id, newer });
  if (card === undefined) return <p className="msg-body">{name}</p>;
  const last = card.newer ?? card.result;
  const { title } = last;
  const [first, second] = [day(card.result.keptAt), card.newer && day(card.newer.keptAt)];
  return (
    <CardFrame
      name={
        card.type === "figure"
          ? t`Figure, ${title}`
          : card.newer === undefined
            ? t`Table, ${title}`
            : t`What changed in ${title}`
      }
      icon={card.type === "figure" ? "bar-chart" : "table"}
      head={
        <>
          <h2 className="ag-card-title trunc" title={title}>
            {title}
          </h2>
          <span className="meta">
            {second === undefined ? (
              <Trans>kept {first}</Trans>
            ) : (
              <Trans>
                kept {first}, again {second}
              </Trans>
            )}
          </span>
        </>
      }
      open={{ href: "#/files", go: () => goFile(last.path) }}
    >
      {card.table !== undefined && <TableCells title={title} table={card.table} />}
      {card.table !== undefined && (
        <TableFoot table={card.table} apart={card.apart} className="ag-card-foot" />
      )}
      {card.problem !== undefined && <Problem of={card.problem} />}
      {card.type === "figure" && card.problem === undefined && (
        <div className="ag-card-pic">
          <ProjectImage from="" src={encodeURI(last.path)} alt={title} />
        </div>
      )}
    </CardFrame>
  );
}

/** A record an answer names on a line of its own, drawn from the record itself (agent.html, `.ag-card`; ADR-0091). */
export function RecordCard({ named, name }: { named: Named; name: string }) {
  return named.id.startsWith("C-") ? (
    <ClaimCard id={named.id} />
  ) : (
    <ResultCard id={named.id} newer={named.newer} name={name} />
  );
}
