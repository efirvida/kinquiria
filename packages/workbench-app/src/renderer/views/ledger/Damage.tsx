import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { i18n } from "../../i18n/language";
import { Icon } from "../../ui/Icon";
import type { Damaged } from "./ledger-model";

/** The words both texts begin and end with, and what differs between them. */
function changed(before: string, after: string) {
  const a = before.split(" ");
  const b = after.split(" ");
  let head = 0;
  while (head < Math.min(a.length, b.length) && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < Math.min(a.length, b.length) - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const join = (words: string[]) => words.join(" ");
  return {
    head: join(a.slice(0, head)),
    removed: join(a.slice(head, a.length - tail)),
    added: join(b.slice(head, b.length - tail)),
    tail: join(a.slice(a.length - tail)),
  };
}

/** A claim whose file was changed or lost outside the application, and the two ways out (ledger.html#damage). */
export function Damage({
  damaged,
  busy,
  onSettle,
}: {
  damaged: Damaged;
  busy: boolean;
  onSettle(keep: boolean): void;
}) {
  const { t } = useLingui();
  const [seen, setSeen] = useState(false);
  const { id, recorded, current, at } = damaged;
  const day =
    at === undefined
      ? t`earlier`
      : new Date(at).toLocaleDateString(i18n.locale === "es" ? "es" : "en-GB", {
          day: "numeric",
          month: "long",
        });
  const diff = current === undefined ? undefined : changed(recorded, current);
  return (
    <div className="gap lg-damage" role="alert">
      <Icon name="alert" />
      <div>
        <p>
          {diff === undefined ? (
            <Trans>
              <b>{id} was removed outside the application.</b> It was recorded on {day}.
            </Trans>
          ) : (
            <Trans>
              <b>{id} was changed outside the application.</b> Its statement no longer matches what
              was recorded on {day}.
            </Trans>
          )}
        </p>
        {diff !== undefined && seen && (
          <div className="diff" id={`damage-${id}`}>
            <span className="ctx">
              <span className="gutter" aria-hidden="true">
                -
              </span>
              {diff.head} <del className="tc by-1">{diff.removed}</del> {diff.tail}
            </span>
            {"\n"}
            <span className="ctx">
              <span className="gutter" aria-hidden="true">
                +
              </span>
              {diff.head} <ins className="tc by-1">{diff.added}</ins> {diff.tail}
            </span>
          </div>
        )}
        <div className="card-actions">
          <button
            className="btn btn-sm btn-primary"
            type="button"
            disabled={busy}
            onClick={() => onSettle(false)}
          >
            {t`Bring back the recorded text`}
          </button>
          {diff !== undefined && (
            <>
              <button
                className="btn btn-sm"
                type="button"
                disabled={busy}
                onClick={() => onSettle(true)}
              >
                {t`Keep the change`}
              </button>
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                aria-expanded={seen}
                aria-controls={`damage-${id}`}
                onClick={() => setSeen(!seen)}
              >
                {t`See the change`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
