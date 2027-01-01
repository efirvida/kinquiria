import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useState } from "react";
import { listOf } from "../../i18n/list";
import { passageHash, readerHref } from "../../pdf/target";
import { goClaim, goReference } from "../../route";
import { DIMENSIONS, type Outcome, progressOf } from "../../ui/claim-words";
import { copyText } from "../../ui/clipboard";
import { Icon, type IconName } from "../../ui/Icon";
import { languageName } from "../../ui/language";
import { baseName } from "../../ui/paths";
import { RetractionMark } from "../../ui/RetractionMark";
import type { HostApi } from "../types";
import { authorOf } from "./citations";
import {
  grouped,
  type KeptChoice,
  ownFacts,
  ownNumber,
  placeOf,
  type ValueChoice,
} from "./references";
import type { Translation } from "./suggestion";
import type { Structure } from "./useManuscript";

/** What the Details are about: the claim, the value or the source the person pressed in the text. */
export type Subject =
  | { readonly kind: "claim"; readonly name: string }
  | { readonly kind: "value"; readonly name: string }
  | { readonly kind: "cite"; readonly name: string }
  /** An equation that is tied to the theorem that proves it, by its label. */
  | { readonly kind: "equation"; readonly name: string }
  /** The text of the person under one that was put in another language; `name` is the suggestion they accepted. */
  | { readonly kind: "own"; readonly name: string };

type Claim = Methods["ledger.claim"]["result"];
type Source = Methods["library.sources"]["result"]["rows"][number];

const DONE: Record<Outcome, readonly [IconName, string]> = {
  pass: ["check-circle", "is-supported"],
  fail: ["x-circle", "is-refuted"],
  inconclusive: ["circle-dashed", "is-inconclusive"],
  not_run: ["minus-circle", ""],
};
export const checksDone = (claim: Claim): number => progressOf(claim.states).done;

