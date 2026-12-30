import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useId, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { goClaim, goFile, HREF } from "../../route";
import { isoDay } from "../../ui/day";
import { Icon } from "../../ui/Icon";
import { useNotes } from "./ReferenceDetail";
import { providerName, type SourceDetail } from "./types";

/**
 * A retraction somebody reports, for the person to accept or reject (library.html `#retraction`): who says it, what rests
 * on the reference, and what accepting does. Nothing is marked before that.
 */
export function RetractionReview({
  detail,
  readOnly,
  onDecided,
}: {
  detail: SourceDetail;
  readOnly: boolean;
  onDecided(accepted: boolean): void;
}) {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const { qualifiedRef, metadata } = detail;
  const uses = useRequest("library.source.uses", { qualifiedRef });
  useEvent("ledger.changed", uses.reload);
  const notes = useNotes(detail).length;
  const field = useId();
  const input = useRef<HTMLInputElement>(null);
  const [why, setWhy] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const asking = why !== undefined;
  useEffect(() => {
    if (asking) input.current?.focus();
  }, [asking]);

  const { retraction } = metadata;
  if (retraction === undefined) return null;
  const names = (list: readonly string[]) =>
    new Intl.ListFormat(i18n.locale).format(list.map(providerName));
  const { on } = retraction;
  const who = names(retraction.by);
  const silent = names(retraction.silent ?? []);
  const claims = uses.data?.claims ?? [];
  const passages = uses.data?.passages ?? [];
  const nothing = uses.data !== undefined && claims.length + passages.length + notes === 0;

  const decide = async (decision: "accepted" | "rejected") => {
    setBusy(true);
    try {
      await bridge.request("library.retractions.decide", {
        qualifiedRef,
        decision,
        ...(decision === "rejected" ? { reason: why ?? "" } : {}),
      });
      onDecided(decision === "accepted");
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  const notice =
    retraction.notice === undefined ? undefined : `https://doi.org/${retraction.notice}`;
  return (
    <article
      className="proposal lb-app-proposal"
      aria-label={t`Retraction suggestion`}
      id="retraction"
    >
      <div className="proposal-head">
        <Icon name="alert" />
        <span className="label">{t`Mark as retracted?`}</span>
        <span className="when">{isoDay(retraction.asOf)}</span>
      </div>
      <p className="lb-prop-text">
        {on === undefined
          ? t`${who} says this work was retracted.`
          : t`${who} says this work was retracted on ${on}.`}
        {silent !== "" && ` ${t`${silent} does not say.`}`}
      </p>
      <h3 className="ref-label">{t`What rests on it`}</h3>
      {nothing ? (
        <p className="muted">{t`No claim, manuscript or note of yours.`}</p>
      ) : (
        <ul className="lb-rests">
          {claims.map(({ id, text }) => (
            <li key={id}>
              <a
                href={HREF.ledger}
                onClick={(event) => {
                  event.preventDefault();
                  goClaim(id);
                }}
              >
                {id}
              </a>
              <span>{text}</span>
            </li>
          ))}
          {passages.map(({ path, lines }) => {
            const where = lines.join(", ");
            return (
              <li key={path}>
                <a
                  href={HREF.files}
                  title={path}
                  onClick={(event) => {
                    event.preventDefault();
                    goFile(path);
                  }}
                >
                  {path.split("/").at(-1)}
                </a>
                <span>
                  {t`${plural(lines.length, { one: `# passage, line ${where}`, other: `# passages, lines ${where}` })}`}
                </span>
              </li>
            );
          })}
          {notes > 0 && (
            <li>
              <a href={HREF.notes}>{t`Notes`}</a>
              <span>{t`${plural(notes, { one: "# note", other: "# notes" })}`}</span>
            </li>
          )}
        </ul>
      )}
      <p className="meta">
        {claims.length === 0
          ? t`Nothing is deleted.`
          : t`${plural(claims.length, { one: "If you accept, the claim needs its checks again. Nothing is deleted.", other: "If you accept, the # claims need their checks again. Nothing is deleted." })}`}
        {readOnly && ` ${t`This library is read-only: the decision is made where it is kept.`}`}
      </p>
      {asking && (
        <div className="lb-reason" id="retraction-reason">
          <label className="field-label" htmlFor={field}>{t`Why not?`}</label>
          <input
            className="input"
            id={field}
            ref={input}
            value={why}
            placeholder={t`For example: the notice is about another version`}
            onChange={(event) => setWhy(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && why.trim() !== "" && !busy) void decide("rejected");
            }}
          />
        </div>
      )}
      <div className="card-actions">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={readOnly || busy}
          onClick={() => void decide("accepted")}
        >
          <Icon name="check" />
          <Trans>Accept</Trans>
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={readOnly || busy || (asking && why.trim() === "")}
          onClick={() => (asking ? void decide("rejected") : setWhy(""))}
        >
          {asking ? t`Reject` : t`Reject…`}
        </button>
        {notice !== undefined && (
          <a
            className="btn btn-sm btn-ghost"
            href={notice}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="external" />
            <Trans>Read the notice</Trans>
          </a>
        )}
      </div>
      {error !== undefined && (
        <p className="lb-prop-text" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
