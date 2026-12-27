import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { Ask } from "../../ui/Ask";
import type { HostApi } from "../types";
import { useWork } from "./useWork";

type Records = Methods["manuscript.records"]["result"];

/** The methods as the records tell them (files-manuscript.html #methods): each part is read here and goes in as one suggestion. */
export function RecordsDialog({
  host,
  path,
  onPut,
  onClose,
}: {
  host: HostApi;
  path: string;
  /** It is in the text, in the file it says. */
  onPut(made: Methods["manuscript.records.put"]["result"]): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [records, setRecords] = useState<Records>();
  const [unread, setUnread] = useState<string>();
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const { busy, failure, run } = useWork(onClose);
  useEffect(() => {
    let here = true;
    host.request("manuscript.records", { path }).then(
      (found) => here && setRecords(found),
      (error: unknown) => here && setUnread(messageOf(error)),
    );
    return () => {
      here = false;
    };
  }, [host, path]);
  const parts = records?.parts ?? [];
  const chosen = parts.filter(({ id }) => !left.has(id)).map(({ id }) => id);
  const none = records !== undefined && parts.length === 0;
  const put = async () => {
    const blocked = await host.files.saveAll([path]);
    if (blocked !== undefined) throw new Error(blocked.reason || t`The file changed outside.`);
    onPut(await host.request("manuscript.records.put", { path, parts: chosen }));
    return true;
  };
  return (
    <Ask
      title={t`Methods from the records`}
      wide
      note={
        none
          ? t`Nothing for a section of methods is recorded yet: no search, no kept result of an analysis, no systematic review.`
          : t`What the records of this project show was done. How the data were measured, and why each analysis was chosen, is yours to write.`
      }
      error={
        unread !== undefined
          ? [t`The records were not read`, unread]
          : failure === undefined
            ? undefined
            : [t`It was not suggested`, failure]
      }
      onCancel={onClose}
      actions={
        none || unread !== undefined
          ? [{ label: t`Close`, focus: true, run: onClose }]
          : [
              { label: t`Cancel`, run: onClose },
              {
                label: t`Suggest it in the text`,
                look: "primary",
                focus: true,
                busy: busy || chosen.length === 0,
                run: () => run(put),
              },
            ]
      }
    >
      {parts.length > 0 && (
        <>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset does not scroll. */}
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard has to reach it. */}
          <div className="from-records" role="group" aria-label={t`Parts`} tabIndex={0}>
            {parts.map(({ id, title, blocks }) => (
              <section key={id}>
                <label>
                  <input
                    type="checkbox"
                    checked={!left.has(id)}
                    onChange={({ target }) =>
                      setLeft((before) => {
                        const next = new Set(before);
                        if (target.checked) next.delete(id);
                        else next.add(id);
                        return next;
                      })
                    }
                  />
                  <b>{title}</b>
                </label>
                <div className="pick-text">
                  {blocks.map(({ text, quote, items }, at) =>
                    items !== undefined ? (
                      // biome-ignore lint/suspicious/noArrayIndexKey: the text is written once and does not move.
                      <ul key={at}>
                        {items.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    ) : quote !== undefined ? (
                      // biome-ignore lint/suspicious/noArrayIndexKey: the same.
                      <blockquote key={at}>{quote}</blockquote>
                    ) : (
                      // biome-ignore lint/suspicious/noArrayIndexKey: the same.
                      <p key={at}>{text}</p>
                    ),
                  )}
                </div>
              </section>
            ))}
          </div>
          <p className="dialog-note">
            {records?.section === undefined
              ? t`This manuscript has no section of methods. The suggestion makes one, before the references.`
              : t`It goes at the end of the section “${records.section}”, as a suggestion.`}
          </p>
        </>
      )}
    </Ask>
  );
}