/** An answer of the server about one name; `null` when the project does not have it. */
export function useAnswer<T>(name: string, ask: () => Promise<T | null>): T | null | undefined {
  const [held, setHeld] = useState<{ name: string; answer: T | null }>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ask` is about `name`.
  useEffect(() => {
    let live = true;
    ask().then(
      (answer) => live && setHeld({ name, answer }),
      () => live && setHeld({ name, answer: null }),
    );
    return () => {
      live = false;
    };
  }, [name]);
  return held?.name === name ? held.answer : undefined;
}

export const Facts = ({ facts }: { facts: readonly (readonly [string, ReactNode])[] }) => (
  <dl className="fx-facts">
    {facts.map(([name, value]) => (
      <div key={name} style={{ display: "contents" }}>
        <dt>{name}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);

function ClaimDetails({
  id,
  structure,
  host,
}: {
  id: string;
  structure: Structure;
  host: HostApi;
}) {
  const { t } = useLingui();
  const claim = useAnswer(id, () => host.request("ledger.claim", { id }));
  const words: Record<Outcome, string> = {
    pass: t`yes`,
    fail: t`no`,
    inconclusive: t`not settled`,
    not_run: t`not checked`,
  };
  const checks = {
    "locator-validity": t`The passage is in its source`,
    "semantic-support": t`The passage supports it`,
    "execution-reproduction": t`The result can be repeated`,
    "methodological-assessment": t`The method was reviewed`,
  };
  const uses = structure.uses.filter(
    ({ macro, argument }) => macro === "kqvalue" && argument.startsWith(`${id}/`),
  );
  if (claim === undefined) return null;
  if (claim === null)
    return (
      <>
        <p className="meta">
          <Trans>Claim {id}</Trans>
        </p>
        <p>
          <Trans>There is no accepted claim {id} in this project.</Trans>
        </p>
      </>
    );
  const done = checksDone(claim);
  const { supporting, refuting } = claim;
  return (
    <>
      <p className="meta">
        <Trans>Claim {id}</Trans>
      </p>
      <p className="claim-statement">{claim.text}</p>
      <p className="meta">
        <Plural value={supporting} one="# passage for it" other="# passages for it" />
        {", "}
        <Trans>
          {refuting} against. {done} of 4 checks done.
        </Trans>
      </p>
      <ul className="fx-checks" aria-label={t`Checks`}>
        {DIMENSIONS.map(({ id: dimension }) => {
          const outcome = claim.states[dimension];
          const [icon, look] = DONE[outcome];
          return (
            <li key={dimension}>
              <Icon name={icon} className={look} />
              {checks[dimension]}
              <span className="meta">{words[outcome]}</span>
            </li>
          );
        })}
      </ul>
      <div className="det-actions">
        <button
          className="btn btn-sm"
          type="button"
          onClick={() => host.leaveFor(t`Claims`, () => goClaim(id))}
        >
          <Trans>Open in Claims</Trans>
        </button>
      </div>
      {uses.length > 0 && (
        <details className="ref-fold">
          <summary>
            <Icon name="chevron-right" size="sm" className="twisty" />
            <span className="label">
              <Trans>Used in</Trans>
            </span>
            <span className="meta">
              <Plural value={uses.length} one="# place" other="# places" />
            </span>
          </summary>
          <ul className="fx-checks">
            {uses.map(({ file, line, argument }) => (
              <li key={`${file}:${line}:${argument}`}>
                <Icon name="file-code" />
                <Trans>
                  {baseName(file)}, line {line}
                </Trans>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** A number of a table of one's own (files-manuscript.html #value-own): where it is from, and what happened to its table since. */
function OwnValueDetails({
  own,
  tables,
  host,
}: {
  own: NonNullable<ValueChoice["own"]>;
  tables: readonly KeptChoice[] | undefined;
  host: HostApi;
}) {
  const { t } = useLingui();
  const { state, newer, oldData, notebook, file } = own;
  const said = ownNumber(own);
  const since = [
    ...(newer === undefined
      ? []
      : [
          newer.value === undefined
            ? t`This result was kept again, and the new one does not have this number. The text and the PDF keep ${said}.`
            : t`There is a newer one: ${grouped(newer.value)}. The text and the PDF keep ${grouped(own.value)} until you choose another.`,
        ]),
    ...(oldData === undefined
      ? []
      : [
          t`Its table was made with an earlier version of ${listOf(oldData)}, so this number may be another now.`,
        ]),
    ...(state === "changed"
      ? [
          t`The file of this result is not the one the number was read from. The PDF still prints ${said}.`,
        ]
      : state === "missing"
        ? [t`The file of this result is missing. The PDF still prints ${said}.`]
        : []),
  ];
  return (
    <>
      <p className="fx-title tnum">{said}</p>
      <p>{placeOf(own)}</p>
      {since.map((words) => (
        <p className="rv-check is-warn" key={words}>
          <Icon name="alert" />
          <span>{words}</span>
        </p>
      ))}
      <Facts facts={[[t`Result`, own.resultTitle], ...ownFacts(own)]} />
      <div className="det-actions">
        <button
          className="btn btn-sm"
          type="button"
          {...(state === "missing"
            ? { "aria-disabled": true, title: t`Its file is missing` }
            : { onClick: () => host.openAt(file, 1) })}
        >
          <Trans>Open the result</Trans>
        </button>
        {notebook !== undefined && (
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onClick={() => {
              // The cell that made its table, as the table says it.
              const made = tables?.find(({ id }) => id === own.result);
              host.leaveTo("analysis", notebook, undefined, {
                id: made?.cell,
                number: made?.cellNumber,
              });
            }}
          >
            <Trans>Open the notebook</Trans>
          </button>
        )}
      </div>
    </>
  );
}

function ValueDetails({
  name,
  values,
  tables,
  host,
  onSubject,
}: {
  name: string;
  values: readonly ValueChoice[] | undefined;
  tables: readonly KeptChoice[] | undefined;
  host: HostApi;
  onSubject(subject: Subject): void;
}) {
  const { t } = useLingui();
  const row = values?.find((one) => one.name === name);
  const entity = row?.kind === "claim" ? row.entity : undefined;
  const claim = useAnswer(entity ?? "", async () =>
    entity === undefined ? null : host.request("ledger.claim", { id: entity }),
  );
  if (values === undefined) return null;
  const done = claim ? checksDone(claim) : 0;
  // The claim records what its result came out of; with several results, the first that names a notebook.
  const made = claim?.evidence.find(({ target }) => target.notebook !== undefined)?.target;
  const notebook = made?.notebook;
  return (
    <>
      <p className="meta">
        <Trans>Value {name}</Trans>
      </p>
      {row === undefined ? (
        <p>
          <Trans>No accepted claim and no table of this project has this value.</Trans>
        </p>
      ) : row.own !== undefined ? (
        <OwnValueDetails own={row.own} tables={tables} host={host} />
      ) : (
        <>
          {row.value !== undefined && <p className="fx-title tnum">{grouped(row.value)}</p>}
          {row.reason !== undefined && (
            <p className="rv-check is-warn">
              <Icon name="alert" />
              <span>{row.reason}</span>
            </p>
          )}
          {entity !== undefined && (
            <>
              <Facts
                facts={[
                  [t`Claim`, claim ? t`${entity}, ${done} of 4 checks done` : entity],
                  ...(made?.from === undefined ? [] : [[t`From`, made.from] as const]),
                ]}
              />
              <div className="det-actions">
                <button
                  className="btn btn-sm"
                  type="button"
                  onClick={() => onSubject({ kind: "claim", name: entity })}
                >
                  <Trans>Show the claim</Trans>
                </button>
                {notebook !== undefined && (
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    onClick={() => host.leaveTo("analysis", notebook)}
                  >
                    <Trans>Open the notebook</Trans>
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

/** The source a key names, by the server's own keys. */
export const sourceOf = (host: HostApi, key: string): Promise<Source | null> =>
  host
    .request("library.sources", { filter: key, limit: 20 })
    .then(({ rows }) => rows.find(({ citeKey }) => citeKey === key) ?? null);

function CiteDetails({
  name,
  lines,
  host,
}: {
  name: string;
  lines: readonly number[];
  host: HostApi;
}) {
  const { t, i18n } = useLingui();
  const source = useAnswer(name, () => sourceOf(host, name));
  const ref = source?.qualifiedRef ?? "";
  const claims = useAnswer(ref, async () =>
    ref === "" ? [] : (await host.request("library.source.uses", { qualifiedRef: ref })).claims,
  );
  if (source === undefined) return null;
  const count = lines.length;
  const list = new Intl.ListFormat(i18n.locale === "es" ? "es" : "en").format(lines.map(String));
  const facts = (
    <Facts
      facts={[
        [
          t`Cited here`,
          <span key="lines">
            <Plural value={count} one="# time" other="# times" />
            {": "}
            <Plural value={count} one={`line ${list}`} other={`lines ${list}`} />
          </span>,
        ],
        ...((claims ?? []).length === 0
          ? []
          : [
              [
                t`Claims that rest on it`,
                <span key="claims" className="fx-claims">
                  {claims?.map(({ id, text }) => (
                    <button
                      key={id}
                      className="cite"
                      type="button"
                      title={text}
                      onClick={() => host.leaveFor(t`Claims`, () => goClaim(id))}
                    >
                      {id}
                    </button>
                  ))}
                </span>,
              ] as const,
            ]),
      ]}
    />
  );
  if (source === null)
    return (
      <>
        <p className="meta">
          <Trans>Reference {name}</Trans>
        </p>
        <p>
          <Trans>It is not in the library.</Trans>
        </p>
        {count > 0 && facts}
      </>
    );
  const by = [authorOf(source), source.year].filter(Boolean).join(", ");
  return (
    <>
      <p className="meta">
        <Trans>Reference {name}</Trans>
      </p>
      <p className="fx-title">{source.title}</p>
      <p className="meta">{[by, source.venue].filter(Boolean).join(" · ")}</p>
      {source.retraction !== undefined && (
        <p>
          <RetractionMark mark={source.retraction} />
        </p>
      )}
      <div className="det-actions">
        <button
          className="btn btn-sm"
          type="button"
          {...(source.pdf === "attached"
            ? { onClick: () => openPdf(host, t`Library`, source) }
            : { "aria-disabled": true, title: t`This source has no PDF.` })}
        >
          <Trans>Open the PDF</Trans>
        </button>
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          onClick={() => host.leaveFor(t`Library`, () => goReference(source.qualifiedRef))}
        >
          <Trans>Show in Library</Trans>
        </button>
      </div>
      {(count > 0 || (claims ?? []).length > 0) && facts}
    </>
  );
}

/** What the person wrote before it was put in another language. */
function OwnText({ of }: { of: Translation | undefined }) {
  const { i18n } = useLingui();
  if (of === undefined) return null;
  const { own, language, at } = of;
  const into = languageName(language, i18n.locale);
  return (
    <>
      <p className="meta">
        {at === undefined ? (
          <Trans>Put in {into}, and changed after that</Trans>
        ) : (
          <Trans>
            Line {at.line}, put in {into}
          </Trans>
        )}
      </p>
      <p className="fx-title">
        <Trans>The text you wrote</Trans>
      </p>
      <blockquote className="quote">{own}</blockquote>
      <div className="det-actions">
        <button className="btn btn-sm" type="button" onClick={() => void copyText(own)}>
          <Trans>Copy the text</Trans>
        </button>
      </div>
    </>
  );
}

/** The PDF of a source, in the reader of the Library, at a passage of it when one is given. */
export const openPdf = (
  host: HostApi,
  library: string,
  source: Pick<Source, "qualifiedRef">,
  at?: { readonly page: number; readonly quote: string },
): void =>
  host.leaveFor(library, () => {
    const href = readerHref({ ref: source.qualifiedRef });
    window.location.hash = at === undefined ? href : passageHash(href, at.page, at.quote);
  });

/** The Details of the manuscript (files-manuscript.html #details, #claim, #value and #citation), above what is said of the file. */
export function Details({
  subject,
  structure,
  values,
  tables,
  lines,
  translations,
  equation,
  host,
  onSubject,
}: {
  subject: Subject | undefined;
  structure: Structure;
  values: readonly ValueChoice[] | undefined;
  /** The tables the project keeps: one of them is where a number of one's own comes from. */
  tables: readonly KeptChoice[] | undefined;
  /** The lines of the open text the source is cited in. */
  lines: readonly number[];
  translations: readonly Translation[];
  /** What is said of the equation, when one was pressed. */
  equation: ReactNode;
  host: HostApi;
  onSubject(subject: Subject): void;
}) {
  switch (subject?.kind) {
    case "claim":
      return <ClaimDetails id={subject.name} structure={structure} host={host} />;
    case "value":
      return (
        <ValueDetails
          name={subject.name}
          values={values}
          tables={tables}
          host={host}
          onSubject={onSubject}
        />
      );
    case "cite":
      return <CiteDetails name={subject.name} lines={lines} host={host} />;
    case "equation":
      return equation;
    case "own":
      return <OwnText of={translations.find(({ id }) => id === subject.name)} />;
    case undefined:
      return (
        <div className="fx-empty">
          <Icon name="target" />
          <p>
            <Trans>Select a claim, a value or a citation in the text to see it here.</Trans>
          </p>
        </div>
      );
  }
}
