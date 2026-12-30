import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { isoDay, isoMinute } from "../../ui/day";
import { LibraryDialog } from "./LibraryDialog";
import { ActNotice } from "./RemoveReference";
import { providerName } from "./types";
import { useFieldLabels } from "./useFieldLabels";

type Entry = Methods["library.source.history"]["result"]["entries"][number];

const words = (value: Entry["from"]): string | undefined =>
  value === null || value === undefined || value === ""
    ? undefined
    : Array.isArray(value)
      ? value.map(String).join("; ") || undefined
      : String(value);

/** Every change of a reference, newest first, each with the way back to the value it replaced (library.js `historyDialog`). */
export function ReferenceHistory({
  qualifiedRef,
  readOnly,
  onClose,
}: {
  qualifiedRef: string;
  readOnly: boolean;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const labels = useFieldLabels();
  const detail = useRequest("library.source", { qualifiedRef });
  const history = useRequest("library.source.history", { qualifiedRef });
  useEvent("library.changed", history.reload);
  const [error, setError] = useState<string>();
  const rows = [
    ...(history.data?.entries ?? []).map((entry) => ({
      key: `${entry.editId}/${entry.field}`,
      field: labels[entry.field],
      before: words(entry.from),
      after: words(entry.to),
      actor: entry.actor,
      at: entry.at,
      back: () => void putBack(entry),
    })),
    ...(history.data?.retractions ?? []).map(({ accepted, by, reason = "", actor, at }) => {
      const who = by.map(providerName).join(", ");
      return {
        key: `retraction ${at}`,
        field: t`Retraction`,
        before: who === "" ? undefined : t`Reported by ${who}`,
        after: accepted ? t`Retracted` : t`Not marked: ${reason}`,
        actor,
        at,
        back: undefined,
      };
    }),
    ...(history.data?.records ?? []).map(({ before, after, actor, at }) => ({
      key: `records ${after}`,
      field: t`Records`,
      before: String(before),
      after: t`${after} joined`,
      actor,
      at,
      back: undefined,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const metadata = detail.data?.metadata;
  const day = metadata?.added && isoDay(metadata.added);
  const file = metadata?.importedFrom;

  const putBack = async (entry: Entry) => {
    try {
      await bridge.request("library.source.edit", {
        qualifiedRef,
        fields: {
          [entry.field]: Array.isArray(entry.from) ? entry.from.map(String) : String(entry.from),
        },
      });
      setError(undefined);
    } catch (failure) {
      setError(messageOf(failure));
    }
  };

  return (
    <LibraryDialog
      id="ref-history"
      icon="history"
      wide
      title={t`History of this reference`}
      note={metadata?.title}
      onClose={onClose}
    >
      {(error ?? history.error) !== undefined && (
        <ActNotice tone="error">{error ?? history.error}</ActNotice>
      )}
      {rows.length > 0 && (
        <table className="table is-wrap lb-history" aria-label={t`Changes, newest first`}>
          <colgroup>
            <col style={{ width: 74 }} />
            <col />
            <col />
            <col style={{ width: 128 }} />
            <col style={{ width: 92 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{t`Field`}</th>
              <th scope="col">{t`Before`}</th>
              <th scope="col">{t`After`}</th>
              <th scope="col">{t`Who`}</th>
              <th scope="col">
                <span className="sr-only">{t`Action`}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, field, before, after, actor, at, back }) => {
              return (
                <tr key={key}>
                  <th scope="row">{field}</th>
                  <td className="muted">{before ?? t`none`}</td>
                  <td>{after ?? t`none`}</td>
                  <td>
                    {/^(human:|app:)/.test(actor) ? t`You` : actor}
                    <span className="cell-meta">{isoMinute(at)}</span>
                  </td>
                  <td>
                    {!readOnly && before !== undefined && back !== undefined && (
                      <button
                        className="btn btn-sm btn-ghost"
                        type="button"
                        aria-label={t`Use again: ${before} as ${field}`}
                        onClick={back}
                      >
                        <Trans>Use again</Trans>
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {metadata !== undefined && history.data !== undefined && (
        <p className="meta">
          {day === undefined || file === undefined ? null : t`Added from ${file} on ${day}.`}{" "}
          {rows.length === 0
            ? t`Nobody has changed it since.`
            : t`Every value it ever had is kept.`}
        </p>
      )}
    </LibraryDialog>
  );
}
