import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Ask } from "../../ui/Ask";
import { dateText } from "../../ui/day";
import { Field } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { clock } from "../../ui/when";
import type { Versions } from "../shared/versions/useVersions";
import type { HostApi } from "../types";
import { COMMENT_FILES, NoWordsError, wordsOfFile } from "./comments-file";
import { useWork } from "./useWork";

/** The question both have, and its answer: the agent is asked in the conversation of the file, about the file as it is saved. */
function Draft({
  host,
  path,
  title,
  note,
  wrong,
  ready = true,
  send,
  onClose,
  children,
}: {
  host: HostApi;
  path: string;
  title: string;
  note: string;
  /** What could not be done in the dialog itself, before the agent is asked. */
  wrong?: readonly [string, string] | undefined;
  ready?: boolean;
  send(sessionId: string): Promise<unknown>;
  onClose(): void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const { busy, failure, run } = useWork(onClose);
  const ask = async () => {
    const blocked = await host.files.saveAll([path]);
    if (blocked !== undefined) throw new Error(blocked.reason || t`The file changed outside.`);
    await host.askWith(send);
    return true;
  };
  return (
    <Ask
      title={title}
      wide
      note={note}
      error={failure === undefined ? wrong : [t`The agent was not asked`, failure]}
      onCancel={onClose}
      actions={[
        { label: t`Cancel`, run: onClose },
        {
          label: t`Ask the agent`,
          icon: "sparkle",
          look: "primary",
          busy: busy || !ready,
          run: () => run(ask),
        },
      ]}
    >
      {children}
    </Ask>
  );
}

/** The letter to the editor (files-manuscript.html #letter). */
export function LetterDialog({
  host,
  path,
  onClose,
}: {
  host: HostApi;
  path: string;
  onClose(): void;
}) {
  const { t } = useLingui();
  /** Nothing until the person types: then it is the journal of the rules they chose in the check, when there is one. */
  const [typed, setTyped] = useState<string>();
  const [known, setKnown] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    let here = true;
    host.request("submission.get", { path }).then(
      ({ rules, chosenRules }) =>
        here && setKnown(rules.find(({ id }) => id === chosenRules)?.name ?? ""),
      // The person can write the name all the same.
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [host, path]);
  const journal = (typed ?? known).trim();
  return (
    <Draft
      host={host}
      path={path}
      title={t`Letter to the editor`}
      note={t`The agent writes a draft from your manuscript. You decide whether to keep it.`}
      onClose={onClose}
      send={(sessionId) =>
        host.request("submission.letter", {
          sessionId,
          path,
          text:
            journal === ""
              ? t`Write the letter to the editor.`
              : t`Write the letter to the editor of ${journal}.`,
          ...(journal === "" ? {} : { journal }),
          ...(note.trim() === "" ? {} : { note: note.trim() }),
        })
      }
    >
      <Field label={t`Journal`}>
        {(id) => (
          <input
            className="input"
            id={id}
            data-autofocus=""
            maxLength={200}
            value={typed ?? known}
            onChange={(event) => setTyped(event.target.value)}
          />
        )}
      </Field>
      <Field label={t`What should the editor know?`}>
        {(id) => (
          <textarea
            className="textarea"
            id={id}
            rows={2}
            maxLength={2000}
            placeholder={t`Optional`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </Field>
    </Draft>
  );
}

const NONE = "";

/** The answer to the reviewers (files-manuscript.html #answer). */
export function AnswerDialog({
  host,
  path,
  versions,
  onClose,
}: {
  host: HostApi;
  path: string;
  versions: Versions;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [comments, setComments] = useState("");
  const [wrong, setWrong] = useState<readonly [string, string]>();
  const [reading, setReading] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** The words of each file go after what is there: every reviewer may have sent one. */
  const add = async (files: readonly File[]) => {
    setWrong(undefined);
    setReading(true);
    const unread: { readonly name: string; readonly why: string }[] = [];
    for (const file of files)
      try {
        const words = await wordsOfFile(file);
        setComments((there) => (there.trim() === "" ? words : `${there.trimEnd()}\n\n${words}`));
      } catch (error) {
        const why = error instanceof NoWordsError ? error.why : "damaged";
        const said = {
          kind: t`Only text, Word (.docx) and PDF files can be read here. You can also copy the comments and paste them.`,
          large: t`The file is too large. Copy the comments and paste them.`,
          damaged: t`The file is damaged or has a password. Copy the comments and paste them.`,
          empty: t`There is no text in it. The pages may be pictures. Type the comments here.`,
        }[why];
        unread.push({ name: file.name, why: said });
      }
    setReading(false);
    const [first] = unread;
    if (first !== undefined) {
      const { name } = first;
      const count = unread.length;
      setWrong(
        count === 1
          ? [t`${name} was not read`, first.why]
          : [
              t`${plural(count, { one: "# file was not read", other: "# files were not read" })}`,
              unread.map(({ name, why }) => `${name}: ${why}`).join("\n"),
            ],
      );
    }
    box.current?.focus();
  };
  // Only a version with a name has the whole manuscript, and not one of its files.
  const named = versions.days.flatMap(({ rows }) => rows.filter((row) => row.named));
  const [chosen, setChosen] = useState<string>();
  const since = chosen ?? (named.find(({ own }) => own) ?? named[0])?.id ?? NONE;
  return (
    <Draft
      host={host}
      path={path}
      title={t`Answer the reviewers`}
      note={t`The agent drafts an answer to each point. You decide whether to keep it.`}
      wrong={wrong}
      ready={comments.trim() !== "" && !reading}
      onClose={onClose}
      send={(sessionId) =>
        host.request("submission.answer", {
          sessionId,
          path,
          text: t`Answer the reviewers.`,
          comments,
          ...(since === NONE ? {} : { since }),
        })
      }
    >
      <Field label={t`What the reviewers wrote`}>
        {(id) => (
          <>
            <textarea
              ref={box}
              className="textarea"
              id={id}
              rows={8}
              data-autofocus=""
              placeholder={t`Paste all their comments here`}
              value={comments}
              onChange={(event) => setComments(event.target.value)}
            />
            <p className="lt-file">
              <button className="btn btn-sm" type="button" onClick={() => picker.current?.click()}>
                <Icon name="file-text" />
                {t`Add from a file…`}
              </button>
              <span className="meta">{t`Text, Word or PDF. You can correct it here.`}</span>
            </p>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              accept={COMMENT_FILES}
              aria-hidden="true"
              tabIndex={-1}
              onChange={(event) => {
                void add([...(event.target.files ?? [])]);
                event.target.value = "";
              }}
            />
          </>
        )}
      </Field>
      <Field
        label={t`Version you sent`}
        help={
          named.length === 0
            ? t`Give one a name in Versions, and the agent can say what changed since then.`
            : t`The agent looks at what changed since then, to say where each point was answered.`
        }
      >
        {(id) => (
          <select
            className="select"
            id={id}
            disabled={named.length === 0}
            value={since}
            onChange={(event) => setChosen(event.target.value)}
          >
            {named.map(({ id: version, title, at }) => {
              const when = new Date(at);
              return (
                <option key={version} value={version}>
                  {[title, dateText(when, new Date()), clock(when)].join(", ")}
                </option>
              );
            })}
            <option value={NONE}>
              {named.length === 0 ? t`No version has a name yet` : t`None`}
            </option>
          </select>
        )}
      </Field>
    </Draft>
  );
}
