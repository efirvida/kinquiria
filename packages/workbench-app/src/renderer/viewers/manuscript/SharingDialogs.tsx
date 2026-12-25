import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { PRODUCT_NAME } from "../../product";
import { Reason } from "../../ui/AgentModel";
import { Ask } from "../../ui/Ask";
import { Icon, type IconName } from "../../ui/Icon";
import type { DocumentHandle, HostApi } from "../types";
import type { ReceivedCopy, Sharing } from "./useSharing";
import { dateText } from "./useVersions";

const listed = (parts: readonly string[]) =>
  new Intl.ListFormat(document.documentElement.lang || "en").format(parts);
const written = ({ suggestions, comments }: { suggestions: number; comments: number }) =>
  listed([
    ...(suggestions > 0
      ? [plural(suggestions, { one: "# suggestion", other: "# suggestions" })]
      : []),
    ...(comments > 0 ? [plural(comments, { one: "# comment", other: "# comments" })] : []),
  ]);

/** One request of a dialog: under way, or what it said when it could not be done. */
function useWork(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  return {
    busy,
    failure,
    run(work: () => Promise<boolean>) {
      setBusy(true);
      setFailure(undefined);
      work().then(
        (done) => (done ? onDone() : setBusy(false)),
        (error: unknown) => {
          setFailure(messageOf(error));
          setBusy(false);
        },
      );
    },
  };
}

const Goes = ({ icon, children }: { icon: IconName; children: string }) => (
  <li>
    <Icon name={icon} />
    <span>{children}</span>
  </li>
);

/** What is sent, before the file is made (manuscript-history.html #send). */
export function SendDialog({
  host,
  document,
  sharing,
}: {
  host: HostApi;
  document: DocumentHandle;
  sharing: Sharing;
}) {
  const { t } = useLingui();
  const { path } = document;
  const [holds, setHolds] = useState<Methods["review.prepare"]["result"]>();
  const [ask, setAsk] = useState("");
  const [comments, setComments] = useState(true);
  const [pdf, setPdf] = useState(false);
  const { busy, failure, run } = useWork(sharing.close);
  const [unread, setUnread] = useState<string>();
  useEffect(() => {
    // What is sent is the file as it is saved.
    host.files
      .saveAll([path])
      .then((blocked) => {
        if (blocked !== undefined) throw new Error(blocked.reason || t`The file changed outside.`);
        return host.request("review.prepare", { path });
      })
      .then(setHolds, (error: unknown) => setUnread(messageOf(error)));
  }, [host, path, t]);
  const wrong = failure ?? unread;
  const parts = holds && [
    ...(pdf ? [] : [t`the text`]),
    ...(!pdf && holds.figures > 0
      ? [plural(holds.figures, { one: "# figure", other: "# figures" })]
      : []),
    ...(!pdf && holds.bibliographies > 0 ? [t`the bibliography`] : []),
    ...(holds.pdf ? [t`the PDF`] : []),
  ];
  const goes = parts && listed(parts);
  return (
    <Ask
      title={t`Send for review`}
      wide
      note={<Trans>Makes one file. You send it as you like: {PRODUCT_NAME} sends nothing.</Trans>}
      error={wrong === undefined ? undefined : [t`The file was not made`, wrong]}
      onCancel={sharing.close}
      actions={[
        { label: t`Cancel`, run: sharing.close },
        {
          label: t`Save the file…`,
          look: "primary",
          focus: true,
          busy: busy || holds === undefined,
          run: () => run(() => sharing.makeCopy({ ask, comments: comments && !pdf, pdf })),
        },
      ]}
    >
      <div className="choices" role="radiogroup" aria-label={t`Who gets it`}>
        <label className="choice">
          <input type="radio" name="send-as" checked={!pdf} onChange={() => setPdf(false)} />
          <span>
            <b>
              <Trans>For somebody with {PRODUCT_NAME}</Trans>
            </b>
            <span className="meta">
              <Trans>They comment and suggest on the text, and give you a file back</Trans>
            </span>
          </span>
        </label>
        <label className="choice">
          <input
            type="radio"
            name="send-as"
            checked={pdf}
            disabled={holds !== undefined && !holds.pdf}
            onChange={() => setPdf(true)}
          />
          <span>
            <b>
              <Trans>A PDF, for anybody</Trans>
            </b>
            <span className="meta">
              {holds !== undefined && !holds.pdf ? (
                <Trans>This manuscript has no PDF yet. Make it first.</Trans>
              ) : (
                <Trans>
                  They write notes on it with their own reader. The notes come back as comments
                </Trans>
              )}
            </span>
          </span>
        </label>
      </div>
      {!pdf && (
        <label className="field">
          <Trans>What you ask of them</Trans>
          <textarea
            className="textarea"
            rows={2}
            value={ask}
            maxLength={2000}
            onChange={(event) => setAsk(event.target.value)}
          />
        </label>
      )}
      {!pdf && holds !== undefined && holds.comments > 0 && (
        <label className="field">
          <input
            type="checkbox"
            checked={comments}
            onChange={(event) => setComments(event.target.checked)}
          />{" "}
          {plural(holds.comments, {
            one: "With the open comment",
            other: "With the # open comments",
          })}
        </label>
      )}
      {goes !== undefined && (
        <ul className="hs-goes" aria-label={t`What goes in the file`}>
          <Goes icon="check">{goes.charAt(0).toUpperCase() + goes.slice(1)}</Goes>
          <Goes icon="x">
            {t`Never: the documents of your library, conversations, notes, data and settings`}
          </Goes>
        </ul>
      )}
    </Ask>
  );
}

