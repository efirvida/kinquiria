import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { AgentButton } from "../../ui/AgentModel";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { KeywordPicker } from "../library/KeywordPicker";
import { dayWords, markOf, queryNumbers, type SentQuery, type Verdict, workMeta } from "./found";
import { MARK_ICON, useMarkWords } from "./marks";
import type { Found } from "./types";

const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
const safeLink = (url: string | undefined): string | undefined =>
  url !== undefined && /^https?:\/\//i.test(url) ? url : undefined;

function Out({ href, label }: { href: string | undefined; label: string }) {
  return (
    href !== undefined && (
      <a
        className="btn btn-ghost btn-icon btn-sm"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        title={label}
      >
        <Icon name="external" />
      </a>
    )
  );
}

/** Everything the sources said about the work, with nothing left out that they said. */
function Record({ work }: { work: Found }) {
  const { t, i18n } = useLingui();
  const d = work.details ?? {};
  const list = (values: readonly string[] | undefined) => values?.join(" · ");
  const rows: readonly (readonly [string, ReactNode])[] = [
    [
      t`DOI`,
      work.doi && (
        <>
          {work.doi}
          {work.doiStatus === "unverified" && <Trans>, not checked with the registry</Trans>}
          <Out href={`https://doi.org/${work.doi}`} label={t`Open DOI in browser`} />
        </>
      ),
    ],
    [
      t`arXiv`,
      work.arxiv && (
        <>
          {work.arxiv}
          <Out href={`https://arxiv.org/abs/${work.arxiv}`} label={t`Open on arXiv`} />
        </>
      ),
    ],
    [
      t`Link`,
      safeLink(d.url) !== undefined && (
        <>
          {host(d.url ?? "")}
          <Out href={safeLink(d.url)} label={t`Open the page of the source`} />
        </>
      ),
    ],
    [t`Publisher`, d.publisher],
    [t`Volume`, d.volume],
    [t`Pages`, d.pages],
    [t`ISSN`, d.issn],
    [t`Type`, [d.entryType, d.sourceType].filter(Boolean).join(" · ")],
    [t`Language`, d.language],
    [t`Cited by`, d.citations?.toLocaleString(i18n.locale)],
    [t`Length`, d.pageCount === undefined ? undefined : t`${d.pageCount} pages`],
    [t`Retracted`, d.retracted === true && t`Yes: this work was retracted`],
    [t`Subjects`, list(d.subjects)],
    [t`Fields`, list(d.fieldsOfStudy)],
    [t`Funders`, list(d.funders)],
    [t`Id in the source`, d.providerId],
  ];
  const stated = rows.filter(([, value]) => value !== undefined && value !== false && value !== "");
  return (
    <Fold
      label={<Trans>Details</Trans>}
      end={
        <span className="meta">
          {stated
            .slice(0, 2)
            .map(([label], i) => (i === 0 ? label : label.toLocaleLowerCase()))
            .join(", ")}
        </span>
      }
    >
      <dl className="ref-dl is-wide">
        {stated.map(([label, value]) => (
          <div className="ref-dl-row" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {work.authors !== undefined && work.authors.length > 0 && (
        <ul className="meta authors-detail" aria-label={t`Authors`}>
          {(d.authors ?? work.authors.map((name) => ({ name }) as const)).map((author) => {
            const orcid = "orcid" in author ? safeLink(author.orcid) : undefined;
            const from = "affiliations" in author ? author.affiliations : undefined;
            return (
              <li key={author.name}>
                <b>{author.name}</b>
                {orcid !== undefined && (
                  <>
                    {" · "}
                    <a href={orcid} target="_blank" rel="noopener noreferrer">
                      ORCID
                    </a>
                  </>
                )}
                {from !== undefined && ` · ${from.join("; ")}`}
              </li>
            );
          })}
        </ul>
      )}
    </Fold>
  );
}

/** What a source says of the work now and did not say before; of each thing, the last (ADR-0020 decision 2). */
function WhatChanged({ work, nameOf }: { work: Found; nameOf(id: string): string }) {
  const { t, i18n } = useLingui();
  const last = [...new Map((work.changes ?? []).map((one) => [one.field, one])).values()];
  const newest = work.changes?.at(-1);
  if (newest === undefined) return null;
  const fields = {
    title: t`Title`,
    year: t`Year`,
    container: t`Published in`,
    retracted: t`Retracted`,
  };
  const who = new Intl.ListFormat(i18n.locale).format([
    ...new Set(last.map(({ provider }) => nameOf(provider))),
  ]);
  const day = dayWords(newest.at, new Date());
  return (
    <section className="lit-changed" aria-label={t`What changed`}>
      <h3 className="section-label">{t`What changed`}</h3>
      <dl className="ref-dl is-wide">
        {last.map(({ field, was, now }) => (
          <div className="ref-dl-row" key={field}>
            <dt>{fields[field]}</dt>
            <dd>
              {field === "retracted" ? t`Yes: this work was retracted` : now}
              {was !== undefined && <span className="meta lit-was">{t`Before: ${was}`}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="meta">{t`Said by ${who} since ${day}.`}</p>
    </section>
  );
}

/** Which source has it, which of the searches found it, and whether an open copy is known. */
function FoundBy({
  work,
  queries,
  nameOf,
}: {
  work: Found;
  queries: readonly SentQuery[];
  nameOf(id: string): string;
}) {
  const { t, i18n } = useLingui();
  const numbers = queryNumbers(work, queries);
  const which = new Intl.ListFormat(i18n.locale).format(numbers.map(String));
  const open = work.access.pdfUrls.filter((url) => safeLink(url) !== undefined);
  const all = queries.length;
  const reached = work.reached;
  const depth = reached?.depth ?? 1;
  const steps = t`${plural(depth, { one: "# step away", other: "# steps away" })}`;
  return (
    <Fold
      label={<Trans>Found by</Trans>}
      end={<span className="meta">{(work.providers ?? []).map(nameOf).join(", ")}</span>}
    >
      <p className="ref-line">
        {reached !== undefined ? (
          reached.citedBy > 0 ? (
            <Trans>
              {reached.citedBy} of your works cite it, {steps}.
            </Trans>
          ) : (
            <Trans>
              It cites {reached.cites} of your works, {steps}.
            </Trans>
          )
        ) : (
          numbers.length > 0 && (
            <Trans>
              Query {which} of {all}.
            </Trans>
          )
        )}{" "}
        {work.access.open ? (
          <Trans>An open copy is known.</Trans>
        ) : (
          <Trans>No open copy is known.</Trans>
        )}
      </p>
      {open.length > 0 && (
        <ul className="meta">
          {open.map((url) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noopener noreferrer">
                {host(url)}
              </a>
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
}

/** The Details of a work found: what it is, what was decided and why, and the way into the library. */
export function WorkDetails({
  work,
  queries,
  nameOf,
  busy,
  cannotAdd,
  cannotAsk,
  onJudge,
  onAdd,
  onReassess,
}: {
  work: Found;
  queries: readonly SentQuery[];
  nameOf(id: string): string;
  busy: boolean;
  /** Why it cannot be added to a library, in words. */
  cannotAdd: string | undefined;
  /** Why the agent cannot be asked. */
  cannotAsk: string | undefined;
  onJudge(verdict: Verdict): void;
  onAdd(): void;
  onReassess(): void;
}) {
  const { t } = useLingui();
  const words = useMarkWords();
  const { relevance } = work;
  const { proposal } = relevance;
  const mark = markOf(work);
  const suggested = relevance.by === "agent";
  const fromTitle = suggested && relevance.packet === "titles_only";
  const keywords = work.details?.keywords ?? [];
  const cites = work.citing?.cites ?? [];
  const verdicts = [
    { verdict: "relevant", mark: "relevant", title: t`Key R in the list` },
    { verdict: "unclear", mark: "unclear", title: t`Key U in the list` },
    { verdict: "not_relevant", mark: "not", title: t`Key N in the list` },
  ] as const;
  const wordOf = (verdict: Verdict) => words[verdict === "not_relevant" ? "not" : verdict];
  return (
    <>
      <h2 className="lit-dt">{work.title}</h2>
      <p className="meta">{workMeta(work)}</p>
      <section className="lit-why" aria-label={t`Relevance`}>
        <p className="why-h">
          {suggested && <Icon name="sparkle" />}
          <b>{words[mark]}</b>{" "}
          <span className="meta">
            {suggested ? (
              fromTitle ? (
                <Trans>suggested by the agent, from the title only</Trans>
              ) : (
                <Trans>suggested by the agent, from the title and abstract</Trans>
              )
            ) : (
              relevance.by === "person" && <Trans>decided by you</Trans>
            )}
          </span>
        </p>
        {relevance.reason && <p>{relevance.reason}</p>}
        {proposal !== undefined && (
          <p className="meta">
            <Trans>The agent had suggested: {wordOf(proposal.verdict)}.</Trans> {proposal.reason}
          </p>
        )}
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup is a div with role group */}
        <div className="why-a" role="group" aria-label={t`Your judgment`}>
          {verdicts.map((item) => (
            <button
              className="btn btn-sm"
              type="button"
              key={item.verdict}
              title={item.title}
              onClick={() => onJudge(item.verdict)}
            >
              <Icon name={MARK_ICON[item.mark]} />
              {words[item.mark]}
            </button>
          ))}
          {fromTitle && work.abstract !== undefined && (
            <AgentButton
              className="btn btn-sm btn-ghost"
              aria-disabled={cannotAsk !== undefined}
              title={cannotAsk}
              onClick={cannotAsk === undefined ? onReassess : undefined}
            >
              <Icon name="sparkle" />
              <Trans>Assess again with the abstract</Trans>
            </AgentButton>
          )}
        </div>
      </section>
      {work.library === null ? (
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy || cannotAdd !== undefined}
          title={cannotAdd}
          aria-busy={busy}
          onClick={onAdd}
        >
          <Icon name="plus" />
          <Trans>Add to library…</Trans>
        </button>
      ) : (
        <p className="meta">
          <Trans>In your library</Trans>
        </p>
      )}
      <WhatChanged work={work} nameOf={nameOf} />
      <h3 className="section-label">
        <Trans>Abstract</Trans>
      </h3>
      <p className="lit-abs">
        {work.abstract ?? <Trans>The sources give no abstract of this work.</Trans>}
      </p>
      {cites.length > 0 && (
        <Fold
          label={<Trans>Cites in your library</Trans>}
          end={<span className="meta">{cites.length}</span>}
        >
          <ul className="cit-cites" aria-label={t`Works of your library that it cites`}>
            {cites.map((article) => (
              <li key={article.sourceId}>
                <span className="cit-article">{article.title}</span>
                {article.doi !== undefined && <span className="meta mono">{article.doi}</span>}
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <Fold label={<Trans>Keywords</Trans>} end={<span className="meta">{keywords.length}</span>}>
        {work.library === null || keywords.length === 0 ? (
          <p className="ref-line">
            {keywords.join(" · ") || <Trans>The sources give no keywords of this work.</Trans>}
          </p>
        ) : (
          // In a library, its keywords can be chosen for the project.
          <KeywordPicker
            key={work.key}
            labels={keywords}
            discover
            workKey={work.key}
            libraryId={work.library.libraryId}
            sourceId={work.library.sourceId}
          />
        )}
      </Fold>
      <FoundBy work={work} queries={queries} nameOf={nameOf} />
      <Record work={work} />
    </>
  );
}
