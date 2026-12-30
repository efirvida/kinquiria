import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { isoDay } from "../../ui/day";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { ShowMore } from "../../ui/ShowMore";
import { Unavailable } from "../../ui/Unavailable";
import { useOnline } from "../../ui/useOnline";
import { providerName } from "./types";

type Citing = Methods["library.source.citing"]["result"];
type Read = NonNullable<Citing["read"]>;
type Work = Read["works"][number];
type Use = Work["uses"][number];

const SHOWN = 5;
const PROVIDER = providerName("semanticscholar");

/**
 * How other works cite the reference (library.html `#citing`): their sentences, read when the person asks and kept with
 * their date. What a citation is for is the provider's word; whether the work agrees is for the person who reads it.
 */
export function HowCited({ reference }: { reference: string }) {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const online = useOnline();
  const stored = useRequest("library.source.citing", { qualifiedRef: reference });
  useEvent("library.changed", stored.reload);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string>();
  // The answer of a read, until what is stored is asked for again.
  const [answer, setAnswer] = useState<Citing>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: newer data replaces the answer
  useEffect(() => setAnswer(undefined), [stored.data]);
  const citing = answer ?? stored.data;
  const { read, failed, blocked } = citing ?? {};
  const title = t`How it is cited`;
  const offline = blocked === "no-grant" || !online;
  const noNetwork = t`There is no network access here.`;

  const ask = async () => {
    setReading(true);
    setError(undefined);
    try {
      setAnswer(await bridge.request("library.source.citing.read", { qualifiedRef: reference }));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setReading(false);
    }
  };
  const button = (label: string, icon = true) => (
    <button
      className="btn btn-sm"
      type="button"
      aria-busy={reading}
      disabled={reading || offline}
      title={offline ? noNetwork : undefined}
      onClick={() => void ask()}
    >
      {icon && !reading && <Icon name="refresh" />}
      {reading ? t`Reading…` : label}
    </button>
  );
  const body = () => {
    if (citing === undefined) return null;
    if (blocked === "no-doi")
      return <Unavailable title={title}>{t`This reference has no DOI.`}</Unavailable>;
    if (read !== undefined)
      return (
        <>
          <Coverage read={read} />
          {failed !== undefined && (
            <p className="lb-warn">
              <Icon name="alert" />
              <Trans>It could not be read again, so this is what was read before.</Trans>
            </p>
          )}
          {read.works.length > 0 && <Works works={read.works} />}
          {button(t`Read again`)}
        </>
      );
    if (offline) return <Unavailable title={title}>{noNetwork}</Unavailable>;
    if (failed === undefined || reading) return button(t`Read how it is cited`, false);
    return (
      <div className="lb-state">
        <p>
          <Icon name="minus-circle" />
          <span>
            <b>
              <Trans>Not read.</Trans>
            </b>{" "}
            {failed.reason === "busy"
              ? t`${PROVIDER} did not answer: too many requests. Try again in a minute.`
              : failed.reason === "unknown_work"
                ? t`${PROVIDER} does not know this DOI.`
                : t`${PROVIDER} did not answer. Try again later.`}
          </span>
        </p>
        {button(t`Try again`)}
      </div>
    );
  };
  return (
    <Fold
      label={title}
      end={
        <span className="meta">
          {read !== undefined
            ? t`${i18n.number(read.works.length)} of ${i18n.number(read.citations)}`
            : blocked === "no-doi"
              ? t`needs a DOI`
              : (stored.error ?? t`not read yet`)}
        </span>
      }
    >
      {body()}
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          {error}
        </p>
      )}
    </Fold>
  );
}

/** How many citations have a sentence, of how many, who said it and when. */
function Coverage({ read }: { read: Read }) {
  const { t, i18n } = useLingui();
  const all = i18n.number(read.citations);
  const some = i18n.number(read.works.length);
  const from = `${PROVIDER}, ${isoDay(read.asOf)}`;
  return (
    <p className="meta">
      {read.citations === 0
        ? t`No work that cites it is known · ${from}`
        : read.works.length === 0
          ? t`None of its ${all} citations has its sentence · ${from}`
          : t`${some} of ${all} citations have their sentence · ${from}`}
      {read.cut && t`. There are more: only the first ${all} were read`}
    </p>
  );
}

function Works({ works }: { works: readonly Work[] }) {
  const { t, i18n } = useLingui();
  const [use, setUse] = useState<Use | "none" | "">("");
  const [open, setOpen] = useState(false);
  const labels: Readonly<Record<Use, string>> = {
    result: t`compares results`,
    methodology: t`uses its method`,
    background: t`background`,
  };
  const of = (wanted: typeof use) =>
    wanted === ""
      ? works
      : works.filter(({ uses }) => (wanted === "none" ? uses.length === 0 : uses.includes(wanted)));
  const kinds = (
    [
      ["", t`All`],
      ["result", t`Compares results`],
      ["methodology", t`Uses its method`],
      ["background", t`Background`],
      ["none", t`No label`],
    ] as const
  ).filter(([kind]) => of(kind).length > 0);
  // A new read can leave the chosen kind with nothing: then all are shown.
  const chosen = kinds.some(([kind]) => kind === use) ? use : "";
  const listed = of(chosen);
  return (
    <>
      {works.length > SHOWN && kinds.length > 2 && (
        <select
          className="select"
          aria-label={t`Show citations`}
          value={chosen}
          onChange={(event) => {
            setUse(event.target.value as typeof use);
            setOpen(false);
          }}
        >
          {kinds.map(([kind, label]) => (
            <option key={kind} value={kind}>
              {`${label} · ${i18n.number(of(kind).length)}`}
            </option>
          ))}
        </select>
      )}
      <ul className="lb-citing" id="citing-list" aria-label={t`Works that cite it`}>
        {(open ? listed : listed.slice(0, SHOWN)).map((work, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two works can have the same title and no DOI
          <li key={`${work.doi ?? work.title}:${index}`}>
            <p>
              {work.doi === undefined ? (
                work.title
              ) : (
                <a
                  href={`https://doi.org/${encodeURIComponent(work.doi)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {work.title}
                </a>
              )}{" "}
              {work.year !== undefined && <span className="meta tnum">{work.year}</span>}
            </p>
            {work.uses.length > 0 && (
              <p className="lb-uses">
                {work.uses.map((one) => (
                  <span className="chip" key={one}>
                    {labels[one]}
                  </span>
                ))}
              </p>
            )}
            {work.sentences.map((sentence) => (
              <blockquote className="quote" key={sentence}>
                {sentence}
              </blockquote>
            ))}
          </li>
        ))}
      </ul>
      {listed.length > SHOWN && (
        <ShowMore
          expanded={open}
          controls="citing-list"
          collapsedLabel={t`Show all ${i18n.number(listed.length)}`}
          expandedLabel={t`Show fewer`}
          onToggle={() => setOpen(!open)}
        />
      )}
    </>
  );
}