/** The person's review of a copy, as a file (manuscript-history.html #give-back). */
export function GiveDialog({
  copy,
  you,
  sharing,
}: {
  copy: ReceivedCopy;
  /** How they sign, when they said it before. */
  you: string;
  sharing: Sharing;
}) {
  const { t } = useLingui();
  const [name, setName] = useState(you);
  const { busy, failure, run } = useWork(sharing.close);
  const { from } = copy;
  const nothing = copy.suggestions + copy.comments === 0;
  const what = written(copy);
  const value = name.trim();
  const save = () => value !== "" && !busy && !nothing && run(() => sharing.giveBack(value));
  return (
    <Ask
      title={t`Give the review back`}
      wide
      note={
        nothing ? (
          <Trans>You have not suggested or commented anything yet.</Trans>
        ) : (
          <Trans>
            Makes one file with your {what}. Send it to {from} as you like.
          </Trans>
        )
      }
      error={failure === undefined ? undefined : [t`The file was not made`, failure]}
      onCancel={sharing.close}
      actions={[
        { label: t`Cancel`, run: sharing.close },
        {
          label: t`Save the file…`,
          look: "primary",
          busy: busy || nothing || value === "",
          run: save,
        },
      ]}
    >
      <label className="field">
        <Trans>Your name</Trans>
        <input
          className="input"
          value={name}
          data-autofocus=""
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
          }}
        />
      </label>
    </Ask>
  );
}

/** Above the text: whose copy this is, or what a file brought (manuscript-history.html #received, #sent, #returned). */
export function SharingNotice({ sharing }: { sharing: Sharing }) {
  const { note, copy } = sharing;
  const ok = (
    <button className="btn btn-ghost btn-sm" type="button" onClick={sharing.read}>
      <Trans>OK</Trans>
    </button>
  );
  if (note?.kind === "failed")
    return (
      <div className="notice is-slim is-warn" role="alert">
        <Icon name="alert" />
        <p>
          <Trans>
            <b>The review could not be opened.</b> <Reason text={note.reason} /> Nothing was added.
          </Trans>
        </p>
        {ok}
      </div>
    );
  if (note?.kind === "sent")
    return (
      <div className="notice is-slim" role="status">
        <Icon name="check-circle" />
        <p>
          <Trans>
            The review copy is in <b>{note.file}</b>. This version is kept as “Sent for review”.
          </Trans>
        </p>
        {ok}
      </div>
    );
  if (note?.kind === "returned") {
    const { from, suggestions, comments } = note;
    const total = suggestions + comments;
    const what = written(note);
    const { placed, unplaced } = note.notes ?? { placed: 0, unplaced: 0 };
    return (
      <div className="notice is-slim" role="status">
        <Icon name="check-circle" />
        <p>
          {note.notes !== undefined && total === 0 ? (
            <Trans>
              <b>The notes of this PDF were already in.</b> There is nothing new in it.
            </Trans>
          ) : note.notes !== undefined ? (
            <>
              <b>
                <Trans>The notes of a PDF are in.</Trans>
              </b>{" "}
              {unplaced === 0
                ? plural(placed, { one: "# found its place.", other: "# found their place." })
                : plural(placed, {
                    one: `# found its place, ${unplaced} did not.`,
                    other: `# found their place, ${unplaced} did not.`,
                  })}{" "}
              <Trans>Your text did not change.</Trans>
            </>
          ) : total === 0 ? (
            <Trans>
              <b>The review of {from} was already in.</b> There is nothing new in this file.
            </Trans>
          ) : (
            <>
              <b>
                <Trans>The review of {from} is in.</Trans>
              </b>{" "}
              {plural(total, { one: `${what} was added.`, other: `${what} were added.` })}{" "}
              <Trans>Your text did not change.</Trans>
            </>
          )}
        </p>
        {ok}
      </div>
    );
  }
  if (copy === undefined) return null;
  const { from, ask } = copy;
  const day = dateText(new Date(copy.at), new Date());
  return (
    <div className="notice is-slim" role="status">
      <Icon name="info" />
      <p>
        <Trans>
          <b>A review copy of {from}</b>, {day}.
        </Trans>{" "}
        {ask !== undefined && <>“{ask}” </>}
        <Trans>What you change becomes a suggestion.</Trans>
      </p>
      <button className="btn btn-sm btn-primary" type="button" onClick={sharing.give}>
        <Trans>Give it back…</Trans>
      </button>
    </div>
  );
}
