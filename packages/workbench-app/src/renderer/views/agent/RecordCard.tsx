import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useRequest } from "../../bridge/bridge";
import { goClaim, goFile } from "../../route";
import { ClaimChip } from "../../ui/ClaimChip";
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

function Cells({ title, table }: { title: string; table: NonNullable<Card["table"]> }) {
  const { t } = useLingui();
  const right = (at: number) => (table.numbers[at] ? "r" : undefined);
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a table that scrolls is reached with the keyboard
    <section className="table-scroll" aria-label={t`Table, ${title}`} tabIndex={0}>
      <table className="table">
        <thead>
          <tr>
            {table.header.map((column, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two columns can have the same name
              <th key={at} scope="col" className={right(at)}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map(({ cells, only }, row) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the rows of a kept table do not move
            <tr key={row}>
              {cells.map(({ text, was }, at) => {
                const changed = was !== undefined || only !== undefined;
                return (
                  <td
                    // biome-ignore lint/suspicious/noArrayIndexKey: nor do its cells
                    key={at}
                    className={[right(at), changed ? "is-changed" : undefined]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {only === "older" ? (
                      <del>{text}</del>
                    ) : only === "newer" ? (
                      <ins>{text}</ins>
                    ) : was === undefined ? (
                      text
                    ) : (
                      <>
                        <del>{was}</del> <ins>{text}</ins>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function TableFoot({ card, table }: { card: Card; table: NonNullable<Card["table"]> }) {
  const said: ReactNode[] = [];
  const { compared, total } = table;
  if (card.apart)
    said.push(
      <Trans key="apart">
        The two tables do not have the same columns or rows, so their values are not compared.
      </Trans>,
    );
  if (compared !== undefined)
    said.push(
      <Trans key="changed">
        {compared.changed} of {compared.values} values changed
      </Trans>,
    );
  const shown = table.rows.length;
  if (shown < total)
    said.push(
      <Trans key="shown">
        {shown} of {total} rows are shown
      </Trans>,
    );
  if (said.length === 0) return null;
  return (
    <p className="ag-card-foot">
      {said.flatMap((part, at) => (at === 0 ? [part] : [" · ", part]))}
    </p>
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
      {card.table !== undefined && <Cells title={title} table={card.table} />}
      {card.table !== undefined && <TableFoot card={card} table={card.table} />}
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
