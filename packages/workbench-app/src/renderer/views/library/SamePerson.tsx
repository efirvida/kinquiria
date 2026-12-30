import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { listOf } from "../../i18n/list";
import { HREF } from "../../route";
import { AskDialog } from "../../ui/AskDialog";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { isReadOnly } from "./types";
import type { BibliometricsState } from "./useBibliometrics";

/** An author of the counts: the library and the author in it. */
export function authorOf(key: string): { readonly libraryId: string; readonly id: string } {
  const [libraryId = "", id = ""] = key.split("::");
  return { libraryId, id };
}

/**
 * Whether an author is another one too (ADR-0011 decision 5): what is proposed waits in Suggestions, and the person can say it
 * of two that nothing joined. Only the counts change, and it can be undone.
 */
export function SamePerson({
  state,
  author,
}: {
  state: BibliometricsState;
  author: { readonly key: string; readonly name: string };
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [refusal, setRefusal] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [other, setOther] = useState("");
  const { name } = author;
  const { libraryId, id } = authorOf(author.key);
  const { data, reload } = useRequest("library.people.list", {});
  useEvent("library.changed", reload);
  const about = (data?.proposals ?? []).filter(
    (one) => one.libraryId === libraryId && one.authorIds.includes(id),
  );
  const waiting = about.find((one) => one.state === "pending");
  const joined = about.find((one) => one.state === "accepted");
  const others = (state.data?.byAuthor.rows ?? []).filter(
    ({ key }) => key !== author.key && authorOf(key).libraryId === libraryId,
  );
  const library = state.path.find((one) => one.id === libraryId);
  const namesOf = ({ names }: { names: readonly { readonly name: string }[] }) =>
    listOf(names.map(({ name }) => name));
  const joinedNames = joined === undefined ? "" : namesOf(joined);
  const waitingNames = waiting === undefined ? "" : namesOf(waiting);
  const decide = (authorIds: readonly string[], decision: "same-person" | "undecided") =>
    bridge.request("library.people.decide", { libraryId, authorIds: [...authorIds], decision });
  if (data === undefined || library === undefined || isReadOnly(library)) return null;
  return (
    <>
      {joined !== undefined && (
        <>
          <p className="ref-line">
            <Trans>Counted as one person: {joinedNames}.</Trans>
          </p>
          <div className="ref-actions">
            <button
              className="btn btn-sm"
              type="button"
              onClick={() =>
                decide(joined.authorIds, "undecided").then(
                  () => setRefusal(undefined),
                  (error: unknown) => setRefusal(messageOf(error)),
                )
              }
            >
              <Trans>Count them apart</Trans>
            </button>
          </div>
        </>
      )}
      {refusal !== undefined && <Failure>{refusal}</Failure>}
      {waiting !== undefined ? (
        <p className="ref-line">
          <Trans>
            These may be one person: {waitingNames}.{" "}
            <a className="cite" href={HREF["review-queue"]}>
              Decide in Suggestions
            </a>
          </Trans>
        </p>
      ) : (
        others.length > 0 && (
          <div className="ref-actions">
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => {
                setOther("");
                setAsking(true);
              }}
            >
              <Icon name="link" />
              <Trans>Same person as…</Trans>
            </button>
          </div>
        )
      )}
      {asking && (
        <AskDialog
          title={t`Who else is ${name}?`}
          action={t`Count as one`}
          ready={other !== ""}
          act={async () => {
            const with_ = others.find(({ key }) => key === other);
            if (with_ === undefined) return;
            const pair = [id, authorOf(with_.key).id].sort();
            await decide(pair, "same-person");
            // The one that is left has the first of the ids and the most complete of the names.
            const names = [name, with_.label ?? ""].sort((x, y) => y.length - x.length);
            const key = `${libraryId}::${pair[0]}`;
            state.choose({
              ...{ type: "works", kind: "author", title: names[0] ?? name },
              query: { dimension: "author", key },
            });
          }}
          onClose={() => setAsking(false)}
        >
          <div className="dialog-field">
            <label className="field-label" htmlFor="same-person">
              <Trans>The same person as</Trans>
            </label>
            <select
              className="select"
              id="same-person"
              data-autofocus
              value={other}
              onChange={(event) => setOther(event.target.value)}
            >
              <option value="" disabled>
                {t`Choose…`}
              </option>
              {others.map(({ key, label, count }) => (
                <option key={key} value={key}>
                  {`${label ?? key} (${count})`}
                </option>
              ))}
            </select>
            <p className="field-help">
              <Trans>
                Only the counts change. The references keep the names they print, and you can undo
                it.
              </Trans>
            </p>
          </div>
        </AskDialog>
      )}
    </>
  );
}
