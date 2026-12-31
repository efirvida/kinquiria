import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { PRODUCT_NAME } from "../../product";
import { SetupItem } from "../../setup/SetupItem";
import { useSetup } from "../../setup/useSetup";
import { Reason } from "../../ui/AgentModel";
import { Ask } from "../../ui/Ask";
import { Choice } from "../../ui/Choice";
import { dateText } from "../../ui/day";
import { Icon, type IconName } from "../../ui/Icon";
import type { DocumentHandle, HostApi } from "../types";
import type { ReceivedCopy, Sharing } from "./useSharing";
import { useWork } from "./useWork";

const listed = (parts: readonly string[]) =>
  new Intl.ListFormat(document.documentElement.lang || "en").format(parts);
const written = ({ suggestions, comments }: { suggestions: number; comments: number }) =>
  listed([
    ...(suggestions > 0
      ? [plural(suggestions, { one: "# suggestion", other: "# suggestions" })]
      : []),
    ...(comments > 0 ? [plural(comments, { one: "# comment", other: "# comments" })] : []),
  ]);

const Goes = ({ icon, children }: { icon: IconName; children: string }) => (
  <li>
    <Icon name={icon} />
    <span>{children}</span>
  </li>
);

/** What goes out with this manuscript: its files as they are saved. */
function useHolds(host: HostApi, path: string) {
  const { t } = useLingui();
  const [holds, setHolds] = useState<Methods["review.prepare"]["result"]>();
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
  return { holds, unread };
}

/** One `.tex` for the journal, before the folder is made (files-manuscript.html #export-tex). */
export function FlattenDialog({
  host,
  document,
  sharing,
}: {
  host: HostApi;
  document: DocumentHandle;
  sharing: Sharing;
}) {
  const { t } = useLingui();
  const { holds, unread } = useHolds(host, document.path);
  const [clean, setClean] = useState(true);
  const [withPdf, setWithPdf] = useState(true);
  const { busy, failure, run } = useWork(sharing.close);
  const wrong = failure ?? unread;
  const pdf = withPdf && holds?.pdf !== false;
  const open = holds === undefined ? 0 : holds.suggestions + holds.comments;
  const what = holds === undefined ? "" : written(holds);
  return (
    <Ask
      title={t`One .tex for the journal`}
      wide
      note={
        <Trans>
          Makes a folder with one .tex, its bibliography and its figures. It builds without this
          application.
        </Trans>
      }
      error={wrong === undefined ? undefined : [t`The folder was not made`, wrong]}
      onCancel={sharing.close}
      actions={[
        { label: t`Cancel`, run: sharing.close },
        {
          label: t`Choose the folder…`,
          look: "primary",
          focus: true,
          busy: busy || holds === undefined,
          run: () => run(() => sharing.makeFlat({ comments: !clean, pdf })),
        },
      ]}
    >
      <div className="choices">
        <Choice checked={clean} onChange={setClean} label={<Trans>Leave out the % comments</Trans>}>
          <Trans>Reviewers could read them</Trans>
        </Choice>
        <Choice
          checked={pdf}
          disabled={holds?.pdf === false}
          onChange={setWithPdf}
          label={<Trans>Include the PDF</Trans>}
        >
          {holds?.pdf === false && <Trans>This manuscript has no PDF yet. Make it first.</Trans>}
        </Choice>
      </div>
      {pdf && holds?.pdfOld && (
        <p className="dialog-note" role="note">
          <Trans>
            The text changed after its PDF was made. Build it again first, so that both say the
            same.
          </Trans>
        </p>
      )}
      {open > 0 && (
        <p className="dialog-note">
          {plural(open, {
            one: `${what} is open. It does not go into the folder.`,
            other: `${what} are open. They do not go into the folder.`,
          })}
        </p>
      )}
    </Ask>
  );
}

const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** A Word document of the manuscript, before it is made (files-manuscript.html #export-word). */
export function WordDialog({
  host,
  document,
  sharing,
}: {
  host: HostApi;
  document: DocumentHandle;
  sharing: Sharing;
}) {
  const { t } = useLingui();
  const { holds, unread } = useHolds(host, document.path);
  const setup = useSetup();
  const on = setup.found.data;
  const [model, setModel] = useState<File>();
  const picker = useRef<HTMLInputElement>(null);
  const { busy, failure, run } = useWork(sharing.close);
  const wrong = failure ?? unread ?? setup.found.error;
  const open = holds === undefined ? 0 : holds.suggestions + holds.comments;
  const what = holds === undefined ? "" : written(holds);
  return (
    <Ask
      title={t`Export to Word`}
      wide
      note={
        <Trans>
          For a coauthor who writes in Word. The manuscript stays in LaTeX: changes made in Word do
          not come back.
        </Trans>
      }
      error={wrong === undefined ? undefined : [t`The document was not made`, wrong]}
      onCancel={sharing.close}
      actions={[
        { label: t`Cancel`, run: sharing.close },
        {
          label: t`Export…`,
          look: "primary",
          focus: true,
          busy: busy || holds === undefined || on?.word.installed !== true,
          run: () => run(() => sharing.makeWord(model)),
        },
      ]}
    >
      {on !== undefined && !on.word.installed && (
        <ul className="rows card">
          <SetupItem id="word" on={on} setup={setup} />
        </ul>
      )}
      <div className="choices" role="radiogroup" aria-label={t`How it looks`}>
        <Choice
          among="word-as"
          checked={model === undefined}
          onChange={() => setModel(undefined)}
          label={<Trans>The styles of Word</Trans>}
        >
          <Trans>Headings, captions and text have their style, so you change them there</Trans>
        </Choice>
        <Choice
          among="word-as"
          checked={model !== undefined}
          onChange={() => picker.current?.click()}
          label={<Trans>A Word file as the model…</Trans>}
        >
          {model === undefined ? <Trans>The template of a journal, for example</Trans> : model.name}
        </Choice>
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        accept={`.docx,${WORD_TYPE}`}
        aria-label={t`Word file to take the styles from`}
        onChange={(event) => {
          setModel(event.target.files?.[0] ?? model);
          event.target.value = "";
        }}
      />
      {open > 0 && (
        <p className="dialog-note">
          {plural(open, {
            one: `${what} is open. It does not go into the document.`,
            other: `${what} are open. They do not go into the document.`,
          })}
        </p>
      )}
    </Ask>
  );
}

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
  const { holds, unread } = useHolds(host, document.path);
  const [ask, setAsk] = useState("");
  const [comments, setComments] = useState(true);
  const [pdf, setPdf] = useState(false);
  const { busy, failure, run } = useWork(sharing.close);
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
        <Choice
          among="send-as"
          checked={!pdf}
          onChange={() => setPdf(false)}
          label={<Trans>For somebody with {PRODUCT_NAME}</Trans>}
        >
          <Trans>They comment and suggest on the text, and give you a file back</Trans>
        </Choice>
        <Choice
          among="send-as"
          checked={pdf}
          disabled={holds !== undefined && !holds.pdf}
          onChange={() => setPdf(true)}
          label={<Trans>A PDF, for anybody</Trans>}
        >
          {holds !== undefined && !holds.pdf ? (
            <Trans>This manuscript has no PDF yet. Make it first.</Trans>
          ) : (
            <Trans>
              They write notes on it with their own reader. The notes come back as comments
            </Trans>
          )}
        </Choice>
      </div>
      {holds?.pdfOld && (
        <p className="dialog-note" role="note">
          <Trans>
            The text changed after its PDF was made. Build it again first, so that both say the
            same.
          </Trans>
        </p>
      )}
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
  if (note?.kind === "flat") {
    const { folder, files, missing } = note;
    const gone = listed(missing);
    return (
      <div className={`notice is-slim${missing.length > 0 ? " is-warn" : ""}`} role="status">
        <Icon name={missing.length > 0 ? "alert" : "check-circle"} />
        <p>
          <Trans>
            The folder is <b>{folder}</b>, with{" "}
            <Plural value={files} one="# file" other="# files" />.
          </Trans>
          {missing.length > 0 && (
            <>
              {" "}
              <Trans>These are not in the project, so they did not go: {gone}.</Trans>
            </>
          )}
        </p>
        {ok}
      </div>
    );
  }
  if (note?.kind === "word") {
    const { file, missing } = note;
    const gone = listed(missing);
    return (
      <div className={`notice is-slim${missing.length > 0 ? " is-warn" : ""}`} role="status">
        <Icon name={missing.length > 0 ? "alert" : "check-circle"} />
        <p>
          <Trans>
            The Word document is <b>{file}</b>.
          </Trans>
          {missing.length > 0 && (
            <>
              {" "}
              <Trans>These are not in it: {gone}.</Trans>
            </>
          )}
        </p>
        {ok}
      </div>
    );
  }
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
